import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createBaseSysServer } from '../server.js';
import { resolveNexaActorSecret, signNexaActorAssertion, computePayloadHash } from '../nexaerpClient.js';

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

// Ephemeral integration keys (shared ONLY in memory for this test)
const NEXA_KEY = 'b1_test_service_key_' + crypto.randomBytes(12).toString('hex');
const ACTOR_SECRET_HEX = crypto.randomBytes(32).toString('hex');
process.env.BASESYS_API_KEY = NEXA_KEY;
process.env.BASESYS_ACTOR_SIGNING_SECRET = ACTOR_SECRET_HEX;

// ----------------------------------------------------------------------------
// 1. Bootstrap BaseSys PGlite (migrations 001..007)
// ----------------------------------------------------------------------------
const bsDb = new PGlite();
await bsDb.exec(`
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text,
    created_at timestamptz DEFAULT now()
  );
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
`);
for (const f of fs.readdirSync(BASESYS_MIG_DIR).filter((x) => x.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(BASESYS_MIG_DIR, f), 'utf8');
  await bsDb.exec(sql);
}

// pg.Pool-compatible wrapper over PGlite (supports BEGIN/COMMIT/ROLLBACK via connect())
const bsPool = {
  query: (text, params) => bsDb.query(text, params),
  connect: async () => ({
    query: (text, params) => bsDb.query(text, params),
    release: () => {},
  }),
};

// Seed BaseSys systems, admins, and plans
const ADMINS = {
  superadmin: { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', email: 'super@basesys.test', nivel: 'superadmin', nome: 'Super Admin' },
  admin: { id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', email: 'admin@basesys.test', nivel: 'admin', nome: 'Admin Operacional' },
  financeiro: { id: 'cccccccc-1111-4111-8111-cccccccccccc', email: 'fin@basesys.test', nivel: 'financeiro', nome: 'Financeiro' },
  suporte: { id: 'dddddddd-1111-4111-8111-dddddddddddd', email: 'sup@basesys.test', nivel: 'suporte', nome: 'Suporte' },
};
for (const a of Object.values(ADMINS)) {
  await bsDb.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [a.id, a.email]);
  await bsDb.query(
    'INSERT INTO public.basesys_admins (id, auth_user_id, nome, email, nivel, ativo) VALUES ($1, $1, $2, $3, $4, true)',
    [a.id, a.nome, a.email, a.nivel],
  );
}
await bsDb.query(`
  INSERT INTO public.basesys_sistemas (codigo, nome, segmento, ativo) VALUES
    ('nexaerp', 'NexaERP', 'Varejo', true),
    ('tramite', 'Trâmite', 'Jurídico', true)
  ON CONFLICT (codigo) DO NOTHING;
`);

// Seed central plans matching NexaERP catalog
const planoProfId = (await bsDb.query(
  `INSERT INTO public.basesys_planos (sistema, codigo, nome, valor_mensal, valor_anual, max_usuarios, modulos_slugs, limites, ativo)
   VALUES ('nexaerp', 'profissional', 'Profissional', 129.90, 1247.04, 10, ARRAY['nexa-padrao','nexa-gestao','nexa-fiscal']::text[], '{"max_usuarios":10}'::jsonb, true)
   RETURNING id`,
)).rows[0].id;
const planoBasicoId = (await bsDb.query(
  `INSERT INTO public.basesys_planos (sistema, codigo, nome, valor_mensal, valor_anual, max_usuarios, modulos_slugs, limites, ativo)
   VALUES ('nexaerp', 'standard', 'Standard', 69.90, 671.04, 1, ARRAY['nexa-padrao']::text[], '{"max_usuarios":1}'::jsonb, true)
   RETURNING id`,
)).rows[0].id;

// ----------------------------------------------------------------------------
// 2. Bootstrap NexaERP PGlite (migrations 001..016 v1.3) + REAL NestJS HTTP
// ----------------------------------------------------------------------------
const nxDb = new PGlite();
await nxDb.exec(`
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE,
    encrypted_password text,
    raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    deleted_at timestamptz,
    banned_until timestamptz,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS auth.sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    not_after timestamptz,
    created_at timestamptz DEFAULT now()
  );
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user);
  $$;
  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT SELECT ON auth.users, auth.sessions TO authenticated, service_role;
`);
for (const f of fs.readdirSync(NEXA_MIG_DIR).filter((x) => x.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(NEXA_MIG_DIR, f), 'utf8')
    .replace(/^\s*CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"?pgcrypto"?.*?;\s*$/gim, '');
  await nxDb.exec(sql);
}

// Adapter mirroring supabase-js over PGlite for NestJS BasesysIntegrationService
function makeNxSupabaseAdapter() {
  const makeQueryBuilder = (table) => {
    const state = { cols: '*', filters: [], orders: [], limitN: null, isSingle: false, isMaybe: false, mode: 'select', payload: null, countHead: false };
    const exec = async () => {
      const params = [];
      const whereParts = state.filters.map((f) => {
        if (f.op === 'eq') { params.push(f.val); return `${f.col} = $${params.length}`; }
        if (f.op === 'in') { params.push(f.val); return `${f.col} = ANY($${params.length})`; }
        return 'TRUE';
      });
      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
      if (state.mode === 'select') {
        if (state.countHead) {
          const r = await nxDb.query(`SELECT count(*)::int AS n FROM public.${table} ${whereSql}`, params);
          return { data: null, count: r.rows[0].n, error: null };
        }
        const ordSql = state.orders.length ? `ORDER BY ${state.orders.map((o) => `${o.col} ${o.asc ? 'ASC' : 'DESC'}`).join(', ')}` : '';
        const limSql = state.limitN ? `LIMIT ${state.limitN}` : '';
        const r = await nxDb.query(`SELECT ${state.cols} FROM public.${table} ${whereSql} ${ordSql} ${limSql}`, params);
        if (state.isMaybe) return { data: r.rows[0] ?? null, error: null };
        if (state.isSingle) return r.rows[0] ? { data: r.rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
        return { data: r.rows, error: null };
      }
      if (state.mode === 'update') {
        const keys = Object.keys(state.payload || {});
        const setSql = keys.map((k) => { params.push(state.payload[k]); return `${k} = $${params.length}`; });
        const r = await nxDb.query(`UPDATE public.${table} SET ${setSql.join(', ')} ${whereSql} RETURNING *`, params);
        return { data: r.rows, error: null };
      }
      return { data: null, error: null };
    };
    const qb = {
      select: (cols = '*', opts) => { state.cols = cols; state.countHead = Boolean(opts?.head); return qb; },
      eq: (col, val) => { state.filters.push({ op: 'eq', col, val }); return qb; },
      in: (col, val) => { state.filters.push({ op: 'in', col, val }); return qb; },
      order: (col, opts) => { state.orders.push({ col, asc: opts?.ascending !== false }); return qb; },
      limit: (n) => { state.limitN = n; return qb; },
      update: (payload) => { state.mode = 'update'; state.payload = payload; return qb; },
      maybeSingle: () => { state.isMaybe = true; return exec(); },
      single: () => { state.isSingle = true; return exec(); },
      then: (res, rej) => exec().then(res, rej),
    };
    return qb;
  };

  const client = {
    auth: {
      admin: {
        createUser: async (p) => {
          const id = crypto.randomUUID();
          try {
            await nxDb.query(
              `INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES ($1, $2, $3::jsonb, $4::jsonb)`,
              [id, p.email, JSON.stringify(p.app_metadata || {}), JSON.stringify(p.user_metadata || {})],
            );
            return { data: { user: { id, email: p.email } }, error: null };
          } catch (e) {
            return { data: null, error: { message: e.message } };
          }
        },
        deleteUser: async (id) => {
          await nxDb.query('DELETE FROM auth.users WHERE id = $1', [id]);
          return { data: {}, error: null };
        },
      },
    },
    from: (t) => makeQueryBuilder(t),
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
      const keys = sigs[fnName];
      if (!keys) return { data: null, error: { code: '42883', message: `Unknown RPC ${fnName}` } };
      const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
      const values = keys.map((k) => (params[k] === undefined ? null : params[k]));
      try {
        const r = await nxDb.query(`SELECT public.${fnName}(${placeholders}) AS out`, values);
        return { data: r.rows[0]?.out ?? null, error: null };
      } catch (e) {
        return { data: null, error: { code: e.code || 'P0001', message: e.message } };
      }
    },
  };
  return { getServiceClient: () => client };
}

class B1NexaModule {}
Module({
  controllers: [BasesysIntegrationController],
  providers: [
    BasesysIntegrationService,
    BaseSysServiceGuard,
    { provide: SupabaseService, useValue: makeNxSupabaseAdapter() },
    { provide: EmpresasService, useValue: { findAll: async () => ({ data: (await nxDb.query('SELECT * FROM public.empresa')).rows, total: 0 }), findOne: async (id) => (await nxDb.query('SELECT * FROM public.empresa WHERE id = $1', [id])).rows[0], update: async (id, dto) => ({ id, ...dto }) } },
    { provide: AdminService, useValue: { listarUsuariosEmpresaAdmin: async (id) => (await nxDb.query('SELECT id, nome, email, status_usuario_id FROM public.usuario WHERE empresa_id = $1', [id])).rows, reenviarAcessoCliente: async () => ({ ok: true, emailSent: true }) } },
    { provide: AuthService, useValue: { emitirEEnviarLinkPrimeiroAcesso: async () => ({ tokenIssued: true, emailSent: true }) } },
    { provide: MailQueueService, useValue: { listarFila: async () => ({ data: [] }), processarProximosJobs: async () => ({ processados: 0 }), reenviarJob: async (id) => ({ ok: true, id }), listarSupressoes: async () => ({ data: [] }), liberarSupressao: async () => ({ ok: true }), enfileirar: async (p) => ({ id: crypto.randomUUID(), ...p }) } },
    { provide: PedidosService, useValue: { listarTodosAdmin: async () => ({ data: [], total: 0, page: 1, totalPages: 0 }), cancelarPedido: async (sessionId) => ({ id: crypto.randomUUID(), checkout_session_id: sessionId, status: 'cancelado' }) } },
    { provide: SecurityService, useValue: { logSecurityEvent: async () => {}, registrarEvento: async () => {} } },
  ],
})(B1NexaModule);

const nxApp = await NestFactory.create(B1NexaModule, { logger: false });
nxApp.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
await nxApp.listen(0, '127.0.0.1');
const nxUrl = `http://127.0.0.1:${nxApp.getHttpServer().address().port}`;

// ----------------------------------------------------------------------------
// 3. Boot REAL BaseSys HTTP Server pointing to REAL NexaERP HTTP Server
// ----------------------------------------------------------------------------
let activeAdminNivel = 'superadmin';
let fetchHook = null;
const bsServer = createBaseSysServer({
  pool: bsPool,
  nexaApiUrl: nxUrl,
  nexaApiKey: NEXA_KEY,
  nexaActorSecret: ACTOR_SECRET_HEX,
  fetchImpl: async (url, init) => {
    if (fetchHook) return fetchHook(url, init);
    return fetch(url, init);
  },
  autenticarAdmin: async (req) => {
    const hdr = String(req.headers['x-test-role'] || activeAdminNivel).toLowerCase();
    const a = ADMINS[hdr];
    if (!a) throw Object.assign(new Error('Token inválido.'), { status: 401 });
    const isSuper = a.nivel === 'superadmin';
    const isCore = isSuper || a.nivel === 'admin';
    const isFin = a.nivel === 'financeiro';
    const isSup = a.nivel === 'suporte';
    return {
      ...a,
      capabilities: {
        canCreateEmpresa: isSuper,
        canManageEmpresas: isCore,
        canManagePlanos: isSuper,
        canManageConfiguracoes: isCore,
        canManageAssinaturas: isSuper,
        canManageSistemas: isSuper,
        canManageAdmins: isSuper,
        canReenviarAcesso: isCore || isSup,
        canRegularizarAcessoEmergencial: isSuper,
        canOperateFinanceiro: isCore || isFin,
        canOperateFilaEmail: isCore || isSup,
        canViewAuditoria: true,
        canViewClientes: true,
        canViewFinanceiro: isCore || isFin,
      },
    };
  },
});
await new Promise((res) => bsServer.listen(0, '127.0.0.1', res));
const bsUrl = `http://127.0.0.1:${bsServer.address().port}`;

async function bsCall(method, reqPath, { body, role = 'superadmin', idemKey } = {}) {
  const res = await fetch(`${bsUrl}${reqPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-test-role': role,
      ...(idemKey ? { 'x-idempotency-key': idemKey } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    const detail = await fn();
    passed++;
    console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${name} — ${err?.stack || err?.message || err}`);
  }
}

try {
  // Verify secret helper rejects reuse of API key
  const badSec = resolveNexaActorSecret({}, NEXA_KEY, NEXA_KEY);
  assert.equal(badSec.ok, false);
  const okSec = resolveNexaActorSecret({}, ACTOR_SECRET_HEX, NEXA_KEY);
  assert.equal(okSec.ok, true);

  let clienteMatrizId;
  let empMatrizId;
  let assMatrizId;
  let empFilialId;
  let assFilialId;

  await test('1. Matriz RBAC por perfil (SuperAdmin exclusivo em criacao/planos/assinaturas/entitlements)', async () => {
    const sampleProv = {
      razaoSocial: 'Blocked RBAC Ltda', cnpj: '80111222000101', email: 'rbac@test.local',
      responsavelNome: 'R', responsavelCpf: '80111222301', telefone: '11999990000',
      cep: '01310100', rua: 'Av A', numero: '1', bairro: 'Centro', cidade: 'SP', uf: 'SP',
      segmentoCodigo: 'mercados', planoCodigo: 'profissional',
    };
    for (const role of ['admin', 'financeiro', 'suporte']) {
      assert.equal((await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/provisionar', { body: sampleProv, role })).status, 403);
      assert.equal((await bsCall('POST', '/api/basesys-admin/planos', { body: { sistema: 'nexaerp', codigo: 'x', nome: 'XX', valor_mensal: 10 }, role })).status, 403);
      assert.equal((await bsCall('POST', '/api/basesys-admin/assinaturas', { body: { sistema: 'nexaerp', plano_id: planoProfId, cliente_nome: 'XX', cliente_email: 'x@y.com' }, role })).status, 403);
    }
    // Proxy legado /api/auth/login removido
    assert.equal((await bsCall('POST', '/api/basesys-admin/nexaerp/auth/login', { body: {}, role: 'superadmin' })).status, 403);
    // Financeiro nao opera fila de email
    assert.equal((await bsCall('GET', '/api/basesys-admin/nexaerp-v2/mail/queue', { role: 'financeiro' })).status, 403);
    assert.equal((await bsCall('GET', '/api/basesys-admin/nexaerp-v2/mail/queue', { role: 'suporte' })).status, 200);
    return 'admin/fin/sup_bloqueados=403, legacy_login_proxy=403, mail_fin=403, mail_sup=200';
  });

  await test('2. Provisionamento 1:N (2 empresas NexaERP no mesmo cliente BaseSys) + idempotencia', async () => {
    const prov1 = {
      razaoSocial: 'Grupo Matriz Ltda', nomeFantasia: 'Matriz Mercados',
      cnpj: '81111222000110', email: 'matriz@grupo.test',
      responsavelNome: 'Carlos Grupo', responsavelCpf: '81111222310',
      telefone: '11988887777', cep: '01310100', rua: 'Av Paulista', numero: '100',
      bairro: 'Bela Vista', cidade: 'Sao Paulo', uf: 'SP',
      segmentoCodigo: 'mercados', planoId: planoProfId, cicloCobranca: 'mensal',
    };
    const r1 = await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/provisionar', { body: prov1, idemKey: 'b1-prov-matriz-001' });
    assert.equal(r1.status, 201, JSON.stringify(r1.json));
    clienteMatrizId = r1.json.cliente.id;
    empMatrizId = r1.json.empresa_id;
    assMatrizId = r1.json.assinatura.id;

    // Replay idempotente -> 200, mesmo ID, sem duplicar assinatura nem vinculo
    const r1Rep = await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/provisionar', { body: prov1, idemKey: 'b1-prov-matriz-001' });
    assert.equal(r1Rep.status, 200);
    assert.equal(r1Rep.json.idempotente, true);
    assert.equal(r1Rep.json.empresa_id, empMatrizId);

    // 2a empresa (Filial) no MESMO cliente BaseSys (1:N!)
    const prov2 = {
      ...prov1,
      cliente_id: clienteMatrizId,
      razaoSocial: 'Grupo Filial Sul Ltda', nomeFantasia: 'Filial Sul',
      cnpj: '81111222000291', email: 'filial@grupo.test',
      responsavelCpf: '81111222320',
    };
    const r2 = await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/provisionar', { body: prov2, idemKey: 'b1-prov-filial-001' });
    assert.equal(r2.status, 201, JSON.stringify(r2.json));
    assert.equal(r2.json.cliente.id, clienteMatrizId);
    empFilialId = r2.json.empresa_id;
    assFilialId = r2.json.assinatura.id;
    assert.notEqual(empFilialId, empMatrizId);

    const vincCnt = (await bsDb.query("SELECT count(*)::int AS n FROM public.basesys_cliente_vinculos WHERE cliente_id = $1 AND sistema = 'nexaerp'", [clienteMatrizId])).rows[0].n;
    assert.equal(vincCnt, 2);
    return `1N_vinculos=${vincCnt}, replay_idempotente=true`;
  });

  await test('3. Bloqueio de vinculo duplicado de empresa externa (409)', async () => {
    const cli2 = (await bsCall('POST', '/api/basesys-admin/clientes', {
      body: { nome: 'Outro Cliente', email: 'outro@cliente.test' },
    })).json.cliente;
    const dup = await bsCall('POST', `/api/basesys-admin/clientes/${cli2.id}/vinculos`, {
      body: { sistema: 'nexaerp', externo_id: empMatrizId, externo_nome: 'Tentativa Roubo' },
    });
    assert.equal(dup.status, 409);
    return 'unique_sistema_externo_id=409';
  });

  await test('4. Troca de plano, ciclo mensal <-> anual, modulos e limites (preservando historico)', async () => {
    // mensal -> anual na Matriz via PATCH /assinaturas/:id
    const eAnual = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assMatrizId}`, {
      body: { ciclo_cobranca: 'anual', valor_contratado: 1247.04, valor_mensal: 103.92 },
      idemKey: 'b1-ass-m2a-0001',
    });
    assert.equal(eAnual.status, 200, JSON.stringify(eAnual.json));
    assert.equal(eAnual.json.assinatura.ciclo_cobranca, 'anual');
    assert.equal(eAnual.json.assinatura.sync_estado, 'sincronizado');

    // Troca de plano (downgrade para basico) + limites
    const eDown = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assMatrizId}`, {
      body: { plano_id: planoBasicoId, ciclo_cobranca: 'mensal', modulos_slugs: ['nexa-padrao'], limites: { max_usuarios: 3 } },
      idemKey: 'b1-ass-down-0001',
    });
    assert.equal(eDown.status, 200, JSON.stringify(eDown.json));
    assert.deepEqual(eDown.json.nexa.modulos_ativos, ['nexa-padrao']);

    // Historico preservado no NexaERP (assinaturas anteriores marcadas como 8=substituida)
    const nxAss = (await nxDb.query('SELECT status_assinatura_id FROM public.assinatura WHERE empresa_id = $1 ORDER BY created_at ASC', [empMatrizId])).rows;
    assert.ok(nxAss.length >= 3, `Esperado historico de >=3 assinaturas, obtido ${nxAss.length}`);
    assert.equal(nxAss[0].status_assinatura_id, 8);
    return `anual=ok, downgrade_modulos=nexa-padrao, historico_nx=${nxAss.length}`;
  });

  await test('5. Suspensao, reativacao e preservacao de modulo expirado por downgrade', async () => {
    const s = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assMatrizId}`, {
      body: { status: 'suspensa', motivo: 'Inadimplencia teste B1' },
      idemKey: 'b1-susp-matriz-1',
    });
    assert.equal(s.status, 200);
    assert.equal(s.json.assinatura.status, 'suspensa');

    const a = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assMatrizId}`, {
      body: { status: 'ativa', motivo: 'Regularizacao teste B1' },
      idemKey: 'b1-reat-matriz-1',
    });
    assert.equal(a.status, 200);
    assert.equal(a.json.assinatura.status, 'ativa');

    // Filial segue intacta e ativa
    const filStatus = (await nxDb.query('SELECT status_empresa_id FROM public.empresa WHERE id = $1', [empFilialId])).rows[0].status_empresa_id;
    assert.equal(filStatus, 2);
    return 'susp->reat=ok, filial_isolada=ativa';
  });

  await test('6. Cancelamento definitivo e bloqueio de estados terminais', async () => {
    const c = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assFilialId}`, {
      body: { status: 'cancelada', motivo: 'Encerramento contratual filial' },
      idemKey: 'b1-canc-filial-1',
    });
    assert.equal(c.status, 200);
    assert.equal(c.json.assinatura.status, 'cancelada');

    // Financeiro tentando reativar cancelada -> 403
    const fReat = await bsCall('PATCH', `/api/basesys-admin/nexaerp-v2/empresas/${empFilialId}/status`, {
      body: { status: 'ativa', motivo: 'Tentativa financeiro' },
      role: 'financeiro',
      idemKey: 'b1-fin-reat-canc',
    });
    assert.equal(fReat.status, 403);

    // Tentar suspender empresa cancelada -> 409
    const badSusp = await bsCall('PATCH', `/api/basesys-admin/nexaerp-v2/empresas/${empFilialId}/status`, {
      body: { status: 'suspensa', motivo: 'Transicao invalida' },
      idemKey: 'b1-susp-canc-409',
    });
    assert.equal(badSusp.status, 409);
    return 'cancelada=ok, fin_reat=403, canc->susp=409';
  });

  await test('7. Falha/indisponibilidade do NexaERP NAO gera falso sucesso na BaseSys', async () => {
    fetchHook = async () => { throw new Error('ECONNREFUSED simulated NexaERP outage'); };
    try {
      const rFail = await bsCall('PATCH', `/api/basesys-admin/assinaturas/${assMatrizId}`, {
        body: { status: 'suspensa', motivo: 'Tentativa durante queda' },
        idemKey: 'b1-outage-susp-1',
      });
      assert.equal(rFail.status, 502);
      assert.equal(rFail.json.sync_estado, 'pendente_sync');
      assert.equal(rFail.json.reprocessavel, true);

      const dbAss = (await bsDb.query('SELECT status, sync_estado FROM public.basesys_assinaturas WHERE id = $1', [assMatrizId])).rows[0];
      assert.equal(dbAss.status, 'ativa', 'NAO pode marcar suspensa sem confirmacao do NexaERP');
      assert.equal(dbAss.sync_estado, 'pendente_sync');
    } finally {
      fetchHook = null;
    }

    // Reprocessar sync apos retorno do NexaERP -> sucesso sem duplicidade
    const reSync = await bsCall('POST', `/api/basesys-admin/assinaturas/${assMatrizId}/reprocessar-sync`, { body: {} });
    assert.equal(reSync.status, 200, JSON.stringify(reSync.json));
    assert.equal(reSync.json.assinatura.sync_estado, 'sincronizado');
    return 'outage=502_sem_falso_sucesso, status_preservado=ativa, reprocessar=sincronizado';
  });

  await test('8. Timeout apos execucao externa + reprocessamento idempotente sem duplicidade', async () => {
    const provTimeout = {
      cliente_id: clienteMatrizId,
      razaoSocial: 'Grupo Filial Timeout Ltda', nomeFantasia: 'Filial Timeout',
      cnpj: '81111222000372', email: 'timeout@grupo.test',
      responsavelNome: 'Carlos Timeout', responsavelCpf: '81111222330',
      telefone: '11988886666', cep: '01310100', rua: 'Av Paulista', numero: '300',
      bairro: 'Bela Vista', cidade: 'Sao Paulo', uf: 'SP',
      segmentoCodigo: 'mercados', planoId: planoProfId, cicloCobranca: 'mensal',
    };
    const timeoutKey = 'b1-timeout-prov-1';
    fetchHook = async (url, init) => {
      // Deixa NexaERP EXECUTAR de verdade, mas descarta resposta simulando timeout de rede!
      await fetch(url, init);
      const err = new Error('Simulated timeout after NexaERP commit');
      err.name = 'TimeoutError';
      throw err;
    };
    try {
      const rT = await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/provisionar', { body: provTimeout, idemKey: timeoutKey });
      assert.equal(rT.status, 504);
      assert.equal(rT.json.timeout, true);
      assert.equal(rT.json.reprocessavel, true);
      assert.equal(rT.json.idempotency_key, timeoutKey);
    } finally {
      fetchHook = null;
    }

    // Antes do reprocessamento, BaseSys NAO registrou vinculo como confirmado
    const beforeCnt = (await bsDb.query("SELECT count(*)::int AS n FROM public.basesys_cliente_vinculos WHERE metadados->>'cnpj' = '81111222000372'")).rows[0].n;
    assert.equal(beforeCnt, 0);

    // Reprocessa usando idempotency_key -> NexaERP devolve replay sem duplicar empresa!
    const rRec = await bsCall('POST', '/api/basesys-admin/nexaerp/empresas/reprocessar-provisionamento', {
      body: { idempotency_key: timeoutKey },
    });
    assert.equal(rRec.status, 200, JSON.stringify(rRec.json));
    assert.equal(rRec.json.idempotente, true);
    assert.equal((await nxDb.query("SELECT count(*)::int AS n FROM public.empresa WHERE cnpj = '81111222000372'")).rows[0].n, 1);
    assert.equal((await bsDb.query("SELECT count(*)::int AS n FROM public.basesys_cliente_vinculos WHERE metadados->>'cnpj' = '81111222000372'")).rows[0].n, 1);
    return 'timeout=504, antes_reproc_bs=0, reproc_idempotente=true, nx_1_bs_1=true';
  });

  await test('9. Stats centrais, catalogo de modulos e rotas nexaerp-v2 (saude/empresas/usuarios)', async () => {
    const st = await bsCall('GET', '/api/basesys-admin/stats');
    assert.equal(st.status, 200);
    assert.ok(st.json.nexaerpTotal >= 3);

    const cat = await bsCall('GET', '/api/basesys-admin/modulos-catalogo');
    assert.equal(cat.status, 200);
    assert.equal(cat.json.modulos.length, 4);

    const sd = await bsCall('GET', '/api/basesys-admin/nexaerp-v2/saude');
    assert.equal(sd.status, 200);
    assert.equal(sd.json.ok, true);

    const us = await bsCall('GET', `/api/basesys-admin/nexaerp-v2/empresas/${empMatrizId}/usuarios`);
    assert.equal(us.status, 200);
    assert.equal(us.json.usuarios.length, 1);
    return `stats_nexa=${st.json.nexaerpTotal}, modulos=4, saude=ok, usuarios=1`;
  });

  console.log(`\n=== RESUMO ETAPA B.1: PASS=${passed} | FAILED=${failed} | TOTAL=${passed + failed} ===`);
  if (failed > 0) process.exitCode = 1;
} finally {
  await new Promise((res) => bsServer.close(res));
  await nxApp.close();
  await bsDb.close();
  await nxDb.close();
}
