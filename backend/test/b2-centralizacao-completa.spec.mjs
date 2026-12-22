// Suíte dedicada Etapa B.2 Final: Identidade Técnica, Webhook Auto-Sync,
// Scheduler Financeiro Central, Stats/Faturas Enriquecidas, Pedidos e Notificação de Cobrança.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createBaseSysServer } from '../server.js';
import { chamarNexaBaseSys, criarAtorTecnicoBaseSys } from '../nexaerpClient.js';

const BASESYS_MIG_DIR = 'C:\\Users\\renan\\OneDrive\\Área de Trabalho\\basesys\\supabase';
const NEXA_ROOT = 'C:\\Users\\renan\\OneDrive\\Área de Trabalho\\nexaerp-backend';
const NEXA_MIG_DIR = path.join(NEXA_ROOT, 'supabase', 'v2', 'supabase', 'migrations');

const reqRito = createRequire('C:\\Users\\renan\\.gemini\\antigravity\\scratch\\rito\\api\\package.json');
const { PGlite } = reqRito('@electric-sql/pglite');
const reqNexa = createRequire(path.join(NEXA_ROOT, 'package.json'));
reqNexa('reflect-metadata');
const { Module, ValidationPipe } = reqNexa('@nestjs/common');
const { NestFactory } = reqNexa('@nestjs/core');

const { BasesysIntegrationController } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/basesys/basesys-integration.controller.js`);
const { BasesysIntegrationService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/basesys/basesys-integration.service.js`);
const { BaseSysServiceGuard } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/basesys/basesys-service.guard.js`);
const { SupabaseService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/supabase/supabase.service.js`);
const { EmpresasService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/empresas/empresas.service.js`);
const { AdminService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/admin/admin.service.js`);
const { AuthService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/auth/auth.service.js`);
const { MailQueueService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/mail/mail-queue.service.js`);
const { PedidosService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/pedidos/pedidos.service.js`);
const { SecurityService } = await import(`file:///${NEXA_ROOT.replace(/\\/g, '/')}/dist/security/security.service.js`);

const NEXA_KEY = `b2f_key_${crypto.randomBytes(12).toString('hex')}`;
const ACTOR_SECRET_HEX = crypto.randomBytes(32).toString('hex');
const WH_TOKEN = `b2f_wh_${crypto.randomBytes(12).toString('hex')}`;
process.env.BASESYS_API_KEY = NEXA_KEY;
process.env.BASESYS_ACTOR_SIGNING_SECRET = ACTOR_SECRET_HEX;
process.env.ASAAS_WEBHOOK_TOKEN = WH_TOKEN;

// 1. BaseSys PGlite (001..007)
const bsDb = new PGlite();
await bsDb.exec(`
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, created_at timestamptz DEFAULT now());
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
`);
for (const f of fs.readdirSync(BASESYS_MIG_DIR).filter((x) => x.endsWith('.sql')).sort()) {
  await bsDb.exec(fs.readFileSync(path.join(BASESYS_MIG_DIR, f), 'utf8'));
}
const bsPool = {
  query: (text, params) => bsDb.query(text, params),
  connect: async () => ({ query: (text, params) => bsDb.query(text, params), release: () => {} }),
};

const ADMINS = {
  superadmin: { id: 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa', email: 'super@b2f.test', nivel: 'superadmin', nome: 'Super B2F' },
  admin: { id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', email: 'admin@b2f.test', nivel: 'admin', nome: 'Admin B2F' },
  financeiro: { id: 'cccccccc-2222-4222-8222-cccccccccccc', email: 'fin@b2f.test', nivel: 'financeiro', nome: 'Fin B2F' },
  suporte: { id: 'dddddddd-2222-4222-8222-dddddddddddd', email: 'sup@b2f.test', nivel: 'suporte', nome: 'Sup B2F' },
};
for (const a of Object.values(ADMINS)) {
  await bsDb.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [a.id, a.email]);
  await bsDb.query('INSERT INTO public.basesys_admins (id, auth_user_id, nome, email, nivel, ativo) VALUES ($1, $1, $2, $3, $4, true)', [a.id, a.nome, a.email, a.nivel]);
}
const planoStdId = (
  await bsDb.query(
    `INSERT INTO public.basesys_planos (sistema, codigo, nome, valor_mensal, valor_anual, max_usuarios, modulos_slugs, ativo)
     VALUES ('nexaerp', 'standard', 'Standard', 149.90, 1499.00, 5, ARRAY['nexa-padrao']::text[], true)
     ON CONFLICT (codigo) DO UPDATE SET valor_mensal = EXCLUDED.valor_mensal, ativo = true RETURNING id`,
  )
).rows[0].id;
const planoProfId = (
  await bsDb.query(
    `INSERT INTO public.basesys_planos (sistema, codigo, nome, valor_mensal, valor_anual, max_usuarios, modulos_slugs, ativo)
     VALUES ('nexaerp', 'profissional', 'Profissional', 299.90, 2999.00, 20, ARRAY['nexa-padrao','nexa-gestao','nexa-fiscal']::text[], true)
     ON CONFLICT (codigo) DO UPDATE SET valor_mensal = EXCLUDED.valor_mensal, ativo = true RETURNING id`,
  )
).rows[0].id;

// 2. NexaERP PGlite (001..017)
const nxDb = new PGlite();
await nxDb.exec(`
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, raw_app_meta_data jsonb DEFAULT '{}'::jsonb, raw_user_meta_data jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now());
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'service_role') $$;
`);
for (const f of fs.readdirSync(NEXA_MIG_DIR).filter((x) => x.endsWith('.sql')).sort()) {
  let sql = fs.readFileSync(path.join(NEXA_MIG_DIR, f), 'utf8');
  if (f.includes('000014_') || f.includes('000015_')) {
    sql = sql.replace(/public\.empresa_id\b/g, 'empresa_id');
  }
  await nxDb.exec(sql);
}

const mailEnqueued = [];
const securityEvents = [];
const pedidosDb = [{ id: 'ped-1', checkout_session_id: 'sess-b2f-1', status: 'pendente', valor_calculado: 149.90 }];

function makeNxSupabaseAdapter() {
  const execQB = async (table, st) => {
    const conds = [];
    const vals = [];
    let i = 1;
    for (const f of st.filters) {
      if (f.op === 'eq') { conds.push(`"${f.col}" = $${i++}`); vals.push(f.val); }
      else if (f.op === 'in') { conds.push(`"${f.col}" = ANY($${i++})`); vals.push(f.val); }
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const r = await nxDb.query(`SELECT * FROM public."${table}" ${where} ${st.limitN ? `LIMIT ${st.limitN}` : ''}`, vals);
    return { data: st.isMaybe || st.isSingle ? (r.rows[0] ?? null) : r.rows, error: null, count: r.rows.length };
  };
  const qb = (table) => {
    const st = { filters: [], limitN: null, isMaybe: false, isSingle: false };
    const api = {
      select: () => api,
      eq: (col, val) => { st.filters.push({ op: 'eq', col, val }); return api; },
      in: (col, val) => { st.filters.push({ op: 'in', col, val }); return api; },
      order: () => api,
      limit: (n) => { st.limitN = n; return api; },
      maybeSingle: () => { st.isMaybe = true; return execQB(table, st); },
      single: () => { st.isSingle = true; return execQB(table, st); },
      then: (res, rej) => execQB(table, st).then(res, rej),
    };
    return api;
  };
  const client = {
    auth: {
      admin: {
        createUser: async (p) => {
          const id = crypto.randomUUID();
          await nxDb.query('INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES ($1,$2,$3::jsonb,$4::jsonb)', [id, p.email, JSON.stringify(p.app_metadata || {}), JSON.stringify(p.user_metadata || {})]);
          return { data: { user: { id, email: p.email } }, error: null };
        },
        deleteUser: async (id) => { await nxDb.query('DELETE FROM auth.users WHERE id = $1', [id]); return { data: {}, error: null }; },
      },
    },
    from: qb,
    rpc: async (fnName, params = {}) => {
      const sigs = {
        fn_basesys_consumir_jti: ['p_jti', 'p_admin_id', 'p_method', 'p_path', 'p_expires_at'],
        fn_basesys_reservar_comando: ['p_idempotency_key', 'p_operacao', 'p_empresa_id', 'p_basesys_cliente_id', 'p_basesys_admin_id', 'p_basesys_admin_email', 'p_basesys_admin_nivel', 'p_payload_hash', 'p_lease_seconds', 'p_lease_token'],
        fn_basesys_atualizar_metadados_comando: ['p_idempotency_key', 'p_lease_token', 'p_metadados_patch', 'p_allow_concluido'],
        fn_basesys_buscar_auth_recuperavel: ['p_email', 'p_idempotency_key', 'p_basesys_cliente_id', 'p_recovery_nonce'],
        fn_basesys_finalizar_comando: ['p_idempotency_key', 'p_status', 'p_http_status', 'p_resultado', 'p_erro', 'p_empresa_id', 'p_lease_token', 'p_metadados_patch'],
        fn_basesys_provisionar_empresa: [
          'p_idempotency_key', 'p_payload_hash', 'p_basesys_cliente_id', 'p_basesys_admin_id', 'p_basesys_admin_email',
          'p_basesys_admin_nivel', 'p_auth_user_id', 'p_segmento_codigo', 'p_plano_id', 'p_plano_codigo', 'p_ciclo_cobranca',
          'p_razao_social', 'p_cnpj', 'p_email', 'p_responsavel_nome', 'p_responsavel_cpf', 'p_telefone', 'p_cep', 'p_rua',
          'p_numero', 'p_bairro', 'p_cidade_nome', 'p_uf_sigla', 'p_complemento', 'p_nome_fantasia', 'p_status_inicial',
          'p_modulos_slugs', 'p_proxima_cobranca', 'p_valor_mensal', 'p_valor_contratado', 'p_lease_token',
        ],
        fn_basesys_aplicar_status_empresa: [
          'p_idempotency_key', 'p_payload_hash', 'p_empresa_id', 'p_status_basesys', 'p_motivo', 'p_origem_decisao',
          'p_basesys_admin_id', 'p_basesys_admin_email', 'p_basesys_admin_nivel', 'p_proxima_cobranca', 'p_plano_id_reativacao',
        ],
        fn_basesys_aplicar_entitlements: [
          'p_idempotency_key', 'p_payload_hash', 'p_empresa_id', 'p_plano_id', 'p_plano_codigo', 'p_ciclo_cobranca',
          'p_valor_mensal', 'p_valor_contratado', 'p_modulos_slugs', 'p_proxima_cobranca', 'p_data_expiracao_licenca',
          'p_basesys_admin_id', 'p_basesys_admin_email', 'p_basesys_admin_nivel',
        ],
      };
      const cols = sigs[fnName];
      if (!cols) return { data: null, error: { code: '42883', message: `RPC ${fnName} não mapeada` } };
      try {
        const res = await nxDb.query(`SELECT public.${fnName}(${cols.map((_, idx) => `$${idx + 1}`).join(', ')}) AS r`, cols.map((c) => params[c] ?? null));
        return { data: res.rows[0]?.r ?? null, error: null };
      } catch (e) {
        return { data: null, error: { code: e.code || 'P0001', message: e.message } };
      }
    },
  };
  return { getServiceClient: () => client };
}

class B2FinalModule {}
Module({
  controllers: [BasesysIntegrationController],
  providers: [
    BasesysIntegrationService,
    BaseSysServiceGuard,
    { provide: SupabaseService, useValue: makeNxSupabaseAdapter() },
    { provide: EmpresasService, useValue: { findAll: async () => ({ data: [], total: 0 }), findOne: async () => null, update: async (id, d) => ({ id, ...d }) } },
    { provide: AdminService, useValue: { listarUsuariosEmpresaAdmin: async () => [], reenviarAcessoCliente: async () => ({ ok: true }) } },
    { provide: AuthService, useValue: { emitirEEnviarLinkPrimeiroAcesso: async () => ({ tokenIssued: true, emailSent: true }) } },
    { provide: MailQueueService, useValue: { listarFila: async () => ({ data: [] }), processarProximosJobs: async () => ({ processados: 0 }), reenviarJob: async (id) => ({ ok: true, id }), listarSupressoes: async () => ({ data: [] }), liberarSupressao: async () => ({ ok: true }), enfileirar: async (p) => { const job = { id: crypto.randomUUID(), ...p }; mailEnqueued.push(job); return job; } } },
    { provide: PedidosService, useValue: { listarTodosAdmin: async () => ({ data: pedidosDb, total: pedidosDb.length, page: 1, totalPages: 1 }), cancelarPedido: async (sid) => { const p = pedidosDb.find((x) => x.checkout_session_id === sid); if (!p) throw new Error('não encontrado'); p.status = 'cancelado'; return p; } } },
    { provide: SecurityService, useValue: { logSecurityEvent: async (ev) => { securityEvents.push(ev); } } },
  ],
})(B2FinalModule);

const nxApp = await NestFactory.create(B2FinalModule, { logger: false });
nxApp.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
await nxApp.listen(0, '127.0.0.1');
const nxUrl = `http://127.0.0.1:${nxApp.getHttpServer().address().port}`;

let fetchHook = null;
const bsServer = createBaseSysServer({
  pool: bsPool,
  nexaApiUrl: nxUrl,
  nexaApiKey: NEXA_KEY,
  nexaActorSecret: ACTOR_SECRET_HEX,
  fetchImpl: (url, init) => (fetchHook ? fetchHook(url, init) : fetch(url, init)),
  autenticarAdmin: async (req) => {
    const hdr = String(req.headers['x-test-role'] || 'superadmin').toLowerCase();
    const a = ADMINS[hdr];
    const isSuper = a.nivel === 'superadmin';
    const isCore = isSuper || a.nivel === 'admin';
    const isFin = a.nivel === 'financeiro';
    const isSup = a.nivel === 'suporte';
    return {
      ...a,
      capabilities: {
        canCreateEmpresa: isSuper, canManageEmpresas: isCore, canManagePlanos: isSuper, canManageConfiguracoes: isCore,
        canManageAssinaturas: isSuper, canManageSistemas: isSuper, canManageAdmins: isSuper, canReenviarAcesso: isCore || isSup,
        canRegularizarAcessoEmergencial: isSuper, canOperateFinanceiro: isCore || isFin, canOperateFilaEmail: isCore || isSup,
        canViewAuditoria: true, canViewClientes: true, canViewFinanceiro: isCore || isFin,
      },
    };
  },
});
await new Promise((r) => bsServer.listen(0, '127.0.0.1', r));
const bsUrl = `http://127.0.0.1:${bsServer.address().port}`;

async function reqBs(p, { method = 'GET', role = 'superadmin', body = undefined, headers = {} } = {}) {
  const res = await fetch(`${bsUrl}${p}`, {
    method,
    headers: { 'x-test-role': role, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ok: res.ok, data: await res.json().catch(() => ({})) };
}

let pass = 0; let fail = 0;
async function test(name, fn) {
  try {
    const detail = await fn();
    pass++;
    console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    fail++;
    console.error(`[FAIL] ${name} — ${e.message}`);
  }
}

let empId, assId, vincId, cliId;
await test('1. Provisiona empresa base para testes B.2 completos', async () => {
  const r = await reqBs('/api/basesys-admin/nexaerp/empresas/provisionar', {
    method: 'POST',
    headers: { 'x-idempotency-key': 'b2f-prov-base-001' },
    body: {
      razaoSocial: 'Mercado Central B2F LTDA', nomeFantasia: 'Mercado B2F', cnpj: '11222333000181',
      email: 'b2f.central@teste.local', responsavelNome: 'Carlos B2F', responsavelCpf: '52998224725',
      telefone: '11999998888', cep: '01310100', rua: 'Av Paulista', numero: '100', bairro: 'Bela Vista',
      cidade: 'São Paulo', uf: 'SP', segmentoCodigo: 'mercados', planoCodigo: 'profissional', cicloCobranca: 'mensal',
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  empId = r.data.empresa_id; assId = r.data.assinatura.id; vincId = r.data.vinculo.id; cliId = r.data.cliente.id;
  return `emp=${empId}`;
});

await test('2. Ator técnico (servico_financeiro): escopo mínimo e bloqueio 403 em operações privilegiadas', async () => {
  const svcWh = criarAtorTecnicoBaseSys('basesys-webhook-worker');
  // Negado: cancelar empresa
  const canc = await chamarNexaBaseSys({ baseUrl: nxUrl, apiKey: NEXA_KEY, actorSecretRaw: ACTOR_SECRET_HEX, admin: svcWh, method: 'PATCH', path: `/api/basesys/empresas/${empId}/status`, targetEmpresaId: empId, body: { status: 'cancelada', motivo: 'Tentativa cancelamento ator técnico', origemDecisao: 'basesys_webhook_asaas' } });
  assert.equal(canc.status, 403);
  // Negado: entitlements
  const ent = await chamarNexaBaseSys({ baseUrl: nxUrl, apiKey: NEXA_KEY, actorSecretRaw: ACTOR_SECRET_HEX, admin: svcWh, method: 'PATCH', path: `/api/basesys/empresas/${empId}/entitlements`, targetEmpresaId: empId, body: { planoCodigo: 'standard' } });
  assert.equal(ent.status, 403);
  // Negado: pedidos
  const ped = await chamarNexaBaseSys({ baseUrl: nxUrl, apiKey: NEXA_KEY, actorSecretRaw: ACTOR_SECRET_HEX, admin: svcWh, method: 'GET', path: '/api/basesys/pedidos', targetEmpresaId: empId });
  assert.equal(ped.status, 403);
  // Negado: origemDecisao arbitrária
  const badOrig = await chamarNexaBaseSys({ baseUrl: nxUrl, apiKey: NEXA_KEY, actorSecretRaw: ACTOR_SECRET_HEX, admin: svcWh, method: 'PATCH', path: `/api/basesys/empresas/${empId}/status`, targetEmpresaId: empId, body: { status: 'suspensa', motivo: 'Tentativa origem forjada', origemDecisao: 'origem_forjada' } });
  assert.equal(badOrig.status, 403);
  // Negado: sem targetEmpresaId
  const noScope = await chamarNexaBaseSys({ baseUrl: nxUrl, apiKey: NEXA_KEY, actorSecretRaw: ACTOR_SECRET_HEX, admin: svcWh, method: 'PATCH', path: `/api/basesys/empresas/${empId}/status`, body: { status: 'suspensa', motivo: 'Tentativa sem escopo empresa', origemDecisao: 'basesys_webhook_asaas' } });
  assert.equal(noScope.status, 403);
  return 'canc=403, ent=403, ped=403, badOrig=403, noScope=403';
});

await test('3. Webhook Asaas (PAYMENT_CONFIRMED + PAYMENT_REFUNDED) sincroniza automaticamente via basesys-webhook-worker', async () => {
  await bsDb.query(`UPDATE public.basesys_assinaturas SET status = 'suspensa' WHERE id = $1`, [assId]);
  const payId = `pay_b2f_${Date.now()}`;
  await bsDb.query(
    `INSERT INTO public.basesys_faturas (assinatura_id, sistema, cliente_externo_id, cliente_nome, cliente_email, descricao, valor, metodo, status, asaas_payment_id, vencimento)
     VALUES ($1, 'nexaerp', $2, 'Mercado B2F', 'b2f.central@teste.local', 'Mensalidade B2F', 299.90, 'pix', 'pendente', $3, CURRENT_DATE)`,
    [assId, empId, payId],
  );
  const conf = await reqBs('/api/basesys-admin/webhooks/asaas', {
    method: 'POST', headers: { 'asaas-access-token': WH_TOKEN },
    body: { id: `evt_c_${Date.now()}`, event: 'PAYMENT_CONFIRMED', payment: { id: payId, value: 299.90, status: 'CONFIRMED' } },
  });
  assert.equal(conf.status, 200);
  assert.equal(conf.data.sincronizacao?.ok, true, JSON.stringify(conf.data));
  assert.equal(conf.data.sincronizacao?.estado, 'sincronizado');

  const logRow = (await nxDb.query(`SELECT actor_type, service_id, basesys_admin_nivel FROM public.basesys_comando_idempotencia WHERE empresa_id = $1 AND operacao = 'empresa.status' ORDER BY created_at DESC LIMIT 1`, [empId])).rows[0];
  assert.equal(logRow.actor_type, 'service');
  assert.equal(logRow.service_id, 'basesys-webhook-worker');
  assert.equal(logRow.basesys_admin_nivel, 'servico_financeiro');

  const ref = await reqBs('/api/basesys-admin/webhooks/asaas', {
    method: 'POST', headers: { 'asaas-access-token': WH_TOKEN },
    body: { id: `evt_r_${Date.now()}`, event: 'PAYMENT_REFUNDED', payment: { id: payId, value: 299.90, status: 'REFUNDED' } },
  });
  assert.equal(ref.status, 200);
  assert.equal(ref.data.sincronizacao?.ok, true);
  assert.equal((await nxDb.query('SELECT status_empresa_id FROM public.empresa WHERE id = $1', [empId])).rows[0].status_empresa_id, 3);
  return 'confirmed_auto_sync=ok, refunded_auto_sync=ok, service_id=basesys-webhook-worker';
});

await test('4. Rotina Financeira Central BaseSys: lembrete, carência, bloqueio, idempotência e outage', async () => {
  // Coloca emp1 ativa com vencimento em +2 dias (lembrete)
  await reqBs(`/api/basesys-admin/nexaerp-v2/empresas/${empId}/status`, { method: 'PATCH', body: { status: 'ativa', motivo: 'Reativar para scheduler' } });
  const refDate = '2026-12-20';
  await bsDb.query(`UPDATE public.basesys_assinaturas SET proximo_vencimento = '2026-12-22', status = 'ativa' WHERE id = $1`, [assId]);

  const rLemb = await reqBs('/api/basesys-admin/financeiro/executar-rotina', { method: 'POST', body: { referenciaData: refDate } });
  assert.equal(rLemb.status, 200);
  assert.equal(rLemb.data.lembretesEnviados, 1, JSON.stringify(rLemb.data));
  assert.equal(mailEnqueued.length, 1);

  // Carência (-3 dias)
  await bsDb.query(`UPDATE public.basesys_assinaturas SET proximo_vencimento = '2026-12-17', status = 'ativa' WHERE id = $1`, [assId]);
  const rCar = await reqBs('/api/basesys-admin/financeiro/executar-rotina', { method: 'POST', body: { referenciaData: refDate } });
  assert.equal(rCar.data.assinaturasEmCarencia, 1);
  assert.equal((await bsDb.query('SELECT status FROM public.basesys_assinaturas WHERE id = $1', [assId])).rows[0].status, 'pendente');

  // Bloqueio pós-tolerância (-10 dias) via basesys-billing-scheduler
  await bsDb.query(`UPDATE public.basesys_assinaturas SET proximo_vencimento = '2026-12-10', status = 'ativa' WHERE id = $1`, [assId]);
  const rBlq = await reqBs('/api/basesys-admin/financeiro/executar-rotina', { method: 'POST', body: { referenciaData: refDate } });
  assert.equal(rBlq.data.empresasBloqueadas, 1, JSON.stringify(rBlq.data));
  assert.equal((await nxDb.query('SELECT status_empresa_id FROM public.empresa WHERE id = $1', [empId])).rows[0].status_empresa_id, 4);

  const schedRow = (await nxDb.query(`SELECT actor_type, service_id FROM public.basesys_comando_idempotencia WHERE empresa_id = $1 AND operacao = 'empresa.status' ORDER BY created_at DESC LIMIT 1`, [empId])).rows[0];
  assert.equal(schedRow.service_id, 'basesys-billing-scheduler');

  // Outage -> pendente_sync sem falso sucesso
  await bsDb.query(`UPDATE public.basesys_assinaturas SET proximo_vencimento = '2026-12-09', status = 'ativa' WHERE id = $1`, [assId]);
  fetchHook = async () => { throw new Error('ECONNREFUSED'); };
  const rOut = await reqBs('/api/basesys-admin/financeiro/executar-rotina', { method: 'POST', body: { referenciaData: '2026-12-21' } });
  fetchHook = null;
  assert.equal(rOut.data.pendentesSync, 1);
  assert.equal((await bsDb.query('SELECT sync_estado FROM public.basesys_assinaturas WHERE id = $1', [assId])).rows[0].sync_estado, 'pendente_sync');

  return 'lembrete=1, carencia=1, bloqueio=status4, service=basesys-billing-scheduler, outage=pendente_sync';
});

await test('5. Stats (MRR real + mascaramento suporte), faturas enriquecidas, pedidos e notificar-cobranca', async () => {
  await bsDb.query(`UPDATE public.basesys_assinaturas SET status = 'ativa', ciclo_cobranca = 'anual', valor_contratado = 1247.04, valor_mensal = 103.92 WHERE id = $1`, [assId]);
  const stAdm = await reqBs('/api/basesys-admin/stats', { role: 'superadmin' });
  assert.equal(stAdm.status, 200);
  assert.equal(stAdm.data.mrr, 103.92, JSON.stringify(stAdm.data));
  assert.ok(stAdm.data.mrrFormatted && stAdm.data.ticketMedioFormatted);
  assert.ok(stAdm.data.planoDistribuicao.length >= 1);

  const stSup = await reqBs('/api/basesys-admin/stats', { role: 'suporte' });
  assert.equal(stSup.status, 200);
  assert.equal(stSup.data.mrr, 0);
  assert.equal(stSup.data.receitaTotal, 0);
  assert.equal(stSup.data.inadimplencia, 0);

  const fat = await reqBs('/api/basesys-admin/faturas', { role: 'financeiro' });
  assert.equal(fat.status, 200);
  assert.equal(fat.data.faturas[0].plano_nome, 'Profissional');

  const pedSup = await reqBs('/api/basesys-admin/nexaerp-v2/pedidos', { role: 'suporte' });
  assert.equal(pedSup.status, 403);
  const pedFin = await reqBs('/api/basesys-admin/nexaerp-v2/pedidos', { role: 'financeiro' });
  assert.equal(pedFin.status, 200);
  assert.equal(pedFin.data.data.length, 1);

  const pedCanc = await reqBs('/api/basesys-admin/nexaerp-v2/pedidos/sess-b2f-1/cancelar', { method: 'PATCH', role: 'financeiro' });
  assert.equal(pedCanc.status, 200);
  assert.equal(pedCanc.data.status, 'cancelado');

  const notif = await reqBs(`/api/basesys-admin/nexaerp-v2/empresas/${empId}/notificar-cobranca`, { method: 'POST', role: 'financeiro', body: { tipo: 'COBRANCA_FATURA' } });
  assert.equal(notif.status, 200);
  assert.equal(notif.data.enfileirado, true);
  return 'mrr=103.92, suporte_masked=0, plano_nome=Profissional, pedidos=200/403, notificar=ok';
});

await new Promise((r) => bsServer.close(r));
await nxApp.close();
await bsDb.close();
await nxDb.close();
console.log(`\n=== RESUMO B.2 COMPLETA: PASS=${pass} | FAILED=${fail} | TOTAL=${pass + fail} ===`);
if (fail > 0) process.exit(1);
