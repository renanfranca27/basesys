// Backend Central da BaseSys (Admin Multi-Produto, Clientes Centrais, Planos, Assinaturas, Auditoria e Proxies Seguros)
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  chamarNexaBaseSys,
  criarAtorTecnicoBaseSys,
  gerarIdempotencyKeyBaseSys,
  normalizarIdempotencyKey,
} from './nexaerpClient.js';
import { executarRotinaFinanceiraCentral } from './billingScheduler.js';
import { chamarTramiteBaseSys } from './tramiteClient.js';

const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || '127.0.0.1';
const DATABASE_URL = process.env.BASESYS_DATABASE_URL;
const SUPABASE_URL = String(process.env.BASESYS_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SECRET_KEY = String(process.env.BASESYS_SUPABASE_SECRET_KEY || '').trim();
let TRAMITE_API_URL = String(process.env.TRAMITE_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
let TRAMITE_BASESYS_KEY = String(process.env.TRAMITE_BASESYS_KEY || '').trim();
let TRAMITE_BASESYS_ACTOR_SECRET = String(
  process.env.TRAMITE_BASESYS_ACTOR_SECRET || process.env.BASESYS_ACTOR_SIGNING_SECRET || '',
).trim();
let NEXAERP_API_URL = String(process.env.NEXAERP_API_URL || 'https://nexaerp.shardweb.app').replace(/\/+$/, '');
let NEXAERP_BASESYS_KEY = String(process.env.NEXAERP_BASESYS_KEY || '').trim();
let NEXAERP_BASESYS_ACTOR_SECRET = String(
  process.env.NEXAERP_BASESYS_ACTOR_SECRET || process.env.BASESYS_ACTOR_SIGNING_SECRET || '',
).trim();
let _fetchImpl = fetch;
let _autenticarAdminOverride = null;
const ORIGENS = new Set(
  String(process.env.CORS_ORIGENS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const IS_MAIN_MODULE = Boolean(
  process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]),
);

if (!DATABASE_URL && IS_MAIN_MODULE) {
  throw new Error('BASESYS_DATABASE_URL não configurada.');
}

let pool = DATABASE_URL
  ? new pg.Pool({
      connectionString: DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    })
  : null;

if (pool) {
  pool.on('error', (err) => {
    console.error('[BaseSys PG Pool]', err?.code || err?.name || 'POOL_ERROR');
  });
}

// Matriz definitiva de permissões (Etapa B.1 / A3-05)
function capabilitiesDe(nivel) {
  const isSuper = nivel === 'superadmin';
  const isCore = nivel === 'superadmin' || nivel === 'admin';
  const isSuporte = nivel === 'suporte';
  const isFinanceiro = nivel === 'financeiro';
  const isAny = isCore || isSuporte || isFinanceiro;
  return {
    canCreateEmpresa: isSuper,
    canManageEmpresas: isCore,
    canManagePlanos: isSuper,
    canManageConfiguracoes: isCore,
    canManageAssinaturas: isSuper,
    canManageSistemas: isSuper,
    canManageAdmins: isSuper,
    canReenviarAcesso: isCore || isSuporte,
    canRegularizarAcessoEmergencial: isSuper,
    canOperateFinanceiro: isCore || isFinanceiro,
    canOperateFilaEmail: isCore || isSuporte,
    canViewAuditoria: isAny,
    canViewClientes: isAny,
    canViewFinanceiro: isCore || isFinanceiro,
  };
}

const CATALOGO_MODULOS_NEXAERP = [
  { id: 'nexa-padrao', slug: 'nexa-padrao', codigo: 'nexa-padrao', nome: 'Nexa Padrão', descricao: 'Operação base (cadastros, vendas, clientes e relatórios essenciais).', ativo: true },
  { id: 'nexa-gestao', slug: 'nexa-gestao', codigo: 'nexa-gestao', nome: 'Nexa Gestão', descricao: 'Gestão avançada de estoque, financeiro, compras e indicadores.', ativo: true },
  { id: 'nexa-fiscal', slug: 'nexa-fiscal', codigo: 'nexa-fiscal', nome: 'Nexa Fiscal', descricao: 'Emissão fiscal (NFC-e / NF-e) e controles tributários.', ativo: true },
  { id: 'nexa-premium', slug: 'nexa-premium', codigo: 'nexa-premium', nome: 'Nexa Premium', descricao: 'Recursos avançados, automações e multi-operação.', ativo: true },
];

const CATALOGO_MODULOS_TRAMITE = [
  { id: 'radar', slug: 'radar', codigo: 'radar', nome: 'Painel e Radar', grupo: 'Atendimento', ativo: true },
  { id: 'whatsapp', slug: 'whatsapp', codigo: 'whatsapp', nome: 'WhatsApp', grupo: 'Atendimento', ativo: true },
  { id: 'agenda', slug: 'agenda', codigo: 'agenda', nome: 'Agenda e tarefas', grupo: 'Atendimento', ativo: true },
  { id: 'clientes', slug: 'clientes', codigo: 'clientes', nome: 'Clientes e contatos', grupo: 'Atendimento', ativo: true },
  { id: 'documentos', slug: 'documentos', codigo: 'documentos', nome: 'Documentos', grupo: 'Atendimento', ativo: true },
  { id: 'processos', slug: 'processos', codigo: 'processos', nome: 'Processos e cronogramas', grupo: 'Jurídico', ativo: true },
  { id: 'intimacoes', slug: 'intimacoes', codigo: 'intimacoes', nome: 'Intimações', grupo: 'Jurídico', ativo: true },
  { id: 'pecas', slug: 'pecas', codigo: 'pecas', nome: 'Peças e petições', grupo: 'Jurídico', ativo: true },
  { id: 'financeiro', slug: 'financeiro', codigo: 'financeiro', nome: 'Financeiro (honorários)', grupo: 'Gestão', ativo: true },
  { id: 'relatorios', slug: 'relatorios', codigo: 'relatorios', nome: 'Relatórios', grupo: 'Gestão', ativo: true },
  { id: 'chat', slug: 'chat', codigo: 'chat', nome: 'Chat da equipe', grupo: 'Escritório', ativo: true },
  { id: 'equipe', slug: 'equipe', codigo: 'equipe', nome: 'Equipe e auditoria', grupo: 'Escritório', ativo: true },
  { id: 'configuracoes', slug: 'configuracoes', codigo: 'configuracoes', nome: 'Configurações', grupo: 'Escritório', ativo: true },
];

const tokensRevogados = new Map();

function hashTokenSessao(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function limparTokensRevogadosExpirados() {
  const agora = Date.now();
  for (const [k, exp] of tokensRevogados.entries()) {
    if (exp <= agora) tokensRevogados.delete(k);
  }
}

function registrarTokenRevogado(token, ttlMs = 24 * 60 * 60 * 1000) {
  if (!token) return;
  if (tokensRevogados.size > 2000) limparTokensRevogadosExpirados();
  tokensRevogados.set(hashTokenSessao(token), Date.now() + ttlMs);
}

function tokenEstaRevogado(token) {
  if (!token) return false;
  const key = hashTokenSessao(token);
  const exp = tokensRevogados.get(key);
  if (!exp) return false;
  if (exp <= Date.now()) {
    tokensRevogados.delete(key);
    return false;
  }
  return true;
}

const eventosWebhookProcessados = new Map();
const filasSyncVinculo = new Map();

function limparEventosWebhookExpirados() {
  const agora = Date.now();
  for (const [k, exp] of eventosWebhookProcessados.entries()) {
    if (exp <= agora) eventosWebhookProcessados.delete(k);
  }
}

function webhookEventoJaProcessado(chave) {
  if (!chave) return false;
  const exp = eventosWebhookProcessados.get(chave);
  if (!exp) return false;
  if (exp <= Date.now()) {
    eventosWebhookProcessados.delete(chave);
    return false;
  }
  return true;
}

function registrarWebhookEventoProcessado(chave, ttlMs = 24 * 60 * 60 * 1000) {
  if (!chave) return;
  if (eventosWebhookProcessados.size > 5000) limparEventosWebhookExpirados();
  eventosWebhookProcessados.set(chave, Date.now() + ttlMs);
}

function enfileirarPorVinculo(chave, fn) {
  const anterior = filasSyncVinculo.get(chave) || Promise.resolve();
  const proxima = anterior.catch(() => null).then(fn);
  const cleanup = proxima.finally(() => {
    if (filasSyncVinculo.get(chave) === cleanup) {
      filasSyncVinculo.delete(chave);
    }
  });
  filasSyncVinculo.set(chave, cleanup);
  return proxima;
}

function normalizarSubPathProxy(rawSubPath) {
  let decoded = String(rawSubPath || '');
  for (let i = 0; i < 2; i++) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      throw Object.assign(new Error('Caminho de proxy inválido.'), { status: 400 });
    }
    if (next === decoded) break;
    decoded = next;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || /(^|\/)\.\.(\/|$)/.test(decoded)) {
    throw Object.assign(new Error('Caminho de proxy inválido.'), { status: 400 });
  }
  const limpo = decoded.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
  return limpo.startsWith('/') ? limpo : `/${limpo}`;
}

function validarPermissaoProxy(admin, produto, method, rawSubPath) {
  const m = String(method || 'GET').toUpperCase();
  const norm = normalizarSubPathProxy(rawSubPath);
  const low = norm.toLowerCase();
  const uuidSeg = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

  if (produto === 'tramite') {
    if (m === 'GET') {
      if (
        low === '/api/basesys/saude' ||
        low === '/api/basesys/modulos' ||
        low === '/api/basesys/escritorios' ||
        /^\/api\/basesys\/escritorios\/\d+$/.test(low) ||
        /^\/api\/basesys\/escritorios\/\d+\/usuarios$/.test(low)
      ) {
        exigirPermissao(admin, 'canViewClientes');
        return norm;
      }
      throw Object.assign(new Error('Rota não autorizada no proxy Trâmite.'), { status: 403 });
    }
    if (m === 'POST' && low === '/api/basesys/escritorios') {
      exigirPermissao(admin, 'canCreateEmpresa');
      return norm;
    }
    if (m === 'POST' && /^\/api\/basesys\/escritorios\/\d+\/notificar-cobranca$/.test(low)) {
      exigirPermissao(admin, 'canOperateFinanceiro');
      return norm;
    }
    if (m === 'PATCH' && /^\/api\/basesys\/escritorios\/\d+\/entitlements$/.test(low)) {
      exigirPermissao(admin, 'canManageAssinaturas');
      return norm;
    }
    if (m === 'PATCH' && /^\/api\/basesys\/escritorios\/\d+\/status$/.test(low)) {
      if (!admin.capabilities?.canManageEmpresas && !admin.capabilities?.canOperateFinanceiro) {
        throw Object.assign(new Error('Permissão insuficiente para alterar status no Trâmite.'), { status: 403 });
      }
      return norm;
    }
    if (m === 'PATCH' && /^\/api\/basesys\/escritorios\/\d+$/.test(low)) {
      exigirPermissao(admin, 'canManageEmpresas');
      return norm;
    }
    throw Object.assign(new Error('Rota ou método não autorizado no proxy Trâmite.'), { status: 403 });
  }

  if (produto === 'nexaerp') {
    if (m === 'GET') {
      if (
        low === '/api/empresas' ||
        new RegExp(`^/api/empresas/${uuidSeg}$`).test(low) ||
        new RegExp(`^/api/admin/empresas/${uuidSeg}/usuarios$`).test(low) ||
        low === '/api/planos' ||
        new RegExp(`^/api/planos/${uuidSeg}$`).test(low) ||
        low === '/api/modelos' ||
        /^\/api\/modelos\/[a-z0-9_-]+$/.test(low) ||
        low === '/api/segmentos'
      ) {
        exigirPermissao(admin, 'canViewClientes');
        return norm;
      }
      if (low === '/api/mail/fila' || low.startsWith('/api/mail/')) {
        exigirPermissao(admin, 'canOperateFilaEmail');
        return norm;
      }
      if (
        low === '/api/faturas' ||
        low.startsWith('/api/faturas/') ||
        low === '/api/assinaturas' ||
        low.startsWith('/api/assinaturas/') ||
        low === '/api/pedidos' ||
        low.startsWith('/api/pedidos/') ||
        low === '/api/pagamentos' ||
        low.startsWith('/api/pagamentos/') ||
        low === '/api/cobrancas-avulsas' ||
        low.startsWith('/api/cobrancas-avulsas/') ||
        low === '/api/admin/stats'
      ) {
        exigirPermissao(admin, 'canViewFinanceiro');
        return norm;
      }
      if (low === '/api/admin/configuracoes') {
        exigirPermissao(admin, 'canManageConfiguracoes');
        return norm;
      }
      throw Object.assign(new Error('Rota não autorizada no proxy NexaERP.'), { status: 403 });
    }

    if (
      (m === 'POST' && new RegExp(`^/api/empresas/${uuidSeg}/reenviar-acesso$`).test(low)) ||
      (m === 'POST' && new RegExp(`^/api/admin/usuarios/${uuidSeg}/reenviar-acesso$`).test(low))
    ) {
      exigirPermissao(admin, 'canReenviarAcesso');
      return norm;
    }
    if (
      (m === 'POST' && new RegExp(`^/api/empresas/${uuidSeg}/reprocessar-ativacao$`).test(low)) ||
      (m === 'POST' && new RegExp(`^/api/admin/empresas/${uuidSeg}/reprocessar-ativacao$`).test(low)) ||
      (m === 'POST' && low === '/api/admin/financeiro/executar-rotina') ||
      (['POST', 'PATCH'].includes(m) && (low === '/api/faturas' || low.startsWith('/api/faturas/'))) ||
      (['POST', 'PATCH'].includes(m) && (low === '/api/pagamentos' || low.startsWith('/api/pagamentos/')))
    ) {
      exigirPermissao(admin, 'canOperateFinanceiro');
      return norm;
    }
    if (
      m === 'POST' &&
      (new RegExp(`^/api/assinaturas/${uuidSeg}/regularizar-bloqueio$`).test(low) ||
        new RegExp(`^/api/assinaturas/${uuidSeg}/cancelar$`).test(low) ||
        new RegExp(`^/api/assinaturas/${uuidSeg}/modulos$`).test(low))
    ) {
      exigirPermissao(admin, 'canManageAssinaturas');
      return norm;
    }
    if (m === 'POST' && new RegExp(`^/api/auth/admin/usuarios/${uuidSeg}/regularizar-acesso$`).test(low)) {
      exigirPermissao(admin, 'canRegularizarAcessoEmergencial');
      return norm;
    }
    if (m === 'POST' && (low === '/api/empresas' || low === '/api/auth/register')) {
      exigirPermissao(admin, 'canCreateEmpresa');
      return norm;
    }
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(m) && (low === '/api/planos' || low.startsWith('/api/planos/'))) {
      exigirPermissao(admin, 'canManagePlanos');
      return norm;
    }
    if (['PATCH', 'DELETE'].includes(m) && new RegExp(`^/api/empresas/${uuidSeg}$`).test(low)) {
      exigirPermissao(admin, 'canManageEmpresas');
      return norm;
    }
    if (
      (['POST', 'PUT'].includes(m) && low === '/api/admin/configuracoes') ||
      (m === 'POST' && (low === '/api/admin/gateway/validar' || low === '/api/admin/configuracoes/testar-gateway'))
    ) {
      exigirPermissao(admin, 'canManageConfiguracoes');
      return norm;
    }
    if (m === 'POST' && low.startsWith('/api/mail/')) {
      exigirPermissao(admin, 'canOperateFilaEmail');
      return norm;
    }
    throw Object.assign(new Error('Rota ou método não autorizado no proxy NexaERP.'), { status: 403 });
  }

  throw Object.assign(new Error('Produto de proxy não suportado.'), { status: 403 });
}

function ehEmailValido(v) {
  if (typeof v !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

function ehUuidValido(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '').trim());
}

function validarDataOuNula(v, nomeCampo = 'Data') {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const s = String(v).trim();
  const mDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (mDate) {
    const y = Number(mDate[1]);
    const mo = Number(mDate[2]);
    const d = Number(mDate[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      throw Object.assign(new Error(`${nomeCampo} inválida.`), { status: 422 });
    }
    return s;
  }
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) {
    throw Object.assign(new Error(`${nomeCampo} inválida.`), { status: 422 });
  }
  return s;
}

function validarValorNaoNegativo(v, nomeCampo, obrigatorio = false) {
  if (v === null || v === undefined || String(v).trim() === '') {
    if (obrigatorio) {
      throw Object.assign(new Error(`${nomeCampo} é obrigatório.`), { status: 422 });
    }
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) {
    throw Object.assign(
      new Error(`${nomeCampo} inválido. Informe um número maior ou igual a zero.`),
      { status: 422 },
    );
  }
  return n;
}

function mapearErroPg(err) {
  const code = String(err?.code || '');
  if (code === '23505') {
    const c = String(err?.constraint || '').toLowerCase();
    let msg = 'Registro duplicado: os dados informados já estão cadastrados.';
    if (c.includes('documento')) msg = 'Já existe uma empresa cadastrada com este documento.';
    else if (c.includes('email')) msg = 'Já existe um registro cadastrado com este e-mail.';
    else if (c.includes('codigo')) msg = 'Já existe um registro cadastrado com este código.';
    else if (c.includes('vinculos')) msg = 'Já existe um vínculo cadastrado para este cliente e sistema.';
    else if (c.includes('asaas_payment_id')) msg = 'Já existe uma fatura vinculada a este identificador de pagamento.';
    return { status: 409, erro: msg };
  }
  if (code === '23514') {
    return { status: 422, erro: 'Dados inválidos: um ou mais valores não atendem às regras permitidas.' };
  }
  if (code === '22P02') {
    return { status: 400, erro: 'Formato de dado ou identificador inválido.' };
  }
  if (code === '23503') {
    return { status: 422, erro: 'Referência inválida ou registro relacionado não encontrado.' };
  }
  if (code === '23502') {
    return { status: 400, erro: 'Campos obrigatórios ausentes.' };
  }
  if (code === '22007' || code === '22008') {
    return { status: 400, erro: 'Data ou hora em formato inválido.' };
  }
  console.error('[BaseSys PG]', code || 'UNKNOWN');
  return { status: 500, erro: 'Erro interno ao processar operação no banco de dados.' };
}

function enviar(res, status, dados) {
  const body = JSON.stringify(dados);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function aplicarCors(req, res) {
  const origem = String(req.headers.origin || '');
  if (origem && ORIGENS.has(origem)) {
    res.setHeader('Access-Control-Allow-Origin', origem);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Nexa-Token, X-Idempotency-Key, X-Checkout-Token',
      'Access-Control-Max-Age': '600',
    });
    res.end();
    return true;
  }
  return false;
}

async function lerJson(req, limite = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limite) throw Object.assign(new Error('Corpo muito grande.'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('JSON inválido.'), { status: 400 });
  }
}

async function autenticarAdmin(req) {
  if (_autenticarAdminOverride) {
    return _autenticarAdminOverride(req);
  }
  const auth = String(req.headers.authorization || '');
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) throw Object.assign(new Error('Token ausente.'), { status: 401 });
  if (tokenEstaRevogado(token)) throw Object.assign(new Error('Sessão revogada. Faça login novamente.'), { status: 401 });

  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: SUPABASE_SECRET_KEY,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Object.assign(new Error('Sessão inválida ou expirada.'), { status: 401 });
  const supaUser = await r.json();
  const adm = (
    await pool.query(
      'SELECT id, auth_user_id, nome, email, nivel, ativo FROM public.basesys_admins WHERE auth_user_id = $1 AND ativo = true',
      [supaUser.id],
    )
  ).rows[0];
  if (!adm) throw Object.assign(new Error('Usuário não autorizado no Painel Admin da BaseSys.'), { status: 403 });
  return { ...adm, capabilities: capabilitiesDe(adm.nivel), token };
}

async function registrarAuditoria(admin, acao, entidade, entidadeId, sistema = null, detalhes = {}) {
  await pool
    .query(
      `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [admin?.id || null, admin?.email || null, acao, sistema, entidade, entidadeId ? String(entidadeId) : null, JSON.stringify(detalhes)],
    )
    .catch(() => null);
}

async function chamarServico(sistema, operacao, url, init = {}, idempotencyKey = null) {
  if (idempotencyKey) {
    const prev = (
      await pool.query(
        'SELECT status, http_status, resposta FROM public.basesys_integracao_logs WHERE sistema = $1 AND operacao = $2 AND idempotency_key = $3',
        [sistema, operacao, idempotencyKey],
      )
    ).rows[0];
    if (prev && prev.status === 'confirmada') {
      return { ok: true, status: prev.http_status || 200, data: prev.resposta, cached: true };
    }
  }

  let logId = null;
  try {
    const ins = await pool.query(
      `INSERT INTO public.basesys_integracao_logs (sistema, operacao, idempotency_key, status, payload)
       VALUES ($1, $2, $3, 'pendente', $4)
       ON CONFLICT (sistema, operacao, idempotency_key) WHERE idempotency_key IS NOT NULL
       DO UPDATE SET status = 'pendente', erro = NULL RETURNING id`,
      [sistema, operacao, idempotencyKey, JSON.stringify(init.bodyObj || {})],
    );
    logId = ins.rows[0]?.id;
  } catch {
    /* log optional */
  }

  try {
    const res = await fetch(url, {
      method: init.method || 'GET',
      headers: init.headers || {},
      body: init.body,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok;
    if (logId) {
      await pool
        .query(
          `UPDATE public.basesys_integracao_logs
           SET status = $2, http_status = $3, resposta = $4, erro = $5
           WHERE id = $1`,
          [logId, ok ? 'confirmada' : 'falha', res.status, JSON.stringify(data), ok ? null : data?.erro || data?.message || `HTTP ${res.status}`],
        )
        .catch(() => null);
    }
    return { ok, status: res.status, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha de comunicação';
    if (logId) {
      await pool
        .query(`UPDATE public.basesys_integracao_logs SET status = 'falha', erro = $2 WHERE id = $1`, [logId, msg])
        .catch(() => null);
    }
    return { ok: false, status: 502, data: { erro: msg } };
  }
}

function exigirPermissao(admin, cap) {
  if (!admin.capabilities[cap]) {
    throw Object.assign(new Error('Seu perfil administrativo não possui permissão para esta operação.'), { status: 403 });
  }
}

async function executarTransacao(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => null);
    throw err;
  } finally {
    client.release();
  }
}

function mapearStatusNexaBaseSys(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'ativo' || s === 'ativa') return 'ativa';
  if (s === 'suspenso' || s === 'suspensa') return 'suspensa';
  if (s === 'bloqueado' || s === 'bloqueada') return 'bloqueada';
  if (s === 'cancelado' || s === 'cancelada') return 'cancelada';
  return null;
}

function mapearStatusCentralPorNexa(statusNexa) {
  const s = String(statusNexa || '').trim().toLowerCase();
  if (s === 'ativa' || s === 'ativo') return { vinculo: 'ativo', assinatura: 'ativa' };
  if (s === 'cancelada' || s === 'cancelado') return { vinculo: 'cancelado', assinatura: 'cancelada' };
  return { vinculo: 'suspenso', assinatura: 'suspensa' };
}

function normalizarModulosSlugs(raw) {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw Object.assign(new Error('modulos_slugs deve ser uma lista de strings.'), { status: 422 });
  }
  if (raw.length === 0) {
    throw Object.assign(new Error('modulos_slugs não pode ser vazio quando informado.'), { status: 422 });
  }
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const slug = String(item || '').trim().toLowerCase();
    if (!slug) {
      throw Object.assign(new Error('Slug de módulo vazio ou inválido.'), { status: 422 });
    }
    if (!seen.has(slug)) {
      seen.add(slug);
      out.push(slug);
    }
  }
  return out;
}

async function persistirSyncStatusVinculoErro(vinculoId, errMsg, idempotencyKey = null) {
  await pool
    .query(
      `UPDATE public.basesys_cliente_vinculos
          SET sync_estado = 'pendente_sync',
              sync_erro = $2,
              atualizado_em = NOW()
        WHERE id = $1`,
      [vinculoId, String(errMsg || '').slice(0, 500)],
    )
    .catch((err) => {
      if (err?.code !== '42703') throw err;
    });
  if (idempotencyKey) {
    await pool
      .query(
        `UPDATE public.basesys_assinaturas
            SET sync_estado = 'pendente_sync',
                sync_erro = $2,
                ultima_idempotency_key = $3,
                atualizado_em = NOW()
          WHERE sistema = 'nexaerp'
            AND cliente_externo_id = (SELECT externo_id FROM public.basesys_cliente_vinculos WHERE id = $1)`,
        [vinculoId, String(errMsg || '').slice(0, 500), idempotencyKey],
      )
      .catch((err) => {
        if (err?.code !== '42703') throw err;
      });
  }
}

function mapearStatusTramiteBaseSys(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'ativo' || s === 'ativa') return 'ativa';
  if (s === 'suspenso' || s === 'suspensa') return 'suspensa';
  if (s === 'bloqueado' || s === 'bloqueada') return 'bloqueada';
  if (s === 'cancelado' || s === 'cancelada') return 'cancelada';
  return null;
}

async function sincronizarStatusVinculo(vinculo, novoStatus, idempotencyKey = null, adminOrEmail = null, opts = {}) {
  const adminObj = adminOrEmail && typeof adminOrEmail === 'object' ? adminOrEmail : null;
  let r = { ok: true, status: 200, data: {}, cached: false, idempotencyKey };
  if (vinculo.sistema === 'tramite') {
    const statusTramite = mapearStatusTramiteBaseSys(novoStatus);
    if (!statusTramite) {
      const errMsg = `Status inválido para sincronização com Trâmite: ${novoStatus}.`;
      await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
      return { ok: false, status: 422, erro: errMsg, estado: 'pendente_sync' };
    }
    if (!adminObj || !adminObj.id || !adminObj.email || !adminObj.nivel) {
      const errMsg =
        'Sincronização com Trâmite via /api/basesys/* exige identidade autenticada completa de administrador BaseSys (id, email, nivel).';
      await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
      return {
        ok: false,
        status: 403,
        erro: errMsg,
        estado: 'pendente_sync',
        codigo: 'TRAMITE_ACTOR_REQUIRED',
      };
    }
    if ((adminObj.actor_type === 'service' || adminObj.nivel === 'servico_financeiro') && !['ativa', 'suspensa', 'bloqueada'].includes(statusTramite)) {
      const errMsg = `Ator técnico não pode comandar status '${statusTramite}' no Trâmite.`;
      await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
      return { ok: false, status: 403, erro: errMsg, estado: 'pendente_sync' };
    }
    const payload = {
      status: statusTramite,
      motivo: String(opts.motivo || `Alteração de status para ${statusTramite} via BaseSys Central`).slice(0, 500),
      origemDecisao: String(opts.origemDecisao || 'basesys_admin').slice(0, 80),
    };
    r = await chamarTramiteBaseSys({
      pool,
      baseUrl: TRAMITE_API_URL,
      apiKey: TRAMITE_BASESYS_KEY,
      actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
      admin: adminObj,
      method: 'PATCH',
      path: `/api/basesys/escritorios/${encodeURIComponent(vinculo.externo_id)}/status`,
      body: payload,
      targetEscritorioId: String(vinculo.externo_id),
      idempotencyKey: idempotencyKey || undefined,
      operacao: `vinculo.status.${vinculo.externo_id}`,
      fetchImpl: _fetchImpl,
    });
  } else if (vinculo.sistema === 'nexaerp') {
    const statusNexa = mapearStatusNexaBaseSys(novoStatus);
    if (!statusNexa) {
      const errMsg = `Status inválido para sincronização com NexaERP: ${novoStatus}.`;
      await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
      return { ok: false, status: 422, erro: errMsg, estado: 'pendente_sync' };
    }

    if (!adminObj || !adminObj.id || !adminObj.email || !adminObj.nivel) {
      const errMsg =
        'Sincronização com NexaERP via /api/basesys/* exige identidade autenticada completa de administrador BaseSys (id, email, nivel).';
      await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
      return {
        ok: false,
        status: 403,
        erro: errMsg,
        estado: 'pendente_sync',
        codigo: 'NEXAERP_ACTOR_REQUIRED',
      };
    }

    if (vinculo.sistema === 'nexaerp' && adminObj && (adminObj.actor_type === 'service' || adminObj.nivel === 'servico_financeiro')) {
      // Ator técnico de serviço só pode enviar status 'ativa', 'suspensa' ou 'bloqueada' com origem de automação
      if (!['ativa', 'suspensa', 'bloqueada'].includes(statusNexa)) {
        const errMsg = `Ator técnico não pode comandar status '${statusNexa}'.`;
        await persistirSyncStatusVinculoErro(vinculo.id, errMsg, idempotencyKey);
        return { ok: false, status: 403, erro: errMsg, estado: 'pendente_sync' };
      }
    }

    const payload = {
      status: statusNexa,
      motivo: String(opts.motivo || `Alteração de status para ${statusNexa} via BaseSys Central`).slice(0, 500),
      origemDecisao: String(opts.origemDecisao || 'basesys_admin').slice(0, 80),
      ...(opts.proximaCobranca ? { proximaCobranca: opts.proximaCobranca } : {}),
      ...(opts.planoIdReativacao ? { planoIdReativacao: opts.planoIdReativacao } : {}),
    };

    r = await chamarNexaBaseSys({
      pool,
      baseUrl: NEXAERP_API_URL,
      apiKey: NEXAERP_BASESYS_KEY,
      actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
      admin: adminObj,
      method: 'PATCH',
      path: `/api/basesys/empresas/${encodeURIComponent(vinculo.externo_id)}/status`,
      body: payload,
      targetEmpresaId: vinculo.externo_id,
      idempotencyKey: idempotencyKey || undefined,
      operacao: `vinculo.status.${vinculo.externo_id}`,
      fetchImpl: _fetchImpl,
    });
  }

  if (!r.ok) {
    const errMsg = String(r.data?.erro || r.data?.message || `HTTP ${r.status}`).slice(0, 500);
    await persistirSyncStatusVinculoErro(vinculo.id, errMsg, r.idempotencyKey || idempotencyKey);
    return {
      ok: false,
      status: r.status || 502,
      erro: errMsg,
      estado: 'pendente_sync',
      idempotency_key: r.idempotencyKey || idempotencyKey,
      timeout: Boolean(r.timeout),
    };
  }

  const statusVinculoDb =
    vinculo.sistema === 'nexaerp'
      ? mapearStatusCentralPorNexa(novoStatus).vinculo
      : novoStatus === 'ativo' || novoStatus === 'ativa'
        ? 'ativo'
        : 'suspenso';

  let upd;
  try {
    upd = (
      await pool.query(
        `UPDATE public.basesys_cliente_vinculos
            SET status = $2,
                sync_estado = 'sincronizado',
                sync_erro = NULL,
                ultima_sincronizacao_em = NOW(),
                atualizado_em = NOW()
          WHERE id = $1
          RETURNING *`,
        [vinculo.id, statusVinculoDb],
      )
    ).rows[0];
  } catch (err) {
    if (err?.code !== '42703') throw err;
    upd = (
      await pool.query(
        `UPDATE public.basesys_cliente_vinculos SET status = $2 WHERE id = $1 RETURNING *`,
        [vinculo.id, statusVinculoDb],
      )
    ).rows[0];
  }
  return {
    ok: true,
    status: 200,
    vinculo: upd,
    nexa: r.data,
    idempotency_key: r.idempotencyKey || idempotencyKey,
    cached: Boolean(r.cached || r.data?.idempotente),
    estado: 'sincronizado',
  };
}

async function sincronizarStatusPorFatura(fatura, novoStatusVinculo, adminOrEmail = null, origemDecisao = 'basesys_financeiro') {
  let externoId = fatura.cliente_externo_id ? String(fatura.cliente_externo_id) : '';
  if (!externoId && fatura.assinatura_id) {
    const ass = (
      await pool.query('SELECT cliente_externo_id FROM public.basesys_assinaturas WHERE id = $1', [fatura.assinatura_id])
    ).rows[0];
    externoId = ass?.cliente_externo_id ? String(ass.cliente_externo_id) : '';
  }
  if (!externoId) return null;

  return enfileirarPorVinculo(`${fatura.sistema}:${externoId}`, async () => {
    // Reler o estado atual da assinatura antes de disparar sync externa para evitar inversão fora de ordem
    if (fatura.assinatura_id) {
      const assAtual = (
        await pool.query('SELECT status FROM public.basesys_assinaturas WHERE id = $1', [fatura.assinatura_id])
      ).rows[0];
      if (assAtual) {
        if (novoStatusVinculo === 'ativo' && ['cancelada', 'suspensa'].includes(assAtual.status)) {
          return { ok: true, ignorado: true, motivo: 'estado_atual_assinatura_impede_ativacao' };
        }
        if (novoStatusVinculo === 'suspenso' && assAtual.status === 'ativa') {
          return { ok: true, ignorado: true, motivo: 'assinatura_ja_reativada' };
        }
      }
    }

    const vinculo = (
      await pool.query(
        'SELECT * FROM public.basesys_cliente_vinculos WHERE sistema = $1 AND externo_id = $2 LIMIT 1',
        [fatura.sistema, externoId],
      )
    ).rows[0];
    if (!vinculo) return null;

    const sufixo = novoStatusVinculo === 'ativo' ? 'ativar' : 'suspender';
    return sincronizarStatusVinculo(vinculo, novoStatusVinculo, `fatura.${fatura.id}.${sufixo}`, adminOrEmail, {
      motivo: novoStatusVinculo === 'ativo' ? `Regularização por pagamento da fatura ${fatura.id}` : `Suspensão por fatura ${fatura.id}`,
      origemDecisao,
    });
  });
}

async function sincronizarAtivacaoPorFatura(fatura, adminOrEmail = null) {
  return sincronizarStatusPorFatura(fatura, 'ativo', adminOrEmail);
}

function obterChaveMestraSecrets() {
  const raw = String(process.env.BASESYS_SECRETS_KEY || '').trim();
  if (!raw) {
    throw Object.assign(
      new Error('Chave mestra BASESYS_SECRETS_KEY ausente no servidor BaseSys.'),
      { status: 503 },
    );
  }

  let buf = null;
  if (/^[0-9a-f]+$/i.test(raw) && raw.length % 2 === 0) {
    buf = Buffer.from(raw, 'hex');
  } else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) {
    const norm = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (norm.length % 4)) % 4;
    const padded = norm + '='.repeat(padLen);
    const decoded = Buffer.from(padded, 'base64');
    if (decoded.length > 0 && decoded.toString('base64').replace(/=+$/, '') === norm.replace(/=+$/, '')) {
      buf = decoded;
    }
  }

  if (!buf) {
    throw Object.assign(
      new Error('Formato de BASESYS_SECRETS_KEY inválido. Utilize Base64 ou Hexadecimal.'),
      { status: 503 },
    );
  }
  if (buf.length < 32) {
    throw Object.assign(
      new Error('Chave mestra BASESYS_SECRETS_KEY insuficiente: mínimo de 32 bytes após decodificação.'),
      { status: 503 },
    );
  }
  return crypto.createHash('sha256').update(buf).digest();
}

function cifrarSegredo(textoPlano) {
  const key = obterChaveMestraSecrets();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(textoPlano), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: enc.toString('base64'),
  };
}

function decifrarSegredo(pacote) {
  if (!pacote || typeof pacote !== 'object' || !pacote.iv || !pacote.tag || !pacote.ciphertext) {
    throw Object.assign(new Error('Estrutura criptografada inválida.'), { status: 500 });
  }
  const key = obterChaveMestraSecrets();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(pacote.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(pacote.tag, 'base64'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(pacote.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

function mascararSegredo(valor) {
  const s = String(valor || '').trim();
  if (!s) return null;
  const suffix = s.slice(-4);
  if (s.startsWith('$aact_prod_')) return `$aact_prod_••••${suffix}`;
  if (s.startsWith('$aact_hmlg_')) return `$aact_hmlg_••••${suffix}`;
  return `••••${suffix}`;
}

function sanitizarErroAsaas(msg) {
  return String(msg || 'Falha na comunicação com o Asaas.')
    .replace(/\$aact_(prod|hmlg)_[A-Za-z0-9_=-]+/g, '[CREDENTIAL_REDACTED]')
    .slice(0, 300);
}

async function obterCredenciaisAsaasArmazenadas() {
  let row = null;
  try {
    row = (
      await pool.query(
        'SELECT * FROM public.basesys_gateway_credenciais WHERE gateway = $1 LIMIT 1',
        ['asaas'],
      )
    ).rows[0] || null;
  } catch (err) {
    if (err?.code !== '42P01') throw err;
    return { row: null, apiKeyDb: '', webhookTokenDb: '', erroMestra: null };
  }
  if (!row) return { row: null, apiKeyDb: '', webhookTokenDb: '', erroMestra: null };

  let apiKeyDb = '';
  let webhookTokenDb = '';
  try {
    if (row.api_key_enc) apiKeyDb = decifrarSegredo(row.api_key_enc).trim();
    if (row.webhook_token_enc) webhookTokenDb = decifrarSegredo(row.webhook_token_enc).trim();
  } catch (err) {
    return {
      row,
      apiKeyDb: '',
      webhookTokenDb: '',
      erroMestra: err?.message || 'Falha ao descriptografar credenciais Asaas armazenadas.',
    };
  }
  return { row, apiKeyDb, webhookTokenDb, erroMestra: null };
}

async function resolverConfigAsaas() {
  const stored = await obterCredenciaisAsaasArmazenadas();
  if (stored.erroMestra) {
    return { erro: stored.erroMestra };
  }

  const usandoBanco = Boolean(stored.apiKeyDb);
  const apiKey = usandoBanco ? stored.apiKeyDb : String(process.env.ASAAS_API_KEY || '').trim();
  const rawUrl = usandoBanco
    ? (stored.row?.ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3')
    : String(process.env.ASAAS_API_URL || '').trim().replace(/\/+$/, '');

  const keyEnv = apiKey.startsWith('$aact_prod_')
    ? 'producao'
    : apiKey.startsWith('$aact_hmlg_')
      ? 'sandbox'
      : null;

  const urlDefault = keyEnv === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
  const apiUrl = rawUrl || urlDefault;
  const isSandboxUrl = /sandbox\.asaas\.com/i.test(apiUrl);
  const isProdUrl = /^https:\/\/api\.asaas\.com(\/v3)?$/i.test(apiUrl);

  if (keyEnv === 'producao' && isSandboxUrl) {
    return { erro: 'Conflito de ambiente Asaas: URL aponta para Sandbox, mas a chave é de Produção.' };
  }
  if (keyEnv === 'sandbox' && isProdUrl) {
    return { erro: 'Conflito de ambiente Asaas: URL aponta para Produção, mas a chave é de Sandbox.' };
  }
  return {
    apiKey,
    apiUrl,
    ambiente: stored.row?.ambiente || keyEnv || (isProdUrl ? 'producao' : 'sandbox'),
    origem: usandoBanco ? 'banco_criptografado' : apiKey ? 'variavel_ambiente' : 'nao_configurada',
  };
}

function hashTokenProvisionamento(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

const UFS_BR_VALIDAS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

function validarCpfBr(cpfRaw) {
  const cpf = String(cpfRaw || '').replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf.charAt(i), 10) * (10 - i);
  let resto = 11 - (soma % 11);
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf.charAt(9), 10)) return false;
  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf.charAt(i), 10) * (11 - i);
  resto = 11 - (soma % 11);
  if (resto === 10 || resto === 11) resto = 0;
  return resto === parseInt(cpf.charAt(10), 10);
}

function validarCnpjBr(cnpjRaw) {
  const cnpj = String(cnpjRaw || '').replace(/\D/g, '');
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  let tamanho = cnpj.length - 2;
  let numeros = cnpj.substring(0, tamanho);
  const digitos = cnpj.substring(tamanho);
  let soma = 0;
  let multiplicador = 2;
  for (let i = tamanho - 1; i >= 0; i--) {
    soma += parseInt(numeros.charAt(i), 10) * multiplicador;
    multiplicador++;
    if (multiplicador === 10) multiplicador = 2;
  }
  let resto = soma % 11;
  const dv1 = resto < 2 ? 0 : 11 - resto;
  if (dv1 !== parseInt(digitos.charAt(0), 10)) return false;
  tamanho += 1;
  numeros = cnpj.substring(0, tamanho);
  soma = 0;
  multiplicador = 2;
  for (let i = tamanho - 1; i >= 0; i--) {
    soma += parseInt(numeros.charAt(i), 10) * multiplicador;
    multiplicador++;
    if (multiplicador === 10) multiplicador = 2;
  }
  resto = soma % 11;
  const dv2 = resto < 2 ? 0 : 11 - resto;
  return dv2 === parseInt(digitos.charAt(1), 10);
}

function validarTelefoneBr(telefoneRaw) {
  const dig = String(telefoneRaw || '').replace(/\D/g, '');
  return /^[1-9]{2}9?\d{8}$/.test(dig);
}

function validarCepBr(cepRaw) {
  return String(cepRaw || '').replace(/\D/g, '').length === 8;
}

function normalizarUfBr(ufRaw) {
  const uf = String(ufRaw || '').trim().toUpperCase();
  return UFS_BR_VALIDAS.has(uf) ? uf : null;
}

function compararTokenCheckout(tokenRecebido, hashArmazenado) {
  if (!tokenRecebido || !hashArmazenado) return false;
  const a = Buffer.from(hashTokenProvisionamento(tokenRecebido), 'hex');
  let b;
  try {
    b = Buffer.from(String(hashArmazenado), 'hex');
  } catch {
    return false;
  }
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function obterDataIsoMaisDias(dias = 1) {
  const d = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function obterIpCliente(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.socket?.remoteAddress || '127.0.0.1');
}

function verificarChaveIntegracaoTramite(req) {
  const esperado = String(TRAMITE_BASESYS_KEY || '').trim();
  if (!esperado) {
    throw Object.assign(new Error('Chave de integração Trâmite não configurada na BaseSys.'), { status: 503 });
  }
  const recebido = String(req.headers['x-basesys-key'] || '').trim();
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  if (!recebido || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw Object.assign(new Error('Chave de integração BaseSys inválida ou ausente.'), { status: 401 });
  }
}

async function verificarAssinaturaTramiteBloqueada(client, externoId) {
  if (!externoId) return false;
  const ass = (
    await client.query(
      `SELECT status FROM public.basesys_assinaturas
        WHERE sistema = 'tramite' AND cliente_externo_id = $1
        ORDER BY atualizado_em DESC LIMIT 1`,
      [String(externoId)],
    )
  ).rows[0];
  return Boolean(ass && ['suspensa', 'cancelada'].includes(ass.status));
}

async function reconciliarAutorizacaoTramite(aut, admin = null) {
  if (!aut?.escritorio_criado_id) return { acao: 'indeterminado', status: 400 };
  const actor = admin && admin.id && admin.email && admin.nivel
    ? admin
    : criarAtorTecnicoBaseSys('basesys-webhook-worker');
  const r = await chamarTramiteBaseSys({
    pool,
    baseUrl: TRAMITE_API_URL,
    apiKey: TRAMITE_BASESYS_KEY,
    actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
    admin: actor,
    method: 'GET',
    path: `/api/basesys/escritorios/${encodeURIComponent(aut.escritorio_criado_id)}`,
    targetEscritorioId: String(aut.escritorio_criado_id),
    operacao: `autorizacao.reconciliar.${aut.id}`,
    fetchImpl: _fetchImpl,
  });

  if (r.ok && r.data?.escritorio?.id) {
    const esc = r.data.escritorio;
    await executarTransacao(async (client) => {
      const upd = (
        await client.query(
          `UPDATE public.basesys_tramite_autorizacoes
              SET status = 'consumida',
                  consumida_em = COALESCE(consumida_em, NOW())
            WHERE id = $1 AND status = 'reservada'
            RETURNING *`,
          [aut.id],
        )
      ).rows[0];
      if (!upd) return;
      await client.query(
        `UPDATE public.basesys_cliente_vinculos
            SET externo_id = $2,
                externo_nome = COALESCE(NULLIF($3, ''), externo_nome),
                atualizado_em = NOW()
          WHERE id = $1`,
        [aut.vinculo_id, String(esc.id), String(esc.nome || '')],
      );
      await client.query(
        `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
         VALUES ($1, $2, 'tramite.autorizacao_reconciliada_consumida', 'tramite', 'basesys_tramite_autorizacoes', $3, $4::jsonb)`,
        [
          admin?.id || aut.emitido_por || null,
          admin?.email || aut.emitido_por_email || 'integracao@tramite.local',
          aut.id,
          JSON.stringify({ cliente_id: aut.cliente_id, vinculo_id: aut.vinculo_id, escritorio_id: String(esc.id) }),
        ],
      );
    });
    return { acao: 'reconciliada_consumida', escritorio: esc };
  }

  if (r.status === 404) {
    await executarTransacao(async (client) => {
      const lib = (
        await client.query(
          `UPDATE public.basesys_tramite_autorizacoes
              SET status = 'pendente',
                  reservada_em = NULL,
                  escritorio_criado_id = NULL
            WHERE id = $1 AND status = 'reservada' AND escritorio_criado_id = $2
            RETURNING *`,
          [aut.id, String(aut.escritorio_criado_id)],
        )
      ).rows[0];
      if (!lib) return;
      await client.query(
        `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
         VALUES ($1, $2, 'tramite.autorizacao_reconciliada_liberada', 'tramite', 'basesys_tramite_autorizacoes', $3, $4::jsonb)`,
        [
          admin?.id || aut.emitido_por || null,
          admin?.email || aut.emitido_por_email || 'integracao@tramite.local',
          aut.id,
          JSON.stringify({ cliente_id: aut.cliente_id, vinculo_id: aut.vinculo_id, escritorio_inexistente: aut.escritorio_criado_id }),
        ],
      );
    });
    return { acao: 'liberada_pendente' };
  }

  return { acao: 'indeterminado', status: r.status || 502 };
}

const server = http.createServer(async (req, res) => {
  if (aplicarCors(req, res)) return;
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const caminho = url.pathname;

  try {
    if (caminho === '/api/basesys-admin/saude' && req.method === 'GET') {
      const dbOk = await pool.query('SELECT 1').then(() => true, () => false);
      return enviar(res, dbOk ? 200 : 503, { ok: dbOk, servico: 'basesys-backend' });
    }

    // Webhook Asaas Central (fail-closed com asaas-access-token + idempotência + conferência de valor)
    if (caminho === '/api/basesys-admin/webhooks/asaas' && req.method === 'POST') {
      const storedWh = await obterCredenciaisAsaasArmazenadas();
      if (storedWh.erroMestra) {
        return enviar(res, 503, { erro: 'Credenciais de webhook indisponíveis para validação.' });
      }
      const expectedToken = storedWh.webhookTokenDb || String(process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
      const receivedToken = String(req.headers['asaas-access-token'] || '').trim();
      if (!expectedToken || !receivedToken) {
        return enviar(res, 401, { erro: 'Token de webhook Asaas ausente ou não configurado.' });
      }
      const a = Buffer.from(receivedToken);
      const b = Buffer.from(expectedToken);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return enviar(res, 401, { erro: 'Token de webhook Asaas inválido.' });
      }

      const corpo = await lerJson(req);
      const event = String(corpo.event || '').toUpperCase();
      const payment = corpo.payment || {};
      const paymentId = String(payment.id || '').trim();
      if (!paymentId) return enviar(res, 400, { erro: 'payment.id ausente no webhook.' });

      const EVENTOS_SUPORTADOS = new Set([
        'PAYMENT_CONFIRMED',
        'PAYMENT_RECEIVED',
        'PAYMENT_OVERDUE',
        'PAYMENT_DELETED',
        'PAYMENT_REFUNDED',
      ]);
      if (!EVENTOS_SUPORTADOS.has(event)) {
        return enviar(res, 200, { ok: true, ignorado: true, event });
      }

      const eventId = String(corpo.id || '').trim();
      const chaveDedup = eventId ? `${eventId}:${event}:${paymentId}` : null;
      if (chaveDedup && webhookEventoJaProcessado(chaveDedup)) {
        return enviar(res, 200, { ok: true, idempotente: true, deduplicado_evento: true, event });
      }

      const extRef = String(payment.externalReference || '').trim();
      const txResult = await executarTransacao(async (client) => {
        const fatura = (
          await client.query(
            `SELECT * FROM public.basesys_faturas
              WHERE asaas_payment_id = $1 OR ($2 <> '' AND id::text = $2)
              ORDER BY (asaas_payment_id = $1) DESC
              LIMIT 1
              FOR UPDATE`,
            [paymentId, extRef],
          )
        ).rows[0];

        if (!fatura) {
          return { httpStatus: 404, body: { erro: 'Fatura não localizada para este pagamento.' } };
        }
        if (fatura.asaas_payment_id && fatura.asaas_payment_id !== paymentId) {
          return { httpStatus: 409, body: { erro: 'Pagamento divergente do identificador já vinculado à fatura.' } };
        }

        // Bloquear assinatura em ordem consistente (fatura -> assinatura)
        let assinatura = null;
        if (fatura.assinatura_id) {
          assinatura = (
            await client.query(
              'SELECT * FROM public.basesys_assinaturas WHERE id = $1 FOR UPDATE',
              [fatura.assinatura_id],
            )
          ).rows[0] || null;
        }

        if (event === 'PAYMENT_OVERDUE') {
          if (fatura.status === 'pago') {
            return { httpStatus: 200, body: { ok: true, ignorado: true, motivo: 'fatura_ja_paga', fatura_id: fatura.id } };
          }
          if (fatura.status === 'cancelada') {
            return { httpStatus: 200, body: { ok: true, ignorado: true, motivo: 'fatura_cancelada', fatura_id: fatura.id } };
          }
          if (fatura.status === 'vencida') {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }
          const upd = (
            await client.query(
              `UPDATE public.basesys_faturas
                  SET status = 'vencida',
                      asaas_payment_id = COALESCE(asaas_payment_id, $2)
                WHERE id = $1
                  AND status = 'pendente'
                  AND (asaas_payment_id IS NULL OR asaas_payment_id = $2)
                RETURNING *`,
              [fatura.id, paymentId],
            )
          ).rows[0];
          if (!upd) {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }

          let assinaturaMantidaAtiva = false;
          if (assinatura && assinatura.status === 'ativa') {
            const maisRecentePaga = (
              await client.query(
                `SELECT 1 FROM public.basesys_faturas
                  WHERE assinatura_id = $1
                    AND id <> $2
                    AND status = 'pago'
                    AND (COALESCE(vencimento::timestamptz, criado_em) >= COALESCE($3::timestamptz, $4) OR criado_em > $4)
                  LIMIT 1`,
                [assinatura.id, upd.id, upd.vencimento || null, upd.criado_em],
              )
            ).rows[0];
            if (maisRecentePaga) {
              assinaturaMantidaAtiva = true;
            } else {
              await client.query(
                `UPDATE public.basesys_assinaturas
                    SET status = 'pendente',
                        atualizado_em = NOW()
                  WHERE id = $1 AND status = 'ativa'`,
                [assinatura.id],
              );
            }
          }

          await client.query(
            `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
             VALUES ('webhook@asaas.local', 'fatura.vencida_webhook', $1, 'basesys_faturas', $2, $3::jsonb)`,
            [
              upd.sistema,
              upd.id,
              JSON.stringify({
                event,
                event_id: eventId || null,
                paymentId,
                assinatura_id: upd.assinatura_id,
                assinatura_mantida_ativa: assinaturaMantidaAtiva,
                cliente_nome: upd.cliente_nome,
              }),
            ],
          );
          return {
            httpStatus: 200,
            body: { ok: true, event, fatura: upd, assinatura_mantida_ativa: assinaturaMantidaAtiva },
          };
        }

        if (event === 'PAYMENT_DELETED') {
          if (fatura.status === 'pago') {
            return { httpStatus: 409, body: { erro: 'Não é possível cancelar fatura já paga.' } };
          }
          if (fatura.status === 'cancelada') {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }
          const upd = (
            await client.query(
              `UPDATE public.basesys_faturas
                  SET status = 'cancelada',
                      asaas_payment_id = COALESCE(asaas_payment_id, $2)
                WHERE id = $1
                  AND status IN ('pendente', 'vencida')
                  AND (asaas_payment_id IS NULL OR asaas_payment_id = $2)
                RETURNING *`,
              [fatura.id, paymentId],
            )
          ).rows[0];
          if (!upd) {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }
          if (upd.status === 'cancelada') {
            let chkDel = null;
            try {
              chkDel = (
                await client.query(
                  `UPDATE public.basesys_checkout_sessoes
                      SET status = 'cancelado',
                          atualizado_em = NOW()
                    WHERE fatura_id = $1 AND status <> 'cancelado'
                    RETURNING id, autorizacao_id`,
                  [upd.id],
                )
              ).rows[0] || null;
              if (chkDel?.autorizacao_id) {
                await client.query(
                  `UPDATE public.basesys_tramite_autorizacoes
                      SET status = 'revogada'
                    WHERE id = $1 AND status = 'pendente'`,
                  [chkDel.autorizacao_id],
                );
              }
            } catch (err) {
              if (err?.code !== '42P01') throw err;
            }
          }
          await client.query(
            `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
             VALUES ('webhook@asaas.local', 'fatura.cancelada_webhook', $1, 'basesys_faturas', $2, $3::jsonb)`,
            [upd.sistema, upd.id, JSON.stringify({ event, event_id: eventId || null, paymentId, assinatura_id: upd.assinatura_id, cliente_nome: upd.cliente_nome })],
          );
          return { httpStatus: 200, body: { ok: true, event, fatura: upd } };
        }

        if (event === 'PAYMENT_REFUNDED') {
          if (fatura.status === 'cancelada') {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }
          if (fatura.status !== 'pago') {
            return { httpStatus: 409, body: { erro: 'Não é possível estornar uma fatura que não foi paga.' } };
          }
          if (payment.value !== undefined && payment.value !== null) {
            const vEstorno = Number(payment.value);
            if (!Number.isFinite(vEstorno) || vEstorno <= 0) {
              return { httpStatus: 422, body: { erro: 'Valor de estorno inválido no webhook.' } };
            }
          }
          const upd = (
            await client.query(
              `UPDATE public.basesys_faturas
                  SET status = 'cancelada',
                      asaas_payment_id = COALESCE(asaas_payment_id, $2)
                WHERE id = $1
                  AND status = 'pago'
                  AND (asaas_payment_id IS NULL OR asaas_payment_id = $2)
                RETURNING *`,
              [fatura.id, paymentId],
            )
          ).rows[0];
          if (!upd) {
            return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
          }
          if (assinatura && ['ativa', 'pendente'].includes(assinatura.status)) {
            await client.query(
              `UPDATE public.basesys_assinaturas
                  SET status = 'suspensa',
                      atualizado_em = NOW()
                WHERE id = $1 AND status IN ('ativa', 'pendente')`,
              [assinatura.id],
            );
          }
          let ehCheckoutPendenteRefund = String(upd.cliente_externo_id || '').startsWith('pendente:');
          try {
            const chkRef = (
              await client.query(
                `UPDATE public.basesys_checkout_sessoes
                    SET status = 'cancelado',
                        atualizado_em = NOW()
                  WHERE fatura_id = $1
                  RETURNING id, autorizacao_id`,
                [upd.id],
              )
            ).rows[0] || null;
            if (chkRef) {
              ehCheckoutPendenteRefund = true;
              if (chkRef.autorizacao_id) {
                await client.query(
                  `UPDATE public.basesys_tramite_autorizacoes
                      SET status = 'revogada'
                    WHERE id = $1 AND status = 'pendente'`,
                  [chkRef.autorizacao_id],
                );
              }
            }
          } catch (err) {
            if (err?.code !== '42P01') throw err;
          }
          await client.query(
            `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
             VALUES ('webhook@asaas.local', 'fatura.estornada_webhook', $1, 'basesys_faturas', $2, $3::jsonb)`,
            [upd.sistema, upd.id, JSON.stringify({ event, event_id: eventId || null, paymentId, valor: payment.value ?? fatura.valor, assinatura_id: upd.assinatura_id, cliente_nome: upd.cliente_nome })],
          );
          return {
            httpStatus: 200,
            body: { ok: true, event, fatura: upd },
            fatura: upd,
            syncAcao: ehCheckoutPendenteRefund ? null : 'suspenso',
          };
        }

        // PAYMENT_CONFIRMED / PAYMENT_RECEIVED
        if (fatura.status === 'cancelada') {
          return { httpStatus: 409, body: { erro: 'Fatura cancelada não pode ser paga por evento atrasado.' } };
        }
        if (fatura.status === 'pago') {
          return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
        }

        const valorPago = Number(payment.value);
        if (!Number.isFinite(valorPago) || Math.abs(valorPago - Number(fatura.valor)) > 0.01) {
          return { httpStatus: 422, body: { erro: `Valor divergente: esperado ${fatura.valor}, recebido ${payment.value}.` } };
        }

        const upd = (
          await client.query(
            `UPDATE public.basesys_faturas
                SET status = 'pago',
                    asaas_payment_id = $2,
                    pago_em = COALESCE(pago_em, NOW())
              WHERE id = $1
                AND status IN ('pendente', 'vencida')
                AND (asaas_payment_id IS NULL OR asaas_payment_id = $2)
              RETURNING *`,
            [fatura.id, paymentId],
          )
        ).rows[0];
        if (!upd) {
          return { httpStatus: 200, body: { ok: true, idempotente: true, fatura_id: fatura.id } };
        }

        let assinaturaMantidaCancelada = false;
        let syncAcao = 'ativo';
        let autorizacaoEmitidaId = null;
        if (assinatura) {
          if (assinatura.status === 'cancelada') {
            assinaturaMantidaCancelada = true;
            syncAcao = null;
          } else if (assinatura.status !== 'ativa') {
            await client.query(
              `UPDATE public.basesys_assinaturas
                  SET status = 'ativa',
                      atualizado_em = NOW()
                WHERE id = $1 AND status IN ('pendente', 'suspensa')`,
              [assinatura.id],
            );
          }
        }

        // Checkout público Trâmite: ativa vínculo e emite autorização única somente após confirmação real do webhook
        if (upd.sistema === 'tramite') {
          let checkoutSessao = null;
          try {
            checkoutSessao = (
              await client.query(
                `SELECT * FROM public.basesys_checkout_sessoes
                  WHERE fatura_id = $1
                  LIMIT 1
                  FOR UPDATE`,
                [upd.id],
              )
            ).rows[0] || null;
          } catch (err) {
            if (err?.code !== '42P01') throw err;
          }

          if (checkoutSessao) {
            syncAcao = null;
            if (!assinaturaMantidaCancelada && !checkoutSessao.autorizacao_id) {
              await client.query(
                `UPDATE public.basesys_cliente_vinculos
                    SET status = 'ativo',
                        atualizado_em = NOW()
                  WHERE id = $1`,
                [checkoutSessao.vinculo_id],
              );

              const dadosCad = checkoutSessao.dados_cadastro || {};
              const emailAutorizado = String(dadosCad.responsavel_email || upd.cliente_email || '')
                .trim()
                .toLowerCase() || null;
              const rawToken = `tramite_prov_${crypto.randomBytes(24).toString('hex')}`;
              const tokenHash = hashTokenProvisionamento(rawToken);
              const expiraEmAut = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

              const aut = (
                await client.query(
                  `INSERT INTO public.basesys_tramite_autorizacoes
                     (cliente_id, vinculo_id, token_hash, email_autorizado, emitido_por, emitido_por_email, expira_em, metadados)
                   VALUES ($1, $2, $3, $4, NULL, 'webhook@asaas.local', $5, $6::jsonb)
                   RETURNING id`,
                  [
                    checkoutSessao.cliente_id,
                    checkoutSessao.vinculo_id,
                    tokenHash,
                    emailAutorizado,
                    expiraEmAut,
                    JSON.stringify({
                      origem: 'checkout_publico_asaas',
                      checkout_id: checkoutSessao.id,
                      fatura_id: upd.id,
                      payment_id: paymentId,
                    }),
                  ],
                )
              ).rows[0];

              let tokenEnc = null;
              try {
                tokenEnc = cifrarSegredo(rawToken);
              } catch {
                tokenEnc = null;
              }

              await client.query(
                `UPDATE public.basesys_checkout_sessoes
                    SET status = 'pago',
                        autorizacao_id = $2,
                        autorizacao_token_enc = $3::jsonb,
                        pago_em = COALESCE(pago_em, NOW()),
                        atualizado_em = NOW()
                  WHERE id = $1`,
                [checkoutSessao.id, aut.id, tokenEnc ? JSON.stringify(tokenEnc) : null],
              );

              autorizacaoEmitidaId = aut.id;
              await client.query(
                `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
                 VALUES ('webhook@asaas.local', 'tramite.autorizacao_emitida_por_pagamento', 'tramite', 'basesys_tramite_autorizacoes', $1, $2::jsonb)`,
                [
                  aut.id,
                  JSON.stringify({
                    checkout_id: checkoutSessao.id,
                    cliente_id: checkoutSessao.cliente_id,
                    vinculo_id: checkoutSessao.vinculo_id,
                    fatura_id: upd.id,
                    expira_em: expiraEmAut,
                    token_cifrado: Boolean(tokenEnc),
                  }),
                ],
              );
            } else if (checkoutSessao.status !== 'pago') {
              await client.query(
                `UPDATE public.basesys_checkout_sessoes
                    SET status = 'pago',
                        pago_em = COALESCE(pago_em, NOW()),
                        atualizado_em = NOW()
                  WHERE id = $1`,
                [checkoutSessao.id],
              );
            }
          } else if (String(upd.cliente_externo_id || '').startsWith('pendente:')) {
            syncAcao = null;
          }
        }

        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ('webhook@asaas.local', 'fatura.conciliada_webhook', $1, 'basesys_faturas', $2, $3::jsonb)`,
          [
            upd.sistema,
            upd.id,
            JSON.stringify({
              event,
              event_id: eventId || null,
              paymentId,
              valorPago,
              assinatura_id: upd.assinatura_id,
              assinatura_mantida_cancelada: assinaturaMantidaCancelada,
              autorizacao_emitida_id: autorizacaoEmitidaId,
              cliente_nome: upd.cliente_nome,
            }),
          ],
        );

        return {
          httpStatus: 200,
          body: {
            ok: true,
            event,
            fatura: upd,
            assinatura_mantida_cancelada: assinaturaMantidaCancelada,
            ...(autorizacaoEmitidaId ? { autorizacao_emitida_id: autorizacaoEmitidaId } : {}),
          },
          fatura: upd,
          syncAcao,
        };
      });

      if (chaveDedup && txResult.httpStatus === 200) {
        registrarWebhookEventoProcessado(chaveDedup);
      }

      if (txResult.syncAcao && txResult.fatura) {
        const webhookActor = criarAtorTecnicoBaseSys('basesys-webhook-worker');
        const sincronizacao = await sincronizarStatusPorFatura(
          txResult.fatura,
          txResult.syncAcao,
          webhookActor,
          `basesys_webhook_asaas:${event.toLowerCase()}`,
        );
        return enviar(res, txResult.httpStatus, { ...txResult.body, sincronizacao });
      }
      return enviar(res, txResult.httpStatus, txResult.body);
    }

    // Bootstrap do primeiro superadmin (só funciona quando não há nenhum admin cadastrado)
    if (caminho === '/api/basesys-admin/auth/estado' && req.method === 'GET') {
      const c = (await pool.query('SELECT count(*)::int AS n FROM public.basesys_admins')).rows[0].n;
      return enviar(res, 200, { precisa_bootstrap: c === 0 });
    }

    if (caminho === '/api/basesys-admin/auth/bootstrap' && req.method === 'POST') {
      const c = (await pool.query('SELECT count(*)::int AS n FROM public.basesys_admins')).rows[0].n;
      if (c > 0) return enviar(res, 403, { erro: 'Já existe um administrador cadastrado.' });
      const corpo = await lerJson(req);
      const nome = String(corpo.nome || '').trim();
      const email = String(corpo.email || '').trim().toLowerCase();
      const senha = String(corpo.senha || '');
      if (nome.length < 2 || !email.includes('@') || senha.length < 8) {
        return enviar(res, 400, { erro: 'Informe nome, e-mail válido e senha com 8+ caracteres.' });
      }
      const authRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SECRET_KEY,
          Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
        },
        body: JSON.stringify({ email, password: senha, email_confirm: true, user_metadata: { nome } }),
        signal: AbortSignal.timeout(10000),
      });
      const authData = await authRes.json();
      if (!authRes.ok) return enviar(res, authRes.status, { erro: authData?.msg || authData?.message || 'Erro no Supabase Auth.' });

      const adm = (
        await pool.query(
          `INSERT INTO public.basesys_admins (auth_user_id, nome, email, nivel) VALUES ($1, $2, $3, 'superadmin') RETURNING *`,
          [authData.id, nome, email],
        )
      ).rows[0];
      await registrarAuditoria(adm, 'admin.bootstrap', 'basesys_admins', adm.id, null, { email });
      return enviar(res, 201, { admin: adm });
    }

    if (caminho === '/api/basesys-admin/auth/login' && req.method === 'POST') {
      const corpo = await lerJson(req);
      const email = String(corpo.email || '').trim().toLowerCase();
      const senha = String(corpo.senha || '');
      const authRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SECRET_KEY,
        },
        body: JSON.stringify({ email, password: senha }),
        signal: AbortSignal.timeout(10000),
      });
      const authData = await authRes.json();
      if (!authRes.ok) return enviar(res, 401, { erro: authData?.error_description || authData?.msg || 'Credenciais inválidas.' });

      const adm = (
        await pool.query(
          'SELECT id, auth_user_id, nome, email, nivel, ativo FROM public.basesys_admins WHERE auth_user_id = $1 AND ativo = true',
          [authData.user.id],
        )
      ).rows[0];
      if (!adm) return enviar(res, 403, { erro: 'Usuário não cadastrado como administrador da BaseSys.' });
      await registrarAuditoria(adm, 'admin.login', 'basesys_admins', adm.id);
      return enviar(res, 200, {
        access_token: authData.access_token,
        admin: adm,
        capabilities: capabilitiesDe(adm.nivel),
      });
    }

    if (caminho === '/api/basesys-admin/auth/esqueci-senha' && req.method === 'POST') {
      const corpo = await lerJson(req);
      const email = String(corpo.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return enviar(res, 400, { erro: 'Informe um e-mail válido.' });
      }
      const adm = (
        await pool.query(
          'SELECT id, email FROM public.basesys_admins WHERE lower(email) = $1 AND ativo = true LIMIT 1',
          [email],
        )
      ).rows[0];
      if (adm) {
        const redirectTo = String(corpo.redirect_to || 'https://basesys.com.br/#/admin').trim();
        await fetch(`${SUPABASE_URL}/auth/v1/recover`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_SECRET_KEY,
            Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
          },
          body: JSON.stringify({ email: adm.email, redirect_to: redirectTo }),
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
        await registrarAuditoria(adm, 'admin.esqueci_senha', 'basesys_admins', adm.id, null, { email: adm.email });
      }
      // Resposta sempre neutra para evitar enumeração de contas
      return enviar(res, 200, { ok: true });
    }

    if (caminho === '/api/basesys-admin/auth/redefinir-senha' && req.method === 'POST') {
      const corpo = await lerJson(req);
      const accessToken = String(corpo.access_token || '').trim();
      const novaSenha = String(corpo.nova_senha || '');
      if (!accessToken) {
        return enviar(res, 401, { erro: 'Token de recuperação ausente ou expirado.' });
      }
      if (novaSenha.length < 8) {
        return enviar(res, 400, { erro: 'A nova senha deve ter pelo menos 8 caracteres.' });
      }
      const updRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SECRET_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ password: novaSenha }),
        signal: AbortSignal.timeout(10000),
      });
      const updData = await updRes.json().catch(() => ({}));
      if (!updRes.ok) {
        return enviar(res, 401, { erro: updData?.msg || updData?.message || 'Link de recuperação inválido ou expirado.' });
      }
      const adm = (
        await pool.query(
          'SELECT id, email FROM public.basesys_admins WHERE auth_user_id = $1 AND ativo = true LIMIT 1',
          [updData.id],
        )
      ).rows[0];
      if (adm) {
        await registrarAuditoria(adm, 'admin.redefinir_senha', 'basesys_admins', adm.id);
      }
      return enviar(res, 200, { ok: true });
    }

    // Integração serviço-a-serviço Trâmite -> BaseSys: validar e consumir autorização de provisionamento
    if (caminho === '/api/basesys-admin/integracao/tramite/validar-autorizacao' && req.method === 'POST') {
      verificarChaveIntegracaoTramite(req);
      const corpo = await lerJson(req);
      const token = String(corpo.token || '').trim();
      if (!token) return enviar(res, 400, { valida: false, erro: 'Token de autorização obrigatório.' });
      const tokenHash = hashTokenProvisionamento(token);

      const reg = (
        await pool.query(
          `SELECT a.*, c.nome AS cliente_nome, v.status AS vinculo_status, v.externo_id AS vinculo_externo_id
             FROM public.basesys_tramite_autorizacoes a
             JOIN public.basesys_clientes c ON c.id = a.cliente_id
             JOIN public.basesys_cliente_vinculos v ON v.id = a.vinculo_id
            WHERE a.token_hash = $1
            LIMIT 1`,
          [tokenHash],
        )
      ).rows[0];

      if (!reg) return enviar(res, 403, { valida: false, erro: 'Autorização de provisionamento inválida.' });
      if (reg.status !== 'pendente') return enviar(res, 403, { valida: false, erro: 'Autorização já utilizada ou revogada.' });
      if (new Date(reg.expira_em).getTime() <= Date.now()) {
        return enviar(res, 403, { valida: false, erro: 'Autorização de provisionamento expirada.' });
      }
      if (reg.vinculo_status !== 'ativo') {
        return enviar(res, 403, { valida: false, erro: 'Vínculo com o Trâmite não está ativo na BaseSys.' });
      }
      if (await verificarAssinaturaTramiteBloqueada(pool, reg.vinculo_externo_id)) {
        return enviar(res, 403, { valida: false, erro: 'Contratação do Trâmite suspensa ou cancelada.' });
      }

      return enviar(res, 200, {
        valida: true,
        autorizacao_id: reg.id,
        cliente_id: reg.cliente_id,
        cliente_nome: reg.cliente_nome,
        vinculo_id: reg.vinculo_id,
        externo_id: reg.vinculo_externo_id,
        expira_em: reg.expira_em,
      });
    }

    if (caminho === '/api/basesys-admin/integracao/tramite/reservar-autorizacao' && req.method === 'POST') {
      verificarChaveIntegracaoTramite(req);
      const corpo = await lerJson(req);
      const token = String(corpo.token || '').trim();
      const escritorioId = String(corpo.escritorio_id || '').trim();
      const responsavelEmail = String(corpo.responsavel_email || '').trim().toLowerCase();
      if (!token || !escritorioId) {
        return enviar(res, 400, { erro: 'Token e escritorio_id são obrigatórios para reserva.' });
      }
      const tokenHash = hashTokenProvisionamento(token);

      const resTx = await executarTransacao(async (client) => {
        const aut = (
          await client.query(
            `UPDATE public.basesys_tramite_autorizacoes
                SET status = 'reservada',
                    reservada_em = NOW(),
                    escritorio_criado_id = $2
              WHERE token_hash = $1
                AND status = 'pendente'
                AND expira_em > NOW()
              RETURNING *`,
            [tokenHash, escritorioId],
          )
        ).rows[0];
        if (!aut) {
          return { ok: false, status: 409, erro: 'Autorização inválida, expirada, revogada ou já reservada/consumida.' };
        }
        if (aut.email_autorizado && responsavelEmail && aut.email_autorizado.toLowerCase() !== responsavelEmail) {
          throw Object.assign(new Error('Esta autorização é exclusiva para o e-mail autorizado na BaseSys.'), { status: 403 });
        }

        const vinc = (
          await client.query(
            `SELECT * FROM public.basesys_cliente_vinculos WHERE id = $1 AND sistema = 'tramite' LIMIT 1`,
            [aut.vinculo_id],
          )
        ).rows[0];
        if (!vinc || vinc.status !== 'ativo') {
          throw Object.assign(new Error('Vínculo com o Trâmite não está ativo na BaseSys.'), { status: 403 });
        }
        if (await verificarAssinaturaTramiteBloqueada(client, vinc.externo_id)) {
          throw Object.assign(new Error('Contratação do Trâmite suspensa ou cancelada.'), { status: 403 });
        }
        const assMeta = (
          await client.query(
            `SELECT a.ciclo_cobranca, a.modulos_slugs, a.limites, a.proximo_vencimento,
                    p.codigo AS plano_codigo, p.nome AS plano_nome, p.max_usuarios AS plano_max_usuarios,
                    p.modulos_slugs AS plano_modulos_slugs
               FROM public.basesys_assinaturas a
               LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
              WHERE a.sistema = 'tramite'
                AND (a.cliente_externo_id = $1 OR a.cliente_id = $2)
                AND a.status IN ('ativa', 'pendente')
              ORDER BY a.atualizado_em DESC LIMIT 1`,
            [String(vinc.externo_id || ''), aut.cliente_id],
          )
        ).rows[0] || null;
        return { ok: true, aut, assMeta };
      });
      if (!resTx.ok) return enviar(res, resTx.status, { erro: resTx.erro });
      const am = resTx.assMeta;
      const modulosAtivos =
        Array.isArray(am?.modulos_slugs) && am.modulos_slugs.length > 0
          ? am.modulos_slugs
          : Array.isArray(am?.plano_modulos_slugs) && am.plano_modulos_slugs.length > 0
            ? am.plano_modulos_slugs
            : null;
      const maxUsuarios = am?.limites?.max_usuarios ?? am?.plano_max_usuarios ?? null;
      return enviar(res, 200, {
        ok: true,
        autorizacao_id: resTx.aut.id,
        cliente_id: resTx.aut.cliente_id,
        vinculo_id: resTx.aut.vinculo_id,
        ...(am
          ? {
              plano_codigo: am.plano_codigo || null,
              plano_nome: am.plano_nome || null,
              ciclo_cobranca: am.ciclo_cobranca || 'mensal',
              max_usuarios: maxUsuarios,
              modulos_ativos: modulosAtivos,
            }
          : {}),
      });
    }

    if (caminho === '/api/basesys-admin/integracao/tramite/liberar-reserva' && req.method === 'POST') {
      verificarChaveIntegracaoTramite(req);
      const corpo = await lerJson(req);
      const token = String(corpo.token || '').trim();
      const escritorioId = String(corpo.escritorio_id || '').trim();
      const motivo = String(corpo.motivo || '').trim();
      if (!token || !escritorioId) return enviar(res, 400, { erro: 'Token e escritorio_id obrigatórios.' });
      if (motivo !== 'rollback_confirmado') {
        return enviar(res, 409, { erro: 'Liberação automática bloqueada sem confirmação explícita de rollback.' });
      }
      const tokenHash = hashTokenProvisionamento(token);

      const atual = (
        await pool.query(
          `SELECT * FROM public.basesys_tramite_autorizacoes
            WHERE token_hash = $1 AND status = 'reservada' AND escritorio_criado_id = $2
            LIMIT 1`,
          [tokenHash, escritorioId],
        )
      ).rows[0];
      if (!atual) return enviar(res, 200, { ok: true, liberada: false });

      // Nunca confia cegamente no cliente: consulta o Trâmite para comprovar se o escritório existe ou foi revertido
      const rec = await reconciliarAutorizacaoTramite(atual);
      if (rec.acao === 'indeterminado') {
        return enviar(res, 503, { erro: 'Não foi possível confirmar o estado do escritório no Trâmite; reserva mantida.' });
      }
      return enviar(res, 200, {
        ok: true,
        liberada: rec.acao === 'liberada_pendente',
        reconciliada: rec.acao === 'reconciliada_consumida',
      });
    }

    if (caminho === '/api/basesys-admin/integracao/tramite/confirmar-autorizacao' && req.method === 'POST') {
      verificarChaveIntegracaoTramite(req);
      const corpo = await lerJson(req);
      const token = String(corpo.token || '').trim();
      const escritorioId = String(corpo.escritorio_id || '').trim();
      const escritorioNome = String(corpo.escritorio_nome || '').trim();
      const responsavelEmail = String(corpo.responsavel_email || '').trim().toLowerCase();
      if (!token || !escritorioId) {
        return enviar(res, 400, { erro: 'Token e escritorio_id são obrigatórios.' });
      }
      const tokenHash = hashTokenProvisionamento(token);

      const resTx = await executarTransacao(async (client) => {
        const atual = (
          await client.query(`SELECT * FROM public.basesys_tramite_autorizacoes WHERE token_hash = $1 LIMIT 1`, [tokenHash])
        ).rows[0];
        if (!atual) return { ok: false, status: 404, erro: 'Autorização não encontrada.' };
        if (atual.status === 'consumida' && String(atual.escritorio_criado_id || '') === escritorioId) {
          return { ok: true, idempotente: true, aut: atual };
        }
        if (atual.status !== 'reservada' || String(atual.escritorio_criado_id || '') !== escritorioId) {
          return { ok: false, status: 409, erro: 'Reserva inválida para confirmação.' };
        }

        const aut = (
          await client.query(
            `UPDATE public.basesys_tramite_autorizacoes
                SET status = 'consumida',
                    consumida_em = NOW()
              WHERE id = $1 AND status = 'reservada'
              RETURNING *`,
            [atual.id],
          )
        ).rows[0];

        await client.query(
          `UPDATE public.basesys_cliente_vinculos
              SET externo_id = $2,
                  externo_nome = COALESCE(NULLIF($3, ''), externo_nome),
                  atualizado_em = NOW()
            WHERE id = $1`,
          [aut.vinculo_id, escritorioId, escritorioNome],
        );

        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ($1, $2, 'tramite.autorizacao_consumida', 'tramite', 'basesys_tramite_autorizacoes', $3, $4::jsonb)`,
          [
            aut.emitido_por || null,
            aut.emitido_por_email || 'integracao@tramite.local',
            aut.id,
            JSON.stringify({
              cliente_id: aut.cliente_id,
              vinculo_id: aut.vinculo_id,
              escritorio_id: escritorioId,
              escritorio_nome: escritorioNome,
              responsavel_email: responsavelEmail,
            }),
          ],
        );
        return { ok: true, idempotente: false, aut };
      });
      if (!resTx.ok) return enviar(res, resTx.status, { erro: resTx.erro });
      return enviar(res, 200, {
        ok: true,
        idempotente: resTx.idempotente,
        autorizacao_id: resTx.aut.id,
        cliente_id: resTx.aut.cliente_id,
        vinculo_id: resTx.aut.vinculo_id,
      });
    }

    if (caminho === '/api/basesys-admin/integracao/tramite/consumir-autorizacao' && req.method === 'POST') {
      verificarChaveIntegracaoTramite(req);
      const corpo = await lerJson(req);
      const token = String(corpo.token || '').trim();
      const escritorioId = String(corpo.escritorio_id || '').trim();
      const escritorioNome = String(corpo.escritorio_nome || '').trim();
      const responsavelEmail = String(corpo.responsavel_email || '').trim().toLowerCase();
      if (!token || !escritorioId) {
        return enviar(res, 400, { erro: 'Token e escritorio_id são obrigatórios para consumo da autorização.' });
      }
      const tokenHash = hashTokenProvisionamento(token);

      const resTx = await executarTransacao(async (client) => {
        const aut = (
          await client.query(
            `UPDATE public.basesys_tramite_autorizacoes
                SET status = 'consumida',
                    consumida_em = NOW(),
                    escritorio_criado_id = $2
              WHERE token_hash = $1
                AND status = 'pendente'
                AND expira_em > NOW()
              RETURNING *`,
            [tokenHash, escritorioId],
          )
        ).rows[0];
        if (!aut) {
          return { ok: false, status: 409, erro: 'Autorização inválida, expirada ou já consumida.' };
        }

        const vinc = (
          await client.query(
            `SELECT * FROM public.basesys_cliente_vinculos WHERE id = $1 AND sistema = 'tramite' LIMIT 1`,
            [aut.vinculo_id],
          )
        ).rows[0];
        if (!vinc || vinc.status !== 'ativo') {
          throw Object.assign(new Error('Vínculo com o Trâmite não está ativo na BaseSys.'), { status: 403 });
        }
        if (await verificarAssinaturaTramiteBloqueada(client, vinc.externo_id)) {
          throw Object.assign(new Error('Contratação do Trâmite suspensa ou cancelada.'), { status: 403 });
        }

        await client.query(
          `UPDATE public.basesys_cliente_vinculos
              SET externo_id = $2,
                  externo_nome = COALESCE(NULLIF($3, ''), externo_nome),
                  atualizado_em = NOW()
            WHERE id = $1`,
          [vinc.id, escritorioId, escritorioNome],
        );

        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ($1, $2, 'tramite.autorizacao_consumida', 'tramite', 'basesys_tramite_autorizacoes', $3, $4::jsonb)`,
          [
            aut.emitido_por || null,
            aut.emitido_por_email || 'integracao@tramite.local',
            aut.id,
            JSON.stringify({
              cliente_id: aut.cliente_id,
              vinculo_id: aut.vinculo_id,
              escritorio_id: escritorioId,
              escritorio_nome: escritorioNome,
              responsavel_email: responsavelEmail,
            }),
          ],
        );
        return { ok: true, aut };
      });

      if (!resTx.ok) return enviar(res, resTx.status, { erro: resTx.erro });
      return enviar(res, 200, { ok: true, autorizacao_id: resTx.aut.id, cliente_id: resTx.aut.cliente_id, vinculo_id: resTx.aut.vinculo_id });
    }

    // ── ROTAS PÚBLICAS DE CADASTRO E CHECKOUT DO TRÂMITE (BASEYS COMO AUTORIDADE COMERCIAL) ──
    if (caminho === '/api/basesys-public/planos' && req.method === 'GET') {
      const sistemaCodigo = String(url.searchParams.get('sistema') || 'tramite').trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(sistemaCodigo)) {
        return enviar(res, 400, { erro: 'Código de sistema inválido.' });
      }
      const sis = (
        await pool.query('SELECT codigo FROM public.basesys_sistemas WHERE codigo = $1 AND ativo = true LIMIT 1', [sistemaCodigo])
      ).rows[0];
      if (!sis) {
        return enviar(res, 404, { erro: 'Sistema não encontrado ou inativo.' });
      }
      const planos = (
        await pool.query(
          `SELECT id, codigo, nome, descricao, valor_mensal, valor_anual, destaque, max_usuarios, recursos, modulos_slugs, ordem
             FROM public.basesys_planos
            WHERE sistema = $1 AND ativo = true
            ORDER BY ordem ASC, valor_mensal ASC`,
          [sistemaCodigo],
        )
      ).rows;
      return enviar(res, 200, { sistema: sistemaCodigo, planos });
    }

    if (caminho === '/api/basesys-public/cadastros/tramite' && req.method === 'POST') {
      const corpo = await lerJson(req);
      const razaoSocial = String(corpo.razao_social || '').trim();
      const cnpjDigitos = String(corpo.cnpj || '').replace(/\D/g, '');
      const telefoneDigitos = String(corpo.telefone || '').replace(/\D/g, '');
      const cepDigitos = String(corpo.cep || '').replace(/\D/g, '');
      const rua = String(corpo.rua || '').trim();
      const numero = String(corpo.numero || '').trim();
      const complemento = String(corpo.complemento || '').trim() || null;
      const bairro = String(corpo.bairro || '').trim();
      const uf = normalizarUfBr(corpo.uf);
      const cidade = String(corpo.cidade || '').trim();
      const responsavelNome = String(corpo.responsavel_nome || '').trim();
      const responsavelCpfDigitos = String(corpo.responsavel_cpf || '').replace(/\D/g, '');
      const responsavelEmail = String(corpo.responsavel_email || '').trim().toLowerCase();
      const planoId = String(corpo.plano_id || '').trim();
      const cicloCobranca = String(corpo.ciclo_cobranca || 'mensal').trim().toLowerCase();

      const erros = [];
      if (razaoSocial.length < 3) erros.push('Razão Social deve ter pelo menos 3 caracteres.');
      if (!validarCnpjBr(cnpjDigitos)) erros.push('CNPJ inválido.');
      if (!validarTelefoneBr(telefoneDigitos)) erros.push('Telefone inválido.');
      if (!validarCepBr(cepDigitos)) erros.push('CEP inválido.');
      if (rua.length < 3) erros.push('Rua deve ter pelo menos 3 caracteres.');
      if (!numero) erros.push('Número é obrigatório.');
      if (bairro.length < 2) erros.push('Bairro deve ter pelo menos 2 caracteres.');
      if (!uf) erros.push('UF inválida.');
      if (cidade.length < 2) erros.push('Cidade é obrigatória.');
      if (responsavelNome.length < 3 || /\d/.test(responsavelNome)) erros.push('Nome completo do responsável inválido.');
      if (!validarCpfBr(responsavelCpfDigitos)) erros.push('CPF do responsável inválido.');
      if (!ehEmailValido(responsavelEmail)) erros.push('E-mail do responsável inválido.');
      if (!ehUuidValido(planoId)) erros.push('Plano selecionado inválido.');
      if (!['mensal', 'anual'].includes(cicloCobranca)) erros.push('Ciclo de cobrança inválido.');
      if (erros.length > 0) {
        return enviar(res, 422, { erro: erros.join(' '), erros });
      }

      const plano = (
        await pool.query(
          `SELECT * FROM public.basesys_planos
            WHERE id = $1 AND sistema = 'tramite' AND ativo = true
            LIMIT 1`,
          [planoId],
        )
      ).rows[0];
      if (!plano) {
        return enviar(res, 404, { erro: 'Plano do Trâmite não encontrado ou inativo.' });
      }

      const valorCalculado =
        cicloCobranca === 'anual'
          ? (plano.valor_anual !== null && plano.valor_anual !== undefined ? Number(plano.valor_anual) : NaN)
          : Number(plano.valor_mensal);
      if (!Number.isFinite(valorCalculado) || valorCalculado <= 0) {
        return enviar(res, 422, {
          erro:
            cicloCobranca === 'anual'
              ? 'Este plano não possui valor anual disponível para contratação online.'
              : 'Este plano não possui valor mensal disponível para contratação online.',
        });
      }

      const checkoutToken = `chk_${crypto.randomBytes(24).toString('hex')}`;
      const checkoutTokenHash = hashTokenProvisionamento(checkoutToken);
      const dadosCadastro = {
        razao_social: razaoSocial,
        cnpj: cnpjDigitos,
        telefone: telefoneDigitos,
        cep: cepDigitos,
        rua,
        numero,
        complemento,
        bairro,
        uf,
        cidade,
        responsavel_nome: responsavelNome,
        responsavel_cpf: responsavelCpfDigitos,
        responsavel_email: responsavelEmail,
        tipo_negocio: 'escritorio_advocacia',
      };

      const txRes = await executarTransacao(async (client) => {
        const cliPorDoc = (
          await client.query(
            'SELECT * FROM public.basesys_clientes WHERE documento = $1 LIMIT 1 FOR UPDATE',
            [cnpjDigitos],
          )
        ).rows[0] || null;
        const cliPorEmail = (
          await client.query(
            'SELECT * FROM public.basesys_clientes WHERE lower(email) = $1 LIMIT 1 FOR UPDATE',
            [responsavelEmail],
          )
        ).rows[0] || null;

        if (cliPorDoc && cliPorEmail && cliPorDoc.id !== cliPorEmail.id) {
          return {
            ok: false,
            status: 409,
            erro: 'CNPJ e e-mail já pertencem a cadastros distintos. Entre em contato com o suporte.',
          };
        }

        let cliente = cliPorDoc || cliPorEmail;
        if (cliente) {
          const assAtiva = (
            await client.query(
              `SELECT 1 FROM public.basesys_assinaturas
                WHERE sistema = 'tramite'
                  AND status = 'ativa'
                  AND (cliente_id = $1 OR cliente_documento = $2 OR lower(cliente_email) = $3)
                LIMIT 1`,
              [cliente.id, cnpjDigitos, responsavelEmail],
            )
          ).rows[0];
          const vincAtivo = (
            await client.query(
              `SELECT 1 FROM public.basesys_cliente_vinculos
                WHERE cliente_id = $1
                  AND sistema = 'tramite'
                  AND status = 'ativo'
                  AND externo_id NOT LIKE 'pendente:%'
                LIMIT 1`,
              [cliente.id],
            )
          ).rows[0];
          if (assAtiva || vincAtivo) {
            return {
              ok: false,
              status: 409,
              erro: 'Já existe uma assinatura ativa do Trâmite para este CNPJ ou e-mail.',
            };
          }

          cliente = (
            await client.query(
              `UPDATE public.basesys_clientes
                  SET nome = $2,
                      razao_social = $2,
                      telefone = COALESCE(NULLIF($3, ''), telefone),
                      atualizado_em = NOW()
                WHERE id = $1
                RETURNING *`,
              [cliente.id, razaoSocial, telefoneDigitos],
            )
          ).rows[0];
        } else {
          cliente = (
            await client.query(
              `INSERT INTO public.basesys_clientes (nome, razao_social, documento, email, telefone, ativo)
               VALUES ($1, $1, $2, $3, $4, true)
               RETURNING *`,
              [razaoSocial, cnpjDigitos, responsavelEmail, telefoneDigitos],
            )
          ).rows[0];
        }

        const externoPendente = `pendente:${cliente.id}`;
        let vinculo = (
          await client.query(
            `SELECT * FROM public.basesys_cliente_vinculos
              WHERE cliente_id = $1 AND sistema = 'tramite' AND externo_id = $2
              LIMIT 1`,
            [cliente.id, externoPendente],
          )
        ).rows[0] || null;
        if (!vinculo) {
          vinculo = (
            await client.query(
              `INSERT INTO public.basesys_cliente_vinculos (cliente_id, sistema, externo_id, externo_nome, status)
               VALUES ($1, 'tramite', $2, $3, 'suspenso')
               RETURNING *`,
              [cliente.id, externoPendente, razaoSocial],
            )
          ).rows[0];
        } else {
          vinculo = (
            await client.query(
              `UPDATE public.basesys_cliente_vinculos
                  SET externo_nome = $2,
                      status = 'suspenso',
                      atualizado_em = NOW()
                WHERE id = $1
                RETURNING *`,
              [vinculo.id, razaoSocial],
            )
          ).rows[0];
        }

        const assinatura = (
          await client.query(
            `INSERT INTO public.basesys_assinaturas
               (sistema, plano_id, cliente_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites, sync_estado)
             VALUES ('tramite', $1, $2, $3, $4, $5, $6, 'pendente', $7, $8, $9, $10, $11::jsonb, 'pendente')
             RETURNING *`,
            [
              plano.id,
              cliente.id,
              vinculo.externo_id,
              razaoSocial,
              cnpjDigitos,
              responsavelEmail,
              cicloCobranca,
              Number(plano.valor_mensal),
              valorCalculado,
              Array.isArray(plano.modulos_slugs) ? plano.modulos_slugs : [],
              JSON.stringify(plano.limites || {}),
            ],
          )
        ).rows[0];

        const vencFatura = obterDataIsoMaisDias(3);
        const descricaoFatura = `Assinatura Trâmite - ${plano.nome} (${cicloCobranca})`;
        const fatura = (
          await client.query(
            `INSERT INTO public.basesys_faturas
               (assinatura_id, sistema, cliente_externo_id, cliente_nome, cliente_email, descricao, valor, metodo, status, vencimento)
             VALUES ($1, 'tramite', $2, $3, $4, $5, $6, 'pix', 'pendente', $7)
             RETURNING *`,
            [assinatura.id, vinculo.externo_id, razaoSocial, responsavelEmail, descricaoFatura, valorCalculado, vencFatura],
          )
        ).rows[0];

        const expiraSessao = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const sessao = (
          await client.query(
            `INSERT INTO public.basesys_checkout_sessoes
               (sistema, checkout_token_hash, status, cliente_id, vinculo_id, assinatura_id, fatura_id, plano_id, ciclo_cobranca, valor, dados_cadastro, expira_em)
             VALUES ('tramite', $1, 'aguardando_pagamento', $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
             RETURNING id, status, expira_em`,
            [
              checkoutTokenHash,
              cliente.id,
              vinculo.id,
              assinatura.id,
              fatura.id,
              plano.id,
              cicloCobranca,
              valorCalculado,
              JSON.stringify(dadosCadastro),
              expiraSessao,
            ],
          )
        ).rows[0];

        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ('public@basesys.local', 'tramite.cadastro_publico_iniciado', 'tramite', 'basesys_checkout_sessoes', $1, $2::jsonb)`,
          [
            sessao.id,
            JSON.stringify({
              cliente_id: cliente.id,
              vinculo_id: vinculo.id,
              assinatura_id: assinatura.id,
              fatura_id: fatura.id,
              plano_id: plano.id,
              ciclo_cobranca: cicloCobranca,
              valor: valorCalculado,
            }),
          ],
        );

        return { ok: true, sessao, cliente, assinatura, fatura };
      });

      if (!txRes.ok) {
        return enviar(res, txRes.status, { erro: txRes.erro });
      }

      return enviar(res, 201, {
        checkout_id: txRes.sessao.id,
        checkout_token: checkoutToken,
        status: txRes.sessao.status,
        expira_em: txRes.sessao.expira_em,
        fatura_id: txRes.fatura.id,
        assinatura_id: txRes.assinatura.id,
        valor: valorCalculado,
        ciclo_cobranca: cicloCobranca,
        plano: {
          id: plano.id,
          nome: plano.nome,
          descricao: plano.descricao,
          recursos: plano.recursos,
          max_usuarios: plano.max_usuarios,
        },
        empresa: {
          razao_social: razaoSocial,
          email: responsavelEmail,
        },
      });
    }

    const publicChkMatch = caminho.match(/^\/api\/basesys-public\/tramite\/checkouts\/([0-9a-f-]+)$/i);
    if (publicChkMatch && req.method === 'GET') {
      const checkoutId = publicChkMatch[1];
      const checkoutToken = String(req.headers['x-checkout-token'] || '').trim();
      if (!checkoutToken) {
        return enviar(res, 401, { erro: 'Token de checkout ausente.' });
      }
      if (!ehUuidValido(checkoutId)) {
        return enviar(res, 400, { erro: 'Identificador de checkout inválido.' });
      }

      const row = (
        await pool.query(
          `SELECT s.*,
                  f.status AS fatura_status,
                  p.nome AS plano_nome,
                  p.descricao AS plano_descricao,
                  p.recursos AS plano_recursos,
                  p.max_usuarios AS plano_max_usuarios,
                  a.status AS autorizacao_status,
                  a.expira_em AS autorizacao_expira_em
             FROM public.basesys_checkout_sessoes s
             JOIN public.basesys_faturas f ON f.id = s.fatura_id
             JOIN public.basesys_planos p ON p.id = s.plano_id
             LEFT JOIN public.basesys_tramite_autorizacoes a ON a.id = s.autorizacao_id
            WHERE s.id = $1 AND s.sistema = 'tramite'
            LIMIT 1`,
          [checkoutId],
        )
      ).rows[0];
      if (!row) return enviar(res, 404, { erro: 'Sessão de checkout não encontrada.' });
      if (!compararTokenCheckout(checkoutToken, row.checkout_token_hash)) {
        return enviar(res, 401, { erro: 'Token de checkout inválido.' });
      }

      const estaPago = row.status === 'pago' && row.fatura_status === 'pago';
      const expirado = !estaPago && row.status !== 'cancelado' && new Date(row.expira_em).getTime() <= Date.now();
      const statusResp = estaPago ? 'pago' : expirado ? 'expirado' : row.status;

      let autorizacaoLiberada = false;
      let autorizacaoConsumida = false;
      let urlProvisionamento = null;
      if (estaPago && row.autorizacao_id) {
        if (row.autorizacao_status === 'consumida') {
          autorizacaoLiberada = true;
          autorizacaoConsumida = true;
        } else if (
          row.autorizacao_status === 'pendente' &&
          row.autorizacao_expira_em &&
          new Date(row.autorizacao_expira_em).getTime() > Date.now() &&
          row.autorizacao_token_enc
        ) {
          try {
            const rawAutToken = decifrarSegredo(row.autorizacao_token_enc);
            const tramitePublicUrl = String(process.env.TRAMITE_PUBLIC_URL || 'https://tramite.basesys.com.br').replace(/\/+$/, '');
            urlProvisionamento = `${tramitePublicUrl}/?prov=${encodeURIComponent(rawAutToken)}`;
            autorizacaoLiberada = true;
          } catch {
            autorizacaoLiberada = false;
          }
        }
      }

      const dadosCad = row.dados_cadastro || {};
      return enviar(res, 200, {
        checkout_id: row.id,
        status: statusResp,
        fatura_status: row.fatura_status,
        metodo_pagamento: row.metodo_pagamento,
        valor: Number(row.valor),
        ciclo_cobranca: row.ciclo_cobranca,
        expira_em: row.expira_em,
        pago_em: row.pago_em,
        empresa: {
          razao_social: dadosCad.razao_social || '',
          email: dadosCad.responsavel_email || '',
        },
        plano: {
          id: row.plano_id,
          nome: row.plano_nome,
          descricao: row.plano_descricao,
          recursos: row.plano_recursos,
          max_usuarios: row.plano_max_usuarios,
        },
        pix:
          row.metodo_pagamento === 'pix' && row.pix_payload && !estaPago
            ? {
                copia_e_cola: row.pix_payload,
                qr_code_base64: row.pix_qr_code_base64 || null,
                expira_em: row.pix_expira_em || null,
              }
            : null,
        autorizacao_liberada: autorizacaoLiberada,
        autorizacao_consumida: autorizacaoConsumida,
        autorizacao_expira_em: row.autorizacao_expira_em || null,
        url_provisionamento: urlProvisionamento,
      });
    }

    const publicPagarMatch = caminho.match(/^\/api\/basesys-public\/tramite\/checkouts\/([0-9a-f-]+)\/pagar$/i);
    if (publicPagarMatch && req.method === 'POST') {
      const checkoutId = publicPagarMatch[1];
      const checkoutToken = String(req.headers['x-checkout-token'] || '').trim();
      if (!checkoutToken) {
        return enviar(res, 401, { erro: 'Token de checkout ausente.' });
      }
      if (!ehUuidValido(checkoutId)) {
        return enviar(res, 400, { erro: 'Identificador de checkout inválido.' });
      }
      const idemKey = String(req.headers['x-idempotency-key'] || '').trim();
      if (idemKey.length < 8 || idemKey.length > 128) {
        return enviar(res, 400, { erro: 'Cabeçalho X-Idempotency-Key obrigatório (8 a 128 caracteres).' });
      }

      const corpo = await lerJson(req);
      const metodo = String(corpo.metodo || '').trim().toLowerCase();
      if (!['pix', 'cartao'].includes(metodo)) {
        return enviar(res, 422, { erro: 'Método de pagamento inválido. Utilize "pix" ou "cartao".' });
      }

      const sessao = (
        await pool.query(
          `SELECT s.*, f.status AS fatura_status, p.nome AS plano_nome
             FROM public.basesys_checkout_sessoes s
             JOIN public.basesys_faturas f ON f.id = s.fatura_id
             JOIN public.basesys_planos p ON p.id = s.plano_id
            WHERE s.id = $1 AND s.sistema = 'tramite'
            LIMIT 1`,
          [checkoutId],
        )
      ).rows[0];
      if (!sessao) return enviar(res, 404, { erro: 'Sessão de checkout não encontrada.' });
      if (!compararTokenCheckout(checkoutToken, sessao.checkout_token_hash)) {
        return enviar(res, 401, { erro: 'Token de checkout inválido.' });
      }
      if (sessao.status === 'pago' || sessao.fatura_status === 'pago') {
        return enviar(res, 409, { erro: 'Este checkout já foi pago.' });
      }
      if (sessao.status === 'cancelado' || sessao.fatura_status === 'cancelada') {
        return enviar(res, 409, { erro: 'Este checkout foi cancelado.' });
      }
      if (new Date(sessao.expira_em).getTime() <= Date.now()) {
        return enviar(res, 410, { erro: 'Esta sessão de checkout expirou. Reinicie o cadastro.' });
      }

      // Idempotência para cobrança PIX já gerada e ainda válida
      if (
        metodo === 'pix' &&
        sessao.metodo_pagamento === 'pix' &&
        sessao.asaas_payment_id &&
        sessao.pix_payload &&
        sessao.fatura_status === 'pendente' &&
        (!sessao.pix_expira_em || new Date(sessao.pix_expira_em).getTime() > Date.now())
      ) {
        return enviar(res, 200, {
          ok: true,
          idempotente: true,
          metodo: 'pix',
          status: 'aguardando_confirmacao_webhook',
          payment_id: sessao.asaas_payment_id,
          pix: {
            copia_e_cola: sessao.pix_payload,
            qr_code_base64: sessao.pix_qr_code_base64 || null,
            expira_em: sessao.pix_expira_em || null,
          },
        });
      }

      // Validação prévia dos campos de cartão antes de chamar gateway (nunca persistir nem logar)
      let cartaoValidado = null;
      if (metodo === 'cartao') {
        const c = corpo.cartao || {};
        const holderName = String(c.holderName || c.nome || '').trim();
        const number = String(c.number || c.numero || '').replace(/\D/g, '');
        const expiryMonth = String(c.expiryMonth || c.mes || '').replace(/\D/g, '').padStart(2, '0');
        let expiryYear = String(c.expiryYear || c.ano || '').replace(/\D/g, '');
        if (expiryYear.length === 2) expiryYear = `20${expiryYear}`;
        const ccv = String(c.ccv || c.cvv || '').replace(/\D/g, '');
        const mesNum = Number(expiryMonth);
        if (holderName.length < 3 || number.length < 13 || number.length > 19 || !Number.isInteger(mesNum) || mesNum < 1 || mesNum > 12 || expiryYear.length !== 4 || ccv.length < 3 || ccv.length > 4) {
          return enviar(res, 422, { erro: 'Dados do cartão inválidos. Confira nome, número, validade (MM/AA) e CVV.' });
        }
        cartaoValidado = { holderName, number, expiryMonth, expiryYear, ccv };
      }

      const cfgAsaas = await resolverConfigAsaas();
      if (cfgAsaas.erro || !cfgAsaas.apiKey) {
        return enviar(res, 503, {
          erro: cfgAsaas.erro ? sanitizarErroAsaas(cfgAsaas.erro) : 'Gateway de pagamento Asaas não está configurado na BaseSys.',
        });
      }

      const dadosCad = sessao.dados_cadastro || {};
      const asaasHeaders = {
        'Content-Type': 'application/json',
        access_token: cfgAsaas.apiKey,
      };

      let customerId = sessao.asaas_customer_id || '';
      if (!customerId) {
        const custRes = await _fetchImpl(`${cfgAsaas.apiUrl}/customers`, {
          method: 'POST',
          headers: asaasHeaders,
          body: JSON.stringify({
            name: String(dadosCad.razao_social || dadosCad.responsavel_nome || 'Cliente Trâmite'),
            cpfCnpj: String(dadosCad.cnpj || dadosCad.responsavel_cpf || ''),
            email: String(dadosCad.responsavel_email || ''),
            mobilePhone: String(dadosCad.telefone || ''),
            postalCode: String(dadosCad.cep || ''),
            address: String(dadosCad.rua || ''),
            addressNumber: String(dadosCad.numero || ''),
            complement: dadosCad.complemento ? String(dadosCad.complemento) : undefined,
            province: String(dadosCad.bairro || ''),
            externalReference: String(sessao.cliente_id),
          }),
          signal: AbortSignal.timeout(15000),
        });
        const custData = await custRes.json().catch(() => ({}));
        if (!custRes.ok || !custData?.id) {
          const msg = sanitizarErroAsaas(custData?.errors?.[0]?.description || custData?.message || 'Falha ao cadastrar cliente no Asaas.');
          await pool
            .query(
              `INSERT INTO public.basesys_integracao_logs (sistema, operacao, idempotency_key, status, http_status, payload, erro)
               VALUES ('asaas', 'tramite.checkout.customer', $1, 'falha', $2, $3::jsonb, $4)`,
              [idemKey, custRes.status || 502, JSON.stringify({ checkout_id: sessao.id, fatura_id: sessao.fatura_id, metodo }), msg],
            )
            .catch(() => null);
          return enviar(res, 502, { erro: msg });
        }
        customerId = String(custData.id);
      }

      const dueDate = obterDataIsoMaisDias(metodo === 'pix' ? 1 : 0);
      const description = `Assinatura Trâmite - ${sessao.plano_nome} (${sessao.ciclo_cobranca})`;
      const paymentPayload = {
        customer: customerId,
        billingType: metodo === 'pix' ? 'PIX' : 'CREDIT_CARD',
        value: Number(sessao.valor),
        dueDate,
        description,
        externalReference: String(sessao.fatura_id),
        ...(metodo === 'cartao' && cartaoValidado
          ? {
              creditCard: cartaoValidado,
              creditCardHolderInfo: {
                name: cartaoValidado.holderName,
                email: String(dadosCad.responsavel_email || ''),
                cpfCnpj: String(dadosCad.responsavel_cpf || dadosCad.cnpj || ''),
                postalCode: String(dadosCad.cep || ''),
                addressNumber: String(dadosCad.numero || ''),
                addressComplement: dadosCad.complemento ? String(dadosCad.complemento) : undefined,
                phone: String(dadosCad.telefone || ''),
              },
              remoteIp: obterIpCliente(req),
            }
          : {}),
      };

      const payRes = await _fetchImpl(`${cfgAsaas.apiUrl}/payments`, {
        method: 'POST',
        headers: asaasHeaders,
        body: JSON.stringify(paymentPayload),
        signal: AbortSignal.timeout(20000),
      });
      const payData = await payRes.json().catch(() => ({}));
      if (!payRes.ok || !payData?.id) {
        const msg = sanitizarErroAsaas(payData?.errors?.[0]?.description || payData?.message || 'Falha ao criar cobrança no Asaas.');
        await pool
          .query(
            `INSERT INTO public.basesys_integracao_logs (sistema, operacao, idempotency_key, status, http_status, payload, erro)
             VALUES ('asaas', 'tramite.checkout.pagar', $1, 'falha', $2, $3::jsonb, $4)`,
            [idemKey, payRes.status || 502, JSON.stringify({ checkout_id: sessao.id, fatura_id: sessao.fatura_id, metodo, valor: Number(sessao.valor) }), msg],
          )
          .catch(() => null);
        return enviar(res, payRes.status >= 400 && payRes.status < 500 ? 422 : 502, { erro: msg });
      }

      const paymentId = String(payData.id);
      let pixPayload = null;
      let pixQrBase64 = null;
      let pixExpiraEm = null;
      if (metodo === 'pix') {
        const qrRes = await _fetchImpl(`${cfgAsaas.apiUrl}/payments/${encodeURIComponent(paymentId)}/pixQrCode`, {
          method: 'GET',
          headers: { access_token: cfgAsaas.apiKey },
          signal: AbortSignal.timeout(15000),
        });
        const qrData = await qrRes.json().catch(() => ({}));
        if (!qrRes.ok || !qrData?.payload) {
          const msg = sanitizarErroAsaas(qrData?.errors?.[0]?.description || qrData?.message || 'Falha ao obter QR Code PIX no Asaas.');
          return enviar(res, 502, { erro: msg });
        }
        pixPayload = String(qrData.payload);
        pixQrBase64 = qrData.encodedImage ? String(qrData.encodedImage) : null;
        pixExpiraEm = qrData.expirationDate ? new Date(qrData.expirationDate).toISOString() : null;
      }

      await executarTransacao(async (client) => {
        await client.query(
          `UPDATE public.basesys_faturas
              SET asaas_payment_id = $2,
                  metodo = $3
            WHERE id = $1`,
          [sessao.fatura_id, paymentId, metodo],
        );
        await client.query(
          `UPDATE public.basesys_assinaturas
              SET asaas_customer_id = $2,
                  atualizado_em = NOW()
            WHERE id = $1`,
          [sessao.assinatura_id, customerId],
        );
        await client.query(
          `UPDATE public.basesys_checkout_sessoes
              SET status = 'pagamento_pendente',
                  metodo_pagamento = $2,
                  asaas_customer_id = $3,
                  asaas_payment_id = $4,
                  pix_payload = $5,
                  pix_qr_code_base64 = $6,
                  pix_expira_em = $7,
                  atualizado_em = NOW()
            WHERE id = $1`,
          [sessao.id, metodo, customerId, paymentId, pixPayload, pixQrBase64, pixExpiraEm],
        );
        await client.query(
          `INSERT INTO public.basesys_integracao_logs (sistema, operacao, idempotency_key, status, http_status, payload, resposta)
           VALUES ('asaas', 'tramite.checkout.pagar', $1, 'confirmada', $2, $3::jsonb, $4::jsonb)
           ON CONFLICT (sistema, operacao, idempotency_key) WHERE idempotency_key IS NOT NULL
           DO UPDATE SET status = 'confirmada', http_status = EXCLUDED.http_status, resposta = EXCLUDED.resposta, erro = NULL`,
          [
            idemKey,
            payRes.status || 200,
            JSON.stringify({ checkout_id: sessao.id, fatura_id: sessao.fatura_id, metodo, valor: Number(sessao.valor) }),
            JSON.stringify({ payment_id: paymentId, gateway_status: payData.status || 'PENDING' }),
          ],
        );
        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ('public@basesys.local', 'tramite.checkout_cobranca_gerada', 'tramite', 'basesys_checkout_sessoes', $1, $2::jsonb)`,
          [
            sessao.id,
            JSON.stringify({
              fatura_id: sessao.fatura_id,
              metodo,
              payment_id: paymentId,
              gateway_status: payData.status || 'PENDING',
            }),
          ],
        );
      });

      if (metodo === 'pix') {
        return enviar(res, 200, {
          ok: true,
          metodo: 'pix',
          status: 'aguardando_confirmacao_webhook',
          payment_id: paymentId,
          pix: {
            copia_e_cola: pixPayload,
            qr_code_base64: pixQrBase64,
            expira_em: pixExpiraEm,
          },
        });
      }

      return enviar(res, 200, {
        ok: true,
        metodo: 'cartao',
        status: 'aguardando_confirmacao_webhook',
        gateway_status: String(payData.status || 'PENDING'),
        payment_id: paymentId,
      });
    }

    // Todas as rotas abaixo exigem Admin BaseSys autenticado
    const admin = await autenticarAdmin(req);

    if (caminho === '/api/basesys-admin/auth/logout' && req.method === 'POST') {
      let revogadoRemoto = false;
      try {
        // scope=global encerra todas as sessões ativas do administrador privilegiado no Supabase Auth
        const logoutRes = await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=global`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${admin.token}`,
            apikey: SUPABASE_SECRET_KEY,
          },
          signal: AbortSignal.timeout(8000),
        });
        revogadoRemoto = logoutRes.ok || logoutRes.status === 204;
      } catch {
        revogadoRemoto = false;
      }

      registrarTokenRevogado(admin.token);
      await registrarAuditoria(admin, 'admin.logout', 'basesys_admins', admin.id, null, {
        scope: 'global',
        revogado_remoto: revogadoRemoto,
      });
      if (!revogadoRemoto) {
        return enviar(res, 502, {
          ok: false,
          revogado_local: true,
          erro: 'Sessão revogada localmente, mas houve falha ao confirmar revogação no provedor de autenticação.',
        });
      }
      return enviar(res, 200, { ok: true, revogado: true, scope: 'global' });
    }

    const emitirAutMatch = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/tramite\/autorizacoes$/i);
    if (emitirAutMatch && req.method === 'POST') {
      exigirPermissao(admin, 'canManageEmpresas');
      const clienteId = emitirAutMatch[1];
      const corpo = await lerJson(req);
      const validadeMin = Math.min(1440, Math.max(5, Number(corpo.validade_minutos || 60) || 60));
      const emailAutorizado = corpo.email_autorizado ? String(corpo.email_autorizado).trim().toLowerCase() : null;

      const cli = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteId])).rows[0];
      if (!cli) return enviar(res, 404, { erro: 'Cliente não encontrado na BaseSys.' });

      const vinculo = (
        await pool.query(
          `SELECT * FROM public.basesys_cliente_vinculos
            WHERE cliente_id = $1 AND sistema = 'tramite'
            ORDER BY (status = 'ativo') DESC, criado_em DESC
            LIMIT 1`,
          [clienteId],
        )
      ).rows[0];
      if (!vinculo) {
        return enviar(res, 403, { erro: 'Cliente não possui contratação/vínculo com o Trâmite.' });
      }
      if (vinculo.status !== 'ativo') {
        return enviar(res, 403, { erro: `Vínculo com o Trâmite está ${vinculo.status}. Reative antes de autorizar.` });
      }
      if (await verificarAssinaturaTramiteBloqueada(pool, vinculo.externo_id)) {
        return enviar(res, 403, { erro: 'Assinatura do Trâmite suspensa ou cancelada.' });
      }

      const token = `tramite_prov_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = hashTokenProvisionamento(token);
      const expiraEm = new Date(Date.now() + validadeMin * 60 * 1000).toISOString();

      const aut = (
        await pool.query(
          `INSERT INTO public.basesys_tramite_autorizacoes
             (cliente_id, vinculo_id, token_hash, email_autorizado, emitido_por, emitido_por_email, expira_em, metadados)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
           RETURNING id, cliente_id, vinculo_id, email_autorizado, status, expira_em, criado_em`,
          [clienteId, vinculo.id, tokenHash, emailAutorizado, admin.id, admin.email, expiraEm, JSON.stringify({ validade_minutos: validadeMin })],
        )
      ).rows[0];

      await registrarAuditoria(admin, 'tramite.autorizacao_emitir', 'basesys_tramite_autorizacoes', aut.id, 'tramite', {
        cliente_id: clienteId,
        vinculo_id: vinculo.id,
        expira_em: expiraEm,
      });

      const tramitePublicUrl = String(process.env.TRAMITE_PUBLIC_URL || 'https://tramite.basesys.com.br').replace(/\/+$/, '');
      return enviar(res, 201, {
        autorizacao: aut,
        token,
        url_provisionamento: `${tramitePublicUrl}/?prov=${encodeURIComponent(token)}`,
      });
    }

    const revogarAutMatch = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/tramite\/autorizacoes\/([0-9a-f-]+)\/revogar$/i);
    if (revogarAutMatch && req.method === 'POST') {
      exigirPermissao(admin, 'canManageEmpresas');
      const [, clienteId, autId] = revogarAutMatch;
      const rev = (
        await pool.query(
          `UPDATE public.basesys_tramite_autorizacoes
              SET status = 'revogada'
            WHERE id = $1 AND cliente_id = $2 AND status IN ('pendente', 'reservada')
            RETURNING id, cliente_id, vinculo_id, status`,
          [autId, clienteId],
        )
      ).rows[0];
      if (!rev) return enviar(res, 404, { erro: 'Autorização pendente não encontrada para revogação.' });
      await registrarAuditoria(admin, 'tramite.autorizacao_revogar', 'basesys_tramite_autorizacoes', autId, 'tramite', {
        cliente_id: clienteId,
        vinculo_id: rev.vinculo_id,
      });
      return enviar(res, 200, { ok: true, autorizacao: rev });
    }

    const reconciliarAutMatch = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/tramite\/autorizacoes\/([0-9a-f-]+)\/reconciliar$/i);
    if (reconciliarAutMatch && req.method === 'POST') {
      exigirPermissao(admin, 'canManageEmpresas');
      const [, clienteId, autId] = reconciliarAutMatch;
      const atual = (
        await pool.query(
          `SELECT * FROM public.basesys_tramite_autorizacoes WHERE id = $1 AND cliente_id = $2 LIMIT 1`,
          [autId, clienteId],
        )
      ).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Autorização não encontrada.' });
      if (atual.status === 'consumida') {
        return enviar(res, 200, { ok: true, idempotente: true, acao: 'ja_consumida', autorizacao: atual });
      }
      if (atual.status !== 'reservada' || !atual.escritorio_criado_id) {
        return enviar(res, 409, { erro: `Autorização em estado '${atual.status}' não requer reconciliação de reserva.` });
      }
      const rec = await reconciliarAutorizacaoTramite(atual, admin);
      if (rec.acao === 'indeterminado') {
        return enviar(res, 502, { erro: 'Trâmite indisponível para confirmar o escritório; reserva mantida com segurança.' });
      }
      return enviar(res, 200, { ok: true, ...rec });
    }

    if (caminho === '/api/basesys-admin/me' && req.method === 'GET') {
      return enviar(res, 200, { admin, capabilities: admin.capabilities });
    }

    // Dashboard global
    if (caminho === '/api/basesys-admin/dashboard' && req.method === 'GET') {
      const podeVerFin = Boolean(admin.capabilities.canViewFinanceiro);
      const [clientes, planos, assinaturas, faturas, tramiteSaude] = await Promise.all([
        pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE ativo)::int AS ativos FROM public.basesys_clientes'),
        pool.query('SELECT sistema, count(*)::int AS total FROM public.basesys_planos WHERE ativo = true GROUP BY sistema'),
        podeVerFin
          ? pool.query('SELECT sistema, status, count(*)::int AS total FROM public.basesys_assinaturas GROUP BY sistema, status')
          : Promise.resolve({ rows: [] }),
        podeVerFin
          ? pool.query("SELECT sistema, status, COALESCE(sum(valor), 0)::float AS total FROM public.basesys_faturas GROUP BY sistema, status")
          : Promise.resolve({ rows: [] }),
        chamarTramiteBaseSys({
          pool,
          baseUrl: TRAMITE_API_URL,
          apiKey: TRAMITE_BASESYS_KEY,
          actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
          admin,
          method: 'GET',
          path: '/api/basesys/saude',
          operacao: 'saude',
          fetchImpl: _fetchImpl,
        }),
      ]);
      return enviar(res, 200, {
        clientes: clientes.rows[0],
        planos: planos.rows,
        assinaturas: assinaturas.rows,
        faturas: faturas.rows,
        tramite: tramiteSaude.ok ? tramiteSaude.data : { ok: false },
      });
    }

    // Clientes centrais + vínculos multi-sistema
    if (caminho === '/api/basesys-admin/clientes' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const rows = (
        await pool.query(`
          SELECT c.*,
            COALESCE((
              SELECT json_agg(v ORDER BY v.criado_em)
              FROM public.basesys_cliente_vinculos v WHERE v.cliente_id = c.id
            ), '[]'::json) AS vinculos
          FROM public.basesys_clientes c
          ORDER BY c.criado_em DESC
        `)
      ).rows;
      return enviar(res, 200, { clientes: rows });
    }

    if (caminho === '/api/basesys-admin/clientes' && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const corpo = await lerJson(req);
      const nome = String(corpo.nome || '').trim();
      const email = String(corpo.email || '').trim().toLowerCase();
      if (nome.length < 2) {
        return enviar(res, 422, { erro: 'Informe o nome da empresa (mínimo 2 caracteres).' });
      }
      if (!ehEmailValido(email)) {
        return enviar(res, 422, { erro: 'Informe um e-mail válido.' });
      }
      const docLimpo = corpo.documento ? String(corpo.documento).replace(/\D/g, '') : '';
      const documento = docLimpo || null;
      const r = (
        await pool.query(
          `INSERT INTO public.basesys_clientes (nome, razao_social, documento, email, telefone, observacoes)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [
            nome,
            corpo.razao_social || null,
            documento,
            email,
            corpo.telefone || null,
            corpo.observacoes || null,
          ],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'cliente.criar', 'basesys_clientes', r.id, null, { nome: r.nome, email: r.email });
      return enviar(res, 201, { cliente: r });
    }

    let m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageEmpresas');
      const clienteId = m[1];
      const corpo = await lerJson(req);
      const campos = ['nome', 'razao_social', 'documento', 'email', 'telefone', 'observacoes', 'ativo'];
      const sets = [];
      const vals = [clienteId];
      for (const c of campos) {
        if (corpo[c] !== undefined) {
          let v = corpo[c];
          if (c === 'nome') {
            v = String(v || '').trim();
            if (v.length < 2) return enviar(res, 422, { erro: 'Informe o nome da empresa (mínimo 2 caracteres).' });
          }
          if (c === 'documento') {
            const d = v ? String(v).replace(/\D/g, '') : '';
            v = d || null;
          }
          if (c === 'email') {
            v = String(v || '').trim().toLowerCase();
            if (!ehEmailValido(v)) return enviar(res, 422, { erro: 'Informe um e-mail válido.' });
          }
          if (c === 'ativo') {
            if (typeof v !== 'boolean') return enviar(res, 422, { erro: 'Campo ativo deve ser booleano.' });
          }
          vals.push(v);
          sets.push(`${c} = $${vals.length}`);
        }
      }
      if (!sets.length) return enviar(res, 400, { erro: 'Nenhum campo para atualizar.' });
      sets.push('atualizado_em = now()');
      const r = (
        await pool.query(`UPDATE public.basesys_clientes SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals)
      ).rows[0];
      if (!r) return enviar(res, 404, { erro: 'Cliente não encontrado.' });
      await registrarAuditoria(admin, 'cliente.editar', 'basesys_clientes', clienteId, null, corpo);
      return enviar(res, 200, { cliente: r });
    }

    if (m && req.method === 'DELETE') {
      exigirPermissao(admin, 'canManageEmpresas');
      const clienteId = m[1];
      const atual = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteId])).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Cliente não encontrado.' });
      const vinculosRows = (
        await pool.query('SELECT externo_id FROM public.basesys_cliente_vinculos WHERE cliente_id = $1', [clienteId])
      ).rows;
      const extIds = vinculosRows.map((v) => String(v.externo_id)).filter(Boolean);
      const assinaturasCount = (
        await pool.query(
          `SELECT count(*)::int AS n
             FROM public.basesys_assinaturas
            WHERE (cardinality($1::text[]) > 0 AND cliente_externo_id = ANY($1::text[]))
               OR lower(cliente_email) = lower($2)`,
          [extIds, atual.email || ''],
        )
      ).rows[0]?.n || 0;
      const upd = (
        await pool.query(
          'UPDATE public.basesys_clientes SET ativo = false, atualizado_em = now() WHERE id = $1 RETURNING *',
          [clienteId],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'cliente.desativar_logico', 'basesys_clientes', clienteId, null, {
        nome: atual.nome,
        email: atual.email,
        vinculos_preservados: vinculosRows.length,
        assinaturas_preservadas: assinaturasCount,
      });
      return enviar(res, 200, {
        ok: true,
        desativado_logicamente: true,
        cliente: upd,
        vinculos_preservados: vinculosRows.length,
        assinaturas_preservadas: assinaturasCount,
      });
    }

    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/vinculos$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const clienteId = m[1];
      const corpo = await lerJson(req);
      const sis = String(corpo.sistema || corpo.sistema_codigo || '').trim().toLowerCase();
      const extId = String(corpo.externo_id ?? corpo.produto_entidade_id ?? '').trim();
      const extNome = corpo.externo_nome ?? corpo.produto_entidade_nome ?? null;
      if (!sis || !extId) return enviar(res, 400, { erro: 'Informe sistema e externo_id.' });
      if (sis === 'tramite' && !/^\d+$/.test(extId)) {
        return enviar(res, 400, { erro: 'No Trâmite, o ID do escritório deve ser numérico.' });
      }
      const conflito = (
        await pool.query(
          `SELECT v.cliente_id, c.nome AS cliente_nome
             FROM public.basesys_cliente_vinculos v
             JOIN public.basesys_clientes c ON c.id = v.cliente_id
            WHERE v.sistema = $1 AND v.externo_id = $2 AND v.cliente_id <> $3`,
          [sis, extId, clienteId],
        )
      ).rows[0];
      if (conflito) {
        return enviar(res, 409, {
          erro: `Isolamento: ${sis} #${extId} já está vinculado ao cliente "${conflito.cliente_nome}". Não é permitido compartilhar o mesmo escritório entre clientes.`,
        });
      }
      const v = (
        await pool.query(
          `INSERT INTO public.basesys_cliente_vinculos (cliente_id, sistema, externo_id, externo_nome)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [clienteId, sis, extId, extNome],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'cliente.vincular', 'basesys_cliente_vinculos', v.id, sis, {
        cliente_id: clienteId,
        escritorio_id: sis === 'tramite' ? extId : undefined,
        externo_id: extId,
      });
      return enviar(res, 201, { vinculo: v });
    }

    // Listagem central única "Empresas e Acessos" (sem duplicar empresas multi-produto)
    if (caminho === '/api/basesys-admin/empresas-acessos' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const produto = String(url.searchParams.get('produto') || 'todos').trim().toLowerCase();
      const status = String(url.searchParams.get('status') || 'todos').trim().toLowerCase();
      const busca = String(url.searchParams.get('busca') || '').trim().toLowerCase();

      const rows = (
        await pool.query(`
          SELECT c.*,
            COALESCE((
              SELECT json_agg(
                jsonb_build_object(
                  'id', v.id,
                  'cliente_id', v.cliente_id,
                  'sistema', v.sistema,
                  'externo_id', v.externo_id,
                  'externo_nome', v.externo_nome,
                  'status', v.status,
                  'sync_estado', v.sync_estado,
                  'sync_erro', v.sync_erro,
                  'ultima_sincronizacao_em', v.ultima_sincronizacao_em,
                  'criado_em', v.criado_em,
                  'plano_codigo', sa.plano_codigo,
                  'plano_nome', sa.plano_nome,
                  'ciclo_cobranca', sa.ciclo_cobranca,
                  'assinatura_status', sa.status,
                  'valor_mensal', sa.valor_mensal,
                  'valor_contratado', sa.valor_contratado,
                  'proximo_vencimento', sa.proximo_vencimento,
                  'max_usuarios', sa.max_usuarios,
                  'modulos_slugs', sa.modulos_slugs
                ) ORDER BY v.criado_em
              )
              FROM public.basesys_cliente_vinculos v
              LEFT JOIN LATERAL (
                SELECT a.status, a.ciclo_cobranca, a.valor_mensal, a.valor_contratado,
                       a.proximo_vencimento, a.modulos_slugs,
                       COALESCE((a.limites->>'max_usuarios')::int, p.max_usuarios) AS max_usuarios,
                       p.codigo AS plano_codigo, p.nome AS plano_nome
                  FROM public.basesys_assinaturas a
                  LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
                 WHERE a.sistema = v.sistema AND a.cliente_externo_id = v.externo_id
                 ORDER BY a.atualizado_em DESC LIMIT 1
              ) sa ON true
              WHERE v.cliente_id = c.id
            ), '[]'::json) AS vinculos
          FROM public.basesys_clientes c
          ORDER BY c.criado_em DESC
        `)
      ).rows;

      const filtrados = rows.filter((c) => {
        const vinculos = Array.isArray(c.vinculos) ? c.vinculos : [];
        if (produto === 'sem_vinculo') {
          if (vinculos.length > 0) return false;
        } else if (produto && produto !== 'todos') {
          if (!vinculos.some((v) => String(v.sistema).toLowerCase() === produto)) return false;
        }
        if (status && status !== 'todos') {
          const clienteAtivo = c.ativo ? 'ativo' : 'suspenso';
          const temStatusVinculo = vinculos.some((v) => String(v.status).toLowerCase() === status);
          if (clienteAtivo !== status && !temStatusVinculo) return false;
        }
        if (busca) {
          const matchCliente =
            String(c.nome || '').toLowerCase().includes(busca) ||
            String(c.razao_social || '').toLowerCase().includes(busca) ||
            String(c.documento || '').toLowerCase().includes(busca) ||
            String(c.email || '').toLowerCase().includes(busca);
          const matchVinculo = vinculos.some(
            (v) =>
              String(v.externo_id || '').toLowerCase().includes(busca) ||
              String(v.externo_nome || '').toLowerCase().includes(busca) ||
              String(v.sistema || '').toLowerCase().includes(busca),
          );
          if (!matchCliente && !matchVinculo) return false;
        }
        return true;
      });

      return enviar(res, 200, { empresas: filtrados, total: filtrados.length });
    }

    // Detalhes completos de um cliente central (vínculos, assinaturas, faturas e auditoria)
    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/detalhes$/i);
    if (m && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const clienteId = m[1];
      const cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteId])).rows[0];
      if (!cliente) return enviar(res, 404, { erro: 'Cliente não encontrado.' });
      const vinculos = (
        await pool.query(
          `SELECT v.*,
                  sa.plano_codigo,
                  sa.plano_nome,
                  sa.ciclo_cobranca,
                  sa.status AS assinatura_status,
                  sa.valor_mensal,
                  sa.valor_contratado,
                  sa.proximo_vencimento,
                  sa.max_usuarios,
                  sa.modulos_slugs
             FROM public.basesys_cliente_vinculos v
             LEFT JOIN LATERAL (
               SELECT a.status, a.ciclo_cobranca, a.valor_mensal, a.valor_contratado,
                      a.proximo_vencimento, a.modulos_slugs,
                      COALESCE((a.limites->>'max_usuarios')::int, p.max_usuarios) AS max_usuarios,
                      p.codigo AS plano_codigo, p.nome AS plano_nome
                 FROM public.basesys_assinaturas a
                 LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
                WHERE a.sistema = v.sistema AND a.cliente_externo_id = v.externo_id
                ORDER BY a.atualizado_em DESC LIMIT 1
             ) sa ON true
            WHERE v.cliente_id = $1
            ORDER BY v.criado_em`,
          [clienteId],
        )
      ).rows;
      const extIds = vinculos.map((v) => String(v.externo_id));
      const assinaturas = admin.capabilities.canViewFinanceiro && extIds.length
        ? (
            await pool.query(
              `SELECT a.*, p.nome AS plano_nome, p.codigo AS plano_codigo, p.max_usuarios AS plano_max_usuarios
                 FROM public.basesys_assinaturas a
                 LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
                WHERE a.cliente_externo_id = ANY($1::text[])
                ORDER BY a.criado_em DESC`,
              [extIds],
            )
          ).rows
        : [];
      const auditoria = (
        await pool.query(
          `SELECT * FROM public.basesys_auditoria
            WHERE entidade_id = $1 OR detalhes->>'cliente_id' = $1
            ORDER BY criado_em DESC LIMIT 50`,
          [clienteId],
        )
      ).rows;
      return enviar(res, 200, { cliente, vinculos, assinaturas, auditoria });
    }

    // Suspender/Reativar vínculo individual sincronizando obrigatoriamente com a API do produto
    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/vinculos\/([0-9a-f-]+)\/status$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageEmpresas');
      const [, clienteId, vinculoId] = m;
      const corpo = await lerJson(req);
      const novoStatus = String(corpo.status || '').trim().toLowerCase();
      if (!['ativo', 'suspenso'].includes(novoStatus)) {
        return enviar(res, 400, { erro: 'Status inválido. Use ativo ou suspenso.' });
      }
      const vinculo = (
        await pool.query('SELECT * FROM public.basesys_cliente_vinculos WHERE id = $1 AND cliente_id = $2', [
          vinculoId,
          clienteId,
        ])
      ).rows[0];
      if (!vinculo) return enviar(res, 404, { erro: 'Vínculo não encontrado.' });

      const sync = await sincronizarStatusVinculo(
        vinculo,
        novoStatus,
        String(req.headers['x-idempotency-key'] || '') || null,
        admin,
      );
      if (!sync.ok) {
        const httpErr = sync.status === 422 || sync.status === 403 ? sync.status : 502;
        return enviar(res, httpErr, {
          erro: `Falha ao confirmar operação no ${vinculo.sistema}: ${sync.erro}`,
          sync_estado: sync.estado,
          ...(sync.codigo ? { codigo: sync.codigo } : {}),
        });
      }
      await registrarAuditoria(admin, 'vinculo.status', 'basesys_cliente_vinculos', vinculoId, vinculo.sistema, {
        cliente_id: clienteId,
        sistema: vinculo.sistema,
        externo_id: vinculo.externo_id,
        status: novoStatus,
      });
      return enviar(res, 200, { vinculo: sync.vinculo });
    }

    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/vinculos\/([0-9a-f-]+)\/reprocessar$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canManageEmpresas');
      const [, clienteId, vinculoId] = m;
      const corpo = await lerJson(req);
      const vinculo = (
        await pool.query('SELECT * FROM public.basesys_cliente_vinculos WHERE id = $1 AND cliente_id = $2', [
          vinculoId,
          clienteId,
        ])
      ).rows[0];
      if (!vinculo) return enviar(res, 404, { erro: 'Vínculo não encontrado.' });

      let alvoStatus = corpo.status ? String(corpo.status).trim().toLowerCase() : '';
      if (!['ativo', 'suspenso'].includes(alvoStatus)) {
        const ass = (
          await pool.query(
            'SELECT status FROM public.basesys_assinaturas WHERE sistema = $1 AND cliente_externo_id = $2 ORDER BY atualizado_em DESC LIMIT 1',
            [vinculo.sistema, vinculo.externo_id],
          )
        ).rows[0];
        alvoStatus = ass?.status === 'ativa' ? 'ativo' : ass?.status === 'suspensa' || ass?.status === 'cancelada' ? 'suspenso' : vinculo.status;
      }

      const sync = await sincronizarStatusVinculo(
        vinculo,
        alvoStatus,
        String(req.headers['x-idempotency-key'] || '') || `reprocessar.${vinculo.id}.${alvoStatus}`,
        admin,
      );
      if (!sync.ok) {
        return enviar(res, 502, {
          erro: `Falha ao reprocessar sincronização: ${sync.erro}`,
          sync_estado: sync.estado,
        });
      }
      await registrarAuditoria(admin, 'vinculo.reprocessar_sync', 'basesys_cliente_vinculos', vinculoId, vinculo.sistema, {
        cliente_id: clienteId,
        externo_id: vinculo.externo_id,
        status: alvoStatus,
        cached: sync.cached,
      });
      return enviar(res, 200, { ok: true, vinculo: sync.vinculo, cached: sync.cached });
    }

    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/vinculos\/([0-9a-f-]+)$/i);
    if (m && req.method === 'DELETE') {
      exigirPermissao(admin, 'canManageEmpresas');
      const [, clienteId, vinculoId] = m;
      const del = (
        await pool.query(
          'DELETE FROM public.basesys_cliente_vinculos WHERE id = $1 AND cliente_id = $2 RETURNING *',
          [vinculoId, clienteId],
        )
      ).rows[0];
      if (!del) return enviar(res, 404, { erro: 'Vínculo não encontrado.' });
      await registrarAuditoria(admin, 'cliente.desvincular', 'basesys_cliente_vinculos', vinculoId, del.sistema, {
        cliente_id: clienteId,
        sistema: del.sistema,
        externo_id: del.externo_id,
      });
      return enviar(res, 200, { ok: true, vinculo: del });
    }

    // Sistemas
    if (caminho === '/api/basesys-admin/sistemas' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const sistemas = (await pool.query('SELECT * FROM public.basesys_sistemas ORDER BY criado_em')).rows;
      return enviar(res, 200, { sistemas });
    }

    if (caminho === '/api/basesys-admin/sistemas' && req.method === 'POST') {
      exigirPermissao(admin, 'canManageSistemas');
      const corpo = await lerJson(req);
      const codigo = String(corpo.codigo || '').trim().toLowerCase();
      const nome = String(corpo.nome || '').trim();
      if (!/^[a-z0-9_-]{2,40}$/.test(codigo)) {
        return enviar(res, 422, { erro: 'Código do sistema inválido (2-40 chars: letras, números, _ ou -).' });
      }
      if (nome.length < 2) {
        return enviar(res, 422, { erro: 'Informe o nome do sistema (mínimo 2 caracteres).' });
      }
      const s = (
        await pool.query(
          `INSERT INTO public.basesys_sistemas (codigo, nome, segmento, api_url, descricao)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [
            codigo,
            nome,
            corpo.segmento || 'geral',
            corpo.api_url || corpo.api_base_url || null,
            corpo.descricao || null,
          ],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'sistema.criar', 'basesys_sistemas', s.codigo, s.codigo, { nome: s.nome });
      return enviar(res, 201, { sistema: s });
    }

    // Planos
    if (caminho === '/api/basesys-admin/planos' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const sistema = url.searchParams.get('sistema');
      const q = sistema
        ? await pool.query('SELECT * FROM public.basesys_planos WHERE sistema = $1 ORDER BY ordem, valor_mensal', [sistema])
        : await pool.query('SELECT * FROM public.basesys_planos ORDER BY sistema, ordem, valor_mensal');
      return enviar(res, 200, { planos: q.rows });
    }

    if (caminho === '/api/basesys-admin/planos' && req.method === 'POST') {
      exigirPermissao(admin, 'canManagePlanos');
      const corpo = await lerJson(req);
      const sistema = String(corpo.sistema || '').trim();
      const codigo = String(corpo.codigo || '').trim();
      const nome = String(corpo.nome || '').trim();
      if (!sistema) return enviar(res, 422, { erro: 'Informe o sistema do plano.' });
      if (!codigo) return enviar(res, 422, { erro: 'Informe o código do plano.' });
      if (nome.length < 2) return enviar(res, 422, { erro: 'Informe o nome do plano (mínimo 2 caracteres).' });
      const valorMensal = validarValorNaoNegativo(corpo.valor_mensal, 'Valor mensal', true);
      const valorAnual = validarValorNaoNegativo(corpo.valor_anual, 'Valor anual', false);
      const maxUsuarios =
        corpo.max_usuarios !== undefined && corpo.max_usuarios !== null && String(corpo.max_usuarios).trim() !== ''
          ? Number.parseInt(String(corpo.max_usuarios), 10)
          : null;
      if (maxUsuarios !== null && (!Number.isInteger(maxUsuarios) || maxUsuarios <= 0)) {
        return enviar(res, 422, { erro: 'max_usuarios deve ser um inteiro positivo.' });
      }
      const modulosSlugs = corpo.modulos_slugs !== undefined ? normalizarModulosSlugs(corpo.modulos_slugs) : [];
      const limites = corpo.limites && typeof corpo.limites === 'object' ? corpo.limites : {};
      const recursos = corpo.recursos !== undefined ? String(corpo.recursos || '') : null;
      const ordem = corpo.ordem !== undefined && corpo.ordem !== null && String(corpo.ordem).trim() !== ''
        ? Number(corpo.ordem)
        : 0;
      if (!Number.isFinite(ordem)) return enviar(res, 422, { erro: 'Ordem inválida.' });
      let p;
      try {
        p = (
          await pool.query(
            `INSERT INTO public.basesys_planos (sistema, codigo, nome, descricao, valor_mensal, valor_anual, destaque, ativo, ordem, max_usuarios, recursos, limites, modulos_slugs)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::text[]) RETURNING *`,
            [
              sistema,
              codigo,
              nome,
              corpo.descricao || null,
              valorMensal,
              valorAnual,
              Boolean(corpo.destaque),
              corpo.ativo !== false,
              ordem,
              maxUsuarios,
              recursos,
              JSON.stringify(limites),
              modulosSlugs,
            ],
          )
        ).rows[0];
      } catch (err) {
        if (err?.code !== '42703') throw err;
        p = (
          await pool.query(
            `INSERT INTO public.basesys_planos (sistema, codigo, nome, descricao, valor_mensal, valor_anual, destaque, ativo, ordem)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [sistema, codigo, nome, corpo.descricao || null, valorMensal, valorAnual, Boolean(corpo.destaque), corpo.ativo !== false, ordem],
          )
        ).rows[0];
      }
      await registrarAuditoria(admin, 'plano.criar', 'basesys_planos', p.id, p.sistema, { codigo: p.codigo, valor_mensal: p.valor_mensal, modulos_slugs: modulosSlugs, max_usuarios: maxUsuarios });
      return enviar(res, 201, { plano: p });
    }

    m = caminho.match(/^\/api\/basesys-admin\/planos\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManagePlanos');
      const id = m[1];
      const corpo = await lerJson(req);
      const campos = ['nome', 'descricao', 'valor_mensal', 'valor_anual', 'destaque', 'ativo', 'ordem', 'max_usuarios', 'recursos', 'limites', 'modulos_slugs'];
      const sets = [];
      const vals = [id];
      for (const c of campos) {
        if (corpo[c] !== undefined) {
          let v = corpo[c];
          if (c === 'nome') {
            v = String(v || '').trim();
            if (v.length < 2) return enviar(res, 422, { erro: 'Informe o nome do plano (mínimo 2 caracteres).' });
          } else if (c === 'valor_mensal') {
            v = validarValorNaoNegativo(v, 'Valor mensal', true);
          } else if (c === 'valor_anual') {
            v = validarValorNaoNegativo(v, 'Valor anual', false);
          } else if (c === 'ordem') {
            v = Number(v);
            if (!Number.isFinite(v)) return enviar(res, 422, { erro: 'Ordem inválida.' });
          } else if (c === 'max_usuarios') {
            if (v === null || String(v).trim() === '') v = null;
            else {
              v = Number.parseInt(String(v), 10);
              if (!Number.isInteger(v) || v <= 0) return enviar(res, 422, { erro: 'max_usuarios deve ser um inteiro positivo.' });
            }
          } else if (c === 'limites') {
            v = JSON.stringify(v && typeof v === 'object' ? v : {});
          } else if (c === 'modulos_slugs') {
            v = v === null ? [] : normalizarModulosSlugs(v);
          }
          vals.push(v);
          const cast = c === 'limites' ? '::jsonb' : c === 'modulos_slugs' ? '::text[]' : '';
          sets.push(`${c} = $${vals.length}${cast}`);
        }
      }
      if (!sets.length) return enviar(res, 400, { erro: 'Nenhum campo para atualizar.' });
      const p = (await pool.query(`UPDATE public.basesys_planos SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals)).rows[0];
      if (!p) return enviar(res, 404, { erro: 'Plano não encontrado.' });
      await registrarAuditoria(admin, 'plano.editar', 'basesys_planos', id, p.sistema, corpo);
      return enviar(res, 200, { plano: p });
    }

    if (m && req.method === 'DELETE') {
      exigirPermissao(admin, 'canManagePlanos');
      const id = m[1];
      const deps = (
        await pool.query('SELECT count(*)::int AS n FROM public.basesys_assinaturas WHERE plano_id = $1', [id])
      ).rows[0]?.n || 0;
      if (deps > 0) {
        const pSoft = (
          await pool.query('UPDATE public.basesys_planos SET ativo = false WHERE id = $1 RETURNING *', [id])
        ).rows[0];
        if (!pSoft) return enviar(res, 404, { erro: 'Plano não encontrado.' });
        await registrarAuditoria(admin, 'plano.desativar_logico', 'basesys_planos', id, pSoft.sistema, {
          motivo: 'possui_assinaturas_vinculadas',
          assinaturas_dependentes: deps,
        });
        return enviar(res, 200, { ok: true, desativado_logicamente: true, plano: pSoft });
      }
      const p = (await pool.query('DELETE FROM public.basesys_planos WHERE id = $1 RETURNING *', [id])).rows[0];
      if (!p) return enviar(res, 404, { erro: 'Plano não encontrado.' });
      await registrarAuditoria(admin, 'plano.excluir', 'basesys_planos', id, p.sistema, { codigo: p.codigo });
      return enviar(res, 200, { ok: true });
    }

    // Métricas centrais reais (sem depender do legado /api/admin/stats do NexaERP)
    if (caminho === '/api/basesys-admin/stats' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const fmtBRL = (v) =>
        (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString('pt-BR', {
          style: 'currency',
          currency: 'BRL',
          minimumFractionDigits: 2,
        });
      const [cliRes, vincRes, assRes, planoDistRes, fatRes] = await Promise.all([
        pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE ativo = true)::int AS ativos FROM public.basesys_clientes'),
        pool.query("SELECT sistema, status, count(*)::int AS n FROM public.basesys_cliente_vinculos GROUP BY sistema, status"),
        pool.query("SELECT status, count(*)::int AS n FROM public.basesys_assinaturas GROUP BY status"),
        pool.query(`
          SELECT p.nome, count(a.id)::int AS quantidade
            FROM public.basesys_assinaturas a
            JOIN public.basesys_planos p ON p.id = a.plano_id
           WHERE a.status IN ('ativa', 'pendente')
           GROUP BY p.nome
           ORDER BY quantidade DESC, p.nome ASC
        `),
        admin.capabilities.canViewFinanceiro
          ? pool.query(`
              SELECT
                count(*) FILTER (WHERE status = 'pendente')::int AS abertas,
                count(*) FILTER (WHERE status = 'vencida')::int AS vencidas,
                count(*) FILTER (WHERE status = 'pago')::int AS pagas,
                COALESCE(sum(valor) FILTER (WHERE status = 'pago'), 0)::numeric(14,2) AS receita_total
              FROM public.basesys_faturas
            `)
          : Promise.resolve({ rows: [{ abertas: 0, vencidas: 0, pagas: 0, receita_total: 0 }] }),
      ]);
      const assByStatus = Object.fromEntries(assRes.rows.map((r) => [r.status, r.n]));
      let mrr = 0;
      if (admin.capabilities.canViewFinanceiro) {
        const mrrRow = (
          await pool.query(`
            SELECT COALESCE(sum(
              COALESCE(
                a.valor_mensal,
                CASE
                  WHEN a.ciclo_cobranca = 'anual' AND a.valor_contratado IS NOT NULL
                    THEN ROUND(a.valor_contratado / 12.0, 2)
                  ELSE p.valor_mensal
                END
              )
            ), 0)::numeric(14,2) AS mrr
              FROM public.basesys_assinaturas a
              JOIN public.basesys_planos p ON p.id = a.plano_id
             WHERE a.status = 'ativa'
          `)
        ).rows[0];
        mrr = Number(mrrRow?.mrr || 0);
      }
      const nexaAtivas = vincRes.rows.filter((r) => r.sistema === 'nexaerp' && r.status === 'ativo').reduce((s, r) => s + r.n, 0);
      const nexaSuspensas = vincRes.rows.filter((r) => r.sistema === 'nexaerp' && r.status === 'suspenso').reduce((s, r) => s + r.n, 0);
      const nexaTotal = vincRes.rows.filter((r) => r.sistema === 'nexaerp').reduce((s, r) => s + r.n, 0);
      const fat = fatRes.rows[0] || { abertas: 0, vencidas: 0, pagas: 0, receita_total: 0 };
      const empresasAtivasCount = nexaAtivas || cliRes.rows[0]?.ativos || 0;
      const ticketMedio =
        admin.capabilities.canViewFinanceiro && empresasAtivasCount > 0
          ? Math.round((mrr / empresasAtivasCount) * 100) / 100
          : 0;
      const inadimplencia = admin.capabilities.canViewFinanceiro
        ? Number(fat.vencidas || 0) + Number(nexaSuspensas || 0)
        : 0;
      return enviar(res, 200, {
        totalEmpresas: cliRes.rows[0]?.total || 0,
        empresasAtivas: empresasAtivasCount,
        empresasSuspensas: nexaSuspensas,
        empresasPendentes: assByStatus.pendente || 0,
        empresasBloqueadas: nexaSuspensas,
        nexaerpTotal: nexaTotal,
        assinaturasAtivas: assByStatus.ativa || 0,
        assinaturasCanceladas: assByStatus.cancelada || 0,
        mrr,
        mrrFormatted: fmtBRL(mrr),
        ticketMedio,
        ticketMedioFormatted: fmtBRL(ticketMedio),
        inadimplencia,
        receitaMensal: mrr,
        receitaTotal: Number(fat.receita_total || 0),
        faturasAbertas: fat.abertas || 0,
        faturasVencidas: fat.vencidas || 0,
        faturasPagas: fat.pagas || 0,
        planoDistribuicao: planoDistRes.rows.map((r) => ({
          nome: r.nome,
          quantidade: Number(r.quantidade || 0),
        })),
        vinculosPorSistema: vincRes.rows,
      });
    }

    // Catálogo oficial de módulos gerido pela BaseSys
    if (caminho === '/api/basesys-admin/modulos-catalogo' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      return enviar(res, 200, { modulos: CATALOGO_MODULOS_NEXAERP });
    }

    // Assinaturas
    if (caminho === '/api/basesys-admin/assinaturas' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewFinanceiro');
      const filtroSistema = url.searchParams.get('sistema');
      const filtroExt = url.searchParams.get('cliente_externo_id');
      const filtroCliente = url.searchParams.get('cliente_id');
      const wheres = [];
      const vals = [];
      if (filtroSistema) {
        vals.push(String(filtroSistema).trim().toLowerCase());
        wheres.push(`a.sistema = $${vals.length}`);
      }
      if (filtroExt) {
        vals.push(String(filtroExt).trim());
        wheres.push(`a.cliente_externo_id = $${vals.length}`);
      }
      if (filtroCliente) {
        vals.push(String(filtroCliente).trim());
        wheres.push(`a.cliente_id = $${vals.length}`);
      }
      const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
      const rows = (
        await pool.query(
          `SELECT a.*, p.codigo AS plano_codigo, p.nome AS plano_nome, p.valor_mensal AS plano_valor_mensal, p.valor_anual AS plano_valor_anual
             FROM public.basesys_assinaturas a
             JOIN public.basesys_planos p ON p.id = a.plano_id
             ${whereSql}
            ORDER BY a.criado_em DESC`,
          vals,
        )
      ).rows;
      return enviar(res, 200, { assinaturas: rows });
    }

    if (caminho === '/api/basesys-admin/assinaturas' && req.method === 'POST') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const corpo = await lerJson(req);
      const sis = String(corpo.sistema || corpo.sistema_codigo || '').trim().toLowerCase();
      const planoId = String(corpo.plano_id || '').trim();
      const clienteNome = String(corpo.cliente_nome || '').trim();
      const clienteEmail = String(corpo.cliente_email || '').trim().toLowerCase();
      const status = corpo.status !== undefined ? String(corpo.status).trim().toLowerCase() : 'ativa';
      const ciclo = corpo.ciclo_cobranca !== undefined ? String(corpo.ciclo_cobranca).trim().toLowerCase() : 'mensal';
      const extId = String(corpo.cliente_externo_id ?? corpo.produto_entidade_id ?? '').trim();
      const clienteId = corpo.cliente_id && ehUuidValido(corpo.cliente_id) ? String(corpo.cliente_id).trim() : null;
      if (!sis) return enviar(res, 422, { erro: 'Informe o sistema da assinatura.' });
      if (!ehUuidValido(planoId)) return enviar(res, 422, { erro: 'Informe um plano_id válido.' });
      if (clienteNome.length < 2) return enviar(res, 422, { erro: 'Informe o nome do cliente (mínimo 2 caracteres).' });
      if (!ehEmailValido(clienteEmail)) return enviar(res, 422, { erro: 'Informe um e-mail de cliente válido.' });
      if (!['ativa', 'pendente', 'suspensa', 'cancelada'].includes(status)) {
        return enviar(res, 422, { erro: 'Status de assinatura inválido.' });
      }
      if (!['mensal', 'anual'].includes(ciclo)) {
        return enviar(res, 422, { erro: 'ciclo_cobranca inválido. Use mensal ou anual.' });
      }
      const proximoVencimento = validarDataOuNula(corpo.proximo_vencimento, 'Próximo vencimento');
      const modulosSlugs = corpo.modulos_slugs !== undefined ? normalizarModulosSlugs(corpo.modulos_slugs) : null;
      const plano = (
        await pool.query('SELECT * FROM public.basesys_planos WHERE id = $1', [planoId])
      ).rows[0];
      if (!plano) return enviar(res, 404, { erro: 'Plano não encontrado.' });
      if (plano.sistema !== sis) {
        return enviar(res, 422, { erro: 'O plano informado não pertence ao sistema desta assinatura.' });
      }
      const valorContratado =
        corpo.valor_contratado !== undefined
          ? validarValorNaoNegativo(corpo.valor_contratado, 'Valor contratado', false)
          : ciclo === 'anual'
            ? (plano.valor_anual !== null && plano.valor_anual !== undefined ? Number(plano.valor_anual) : null)
            : Number(plano.valor_mensal);
      const valorMensal =
        corpo.valor_mensal !== undefined
          ? validarValorNaoNegativo(corpo.valor_mensal, 'Valor mensal', false)
          : ciclo === 'anual' && valorContratado !== null
            ? Math.round((valorContratado / 12) * 100) / 100
            : Number(plano.valor_mensal);

      let a;
      try {
        a = (
          await pool.query(
            `INSERT INTO public.basesys_assinaturas
              (cliente_id, sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites, proximo_vencimento, sync_estado)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::text[], $13::jsonb, $14, 'sincronizado')
             RETURNING *`,
            [
              clienteId,
              sis,
              planoId,
              extId,
              clienteNome,
              corpo.cliente_documento || null,
              clienteEmail,
              status,
              ciclo,
              valorMensal,
              valorContratado,
              modulosSlugs ?? (Array.isArray(plano.modulos_slugs) && plano.modulos_slugs.length ? plano.modulos_slugs : null),
              JSON.stringify(corpo.limites && typeof corpo.limites === 'object' ? corpo.limites : plano.limites || {}),
              proximoVencimento,
            ],
          )
        ).rows[0];
      } catch (err) {
        if (err?.code !== '42703') throw err;
        a = (
          await pool.query(
            `INSERT INTO public.basesys_assinaturas (sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, proximo_vencimento)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
            [sis, planoId, extId, clienteNome, corpo.cliente_documento || null, clienteEmail, status, proximoVencimento],
          )
        ).rows[0];
      }
      await registrarAuditoria(admin, 'assinatura.criar', 'basesys_assinaturas', a.id, a.sistema, { cliente: a.cliente_nome, cliente_id: clienteId, ciclo_cobranca: ciclo });
      return enviar(res, 201, { assinatura: a });
    }

    m = caminho.match(/^\/api\/basesys-admin\/assinaturas\/([0-9a-f-]+)\/reprocessar-sync$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const id = m[1];
      const atual = (
        await pool.query(
          `SELECT a.*, p.codigo AS plano_codigo, p.valor_mensal AS plano_valor_mensal, p.valor_anual AS plano_valor_anual
             FROM public.basesys_assinaturas a
             JOIN public.basesys_planos p ON p.id = a.plano_id
            WHERE a.id = $1`,
          [id],
        )
      ).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Assinatura não encontrada.' });
      if (atual.sistema !== 'nexaerp' || !atual.cliente_externo_id) {
        return enviar(res, 422, { erro: 'Reprocessamento disponível apenas para assinaturas vinculadas ao NexaERP.' });
      }
      const idempotencyKey =
        String(req.headers['x-idempotency-key'] || '').trim() ||
        atual.ultima_idempotency_key ||
        gerarIdempotencyKeyBaseSys('bs-resync');
      const logPrev = (
        await pool.query(
          `SELECT operacao, payload FROM public.basesys_integracao_logs
            WHERE sistema = 'nexaerp' AND idempotency_key = $1
            ORDER BY criado_em DESC LIMIT 1`,
          [idempotencyKey],
        )
      ).rows[0];

      let syncRes;
      if (logPrev && String(logPrev.operacao).includes('.status.')) {
        syncRes = await chamarNexaBaseSys({
          pool,
          baseUrl: NEXAERP_API_URL,
          apiKey: NEXAERP_BASESYS_KEY,
          actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
          admin,
          method: 'PATCH',
          path: `/api/basesys/empresas/${encodeURIComponent(atual.cliente_externo_id)}/status`,
          body: logPrev.payload || {},
          targetEmpresaId: atual.cliente_externo_id,
          idempotencyKey,
          operacao: logPrev.operacao,
          fetchImpl: _fetchImpl,
        });
      } else {
        const entBody =
          logPrev && String(logPrev.operacao).includes('.entitlements.')
            ? logPrev.payload || {}
            : {
                planoCodigo: atual.plano_codigo,
                cicloCobranca: atual.ciclo_cobranca || 'mensal',
                ...(atual.valor_mensal !== null && atual.valor_mensal !== undefined ? { valorMensal: Number(atual.valor_mensal) } : {}),
                ...(atual.valor_contratado !== null && atual.valor_contratado !== undefined ? { valorContratado: Number(atual.valor_contratado) } : {}),
                ...(Array.isArray(atual.modulos_slugs) && atual.modulos_slugs.length ? { modulosSlugs: atual.modulos_slugs } : {}),
                ...(atual.proximo_vencimento ? { proximaCobranca: String(atual.proximo_vencimento).slice(0, 10) } : {}),
              };
        syncRes = await chamarNexaBaseSys({
          pool,
          baseUrl: NEXAERP_API_URL,
          apiKey: NEXAERP_BASESYS_KEY,
          actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
          admin,
          method: 'PATCH',
          path: `/api/basesys/empresas/${encodeURIComponent(atual.cliente_externo_id)}/entitlements`,
          body: entBody,
          targetEmpresaId: atual.cliente_externo_id,
          idempotencyKey,
          operacao: `assinatura.entitlements.${atual.cliente_externo_id}`,
          fetchImpl: _fetchImpl,
        });
      }
      if (!syncRes.ok) {
        await pool
          .query(
            `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
            [id, String(syncRes.data?.erro || `HTTP ${syncRes.status}`).slice(0, 500), idempotencyKey],
          )
          .catch(() => null);
        return enviar(res, syncRes.status || 502, {
          erro: `Falha ao reprocessar sincronização no NexaERP: ${syncRes.data?.erro || syncRes.status}`,
          sync_estado: 'pendente_sync',
          idempotency_key: idempotencyKey,
        });
      }
      const upd = (
        await pool.query(
          `UPDATE public.basesys_assinaturas SET sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), atualizado_em = NOW() WHERE id = $1 RETURNING *`,
          [id],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'assinatura.reprocessar_sync', 'basesys_assinaturas', id, 'nexaerp', {
        idempotency_key: idempotencyKey,
        idempotente: Boolean(syncRes.data?.idempotente),
      });
      return enviar(res, 200, { ok: true, assinatura: upd, nexa: syncRes.data, idempotente: Boolean(syncRes.data?.idempotente) });
    }

    m = caminho.match(/^\/api\/basesys-admin\/assinaturas\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const id = m[1];
      const corpo = await lerJson(req);
      const atual = (
        await pool.query(
          `SELECT a.*, p.codigo AS plano_codigo, p.valor_mensal AS plano_valor_mensal, p.valor_anual AS plano_valor_anual
             FROM public.basesys_assinaturas a
             JOIN public.basesys_planos p ON p.id = a.plano_id
            WHERE a.id = $1`,
          [id],
        )
      ).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Assinatura não encontrada.' });

      const temStatus = Object.prototype.hasOwnProperty.call(corpo, 'status') && corpo.status !== undefined;
      const temPlano = Object.prototype.hasOwnProperty.call(corpo, 'plano_id') && corpo.plano_id !== undefined;
      const temCiclo = Object.prototype.hasOwnProperty.call(corpo, 'ciclo_cobranca') && corpo.ciclo_cobranca !== undefined;
      const temVenc = Object.prototype.hasOwnProperty.call(corpo, 'proximo_vencimento') && corpo.proximo_vencimento !== undefined;
      const temValorMensal = Object.prototype.hasOwnProperty.call(corpo, 'valor_mensal') && corpo.valor_mensal !== undefined;
      const temValorContratado = Object.prototype.hasOwnProperty.call(corpo, 'valor_contratado') && corpo.valor_contratado !== undefined;
      const temModulos = Object.prototype.hasOwnProperty.call(corpo, 'modulos_slugs') && corpo.modulos_slugs !== undefined;
      const temLimites = Object.prototype.hasOwnProperty.call(corpo, 'limites') && corpo.limites !== undefined;
      const temExpLic = Object.prototype.hasOwnProperty.call(corpo, 'data_expiracao_licenca') && corpo.data_expiracao_licenca !== undefined;

      if (!temStatus && !temPlano && !temCiclo && !temVenc && !temValorMensal && !temValorContratado && !temModulos && !temLimites && !temExpLic) {
        return enviar(res, 400, { erro: 'Nenhum campo válido para atualizar.' });
      }

      const sets = [];
      const vals = [id];
      let novoStatus = null;
      let novoPlano = null;
      let novoCiclo = atual.ciclo_cobranca || 'mensal';
      let novoVenc = null;
      let novoValorMensal = null;
      let novoValorContratado = null;
      let novosModulos = null;
      let novaExpLic = null;

      if (temStatus) {
        novoStatus = String(corpo.status || '').trim().toLowerCase();
        if (!['ativa', 'pendente', 'suspensa', 'cancelada'].includes(novoStatus)) {
          return enviar(res, 422, { erro: 'Status de assinatura inválido.' });
        }
        vals.push(novoStatus);
        sets.push(`status = $${vals.length}`);
      }

      if (temPlano) {
        const novoPlanoId = String(corpo.plano_id || '').trim();
        if (!ehUuidValido(novoPlanoId)) return enviar(res, 422, { erro: 'Informe um plano_id válido.' });
        novoPlano = (
          await pool.query('SELECT * FROM public.basesys_planos WHERE id = $1', [novoPlanoId])
        ).rows[0];
        if (!novoPlano) return enviar(res, 404, { erro: 'Plano não encontrado.' });
        if (novoPlano.sistema !== atual.sistema) {
          return enviar(res, 422, { erro: 'O plano informado não pertence ao sistema desta assinatura.' });
        }
        vals.push(novoPlanoId);
        sets.push(`plano_id = $${vals.length}`);
      }

      if (temCiclo) {
        novoCiclo = String(corpo.ciclo_cobranca || '').trim().toLowerCase();
        if (!['mensal', 'anual'].includes(novoCiclo)) {
          return enviar(res, 422, { erro: 'ciclo_cobranca inválido. Use mensal ou anual.' });
        }
        vals.push(novoCiclo);
        sets.push(`ciclo_cobranca = $${vals.length}`);
      }

      if (temVenc) {
        novoVenc = validarDataOuNula(corpo.proximo_vencimento, 'Próximo vencimento');
        vals.push(novoVenc);
        sets.push(`proximo_vencimento = $${vals.length}`);
      }

      if (temValorMensal) {
        novoValorMensal = validarValorNaoNegativo(corpo.valor_mensal, 'Valor mensal', false);
        vals.push(novoValorMensal);
        sets.push(`valor_mensal = $${vals.length}`);
      }

      if (temValorContratado) {
        novoValorContratado = validarValorNaoNegativo(corpo.valor_contratado, 'Valor contratado', false);
        vals.push(novoValorContratado);
        sets.push(`valor_contratado = $${vals.length}`);
      }

      if (temModulos) {
        novosModulos = corpo.modulos_slugs === null ? null : normalizarModulosSlugs(corpo.modulos_slugs);
        vals.push(novosModulos);
        sets.push(`modulos_slugs = $${vals.length}::text[]`);
      }

      if (temLimites) {
        vals.push(JSON.stringify(corpo.limites && typeof corpo.limites === 'object' ? corpo.limites : {}));
        sets.push(`limites = $${vals.length}::jsonb`);
      }

      if (temExpLic) {
        novaExpLic = validarDataOuNula(corpo.data_expiracao_licenca, 'Data de expiração da licença');
      }

      const baseIdemKey = String(req.headers['x-idempotency-key'] || '').trim() || gerarIdempotencyKeyBaseSys('bs-ass');
      let nexaResult = null;

      // Sincronização obrigatória com o produto ANTES de confirmar estado na BaseSys
      const precisaStatusSync =
        temStatus &&
        novoStatus !== atual.status &&
        ['ativa', 'suspensa', 'cancelada'].includes(novoStatus) &&
        atual.cliente_externo_id;

      if (precisaStatusSync) {
        const novoStatusVinculo = novoStatus === 'ativa' ? 'ativo' : novoStatus === 'cancelada' ? 'cancelado' : 'suspenso';
        const vinculo = (
          await pool.query(
            'SELECT * FROM public.basesys_cliente_vinculos WHERE sistema = $1 AND externo_id = $2 LIMIT 1',
            [atual.sistema, String(atual.cliente_externo_id)],
          )
        ).rows[0];

        if (vinculo) {
          const sync = await sincronizarStatusVinculo(vinculo, novoStatusVinculo, `${baseIdemKey}-st`, admin, {
            motivo: corpo.motivo || `Alteração contratual para ${novoStatus} via BaseSys Central`,
            origemDecisao: 'basesys_admin',
            ...(novoVenc ? { proximaCobranca: String(novoVenc).slice(0, 10) } : {}),
            ...(corpo.plano_id_reativacao ? { planoIdReativacao: corpo.plano_id_reativacao } : {}),
          });
          if (!sync.ok) {
            await pool
              .query(
                `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
                [id, sync.erro, sync.idempotency_key || `${baseIdemKey}-st`],
              )
              .catch(() => null);
            const httpErr = [400, 403, 404, 409, 422, 504].includes(sync.status) ? sync.status : 502;
            return enviar(res, httpErr, {
              erro: `Falha ao confirmar status no ${atual.sistema}: ${sync.erro}`,
              sync_estado: 'pendente_sync',
              idempotency_key: sync.idempotency_key || `${baseIdemKey}-st`,
              reprocessavel: true,
            });
          }
          nexaResult = sync.nexa || sync;
        } else if (atual.sistema === 'tramite') {
          const statusTramite = mapearStatusTramiteBaseSys(novoStatus);
          const r = await chamarTramiteBaseSys({
            pool,
            baseUrl: TRAMITE_API_URL,
            apiKey: TRAMITE_BASESYS_KEY,
            actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
            admin,
            method: 'PATCH',
            path: `/api/basesys/escritorios/${encodeURIComponent(atual.cliente_externo_id)}/status`,
            body: {
              status: statusTramite,
              motivo: String(corpo.motivo || `Alteração contratual para ${novoStatus} via BaseSys Central`).slice(0, 500),
              origemDecisao: 'basesys_admin',
            },
            targetEscritorioId: String(atual.cliente_externo_id),
            idempotencyKey: `${baseIdemKey}-st`,
            operacao: `assinatura.status.${atual.cliente_externo_id}`,
            fetchImpl: _fetchImpl,
          });
          if (!r.ok) {
            await pool
              .query(
                `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
                [id, String(r.data?.erro || `HTTP ${r.status}`).slice(0, 500), r.idempotencyKey || `${baseIdemKey}-st`],
              )
              .catch(() => null);
            const httpErr = [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502;
            return enviar(res, httpErr, {
              erro: `Falha ao sincronizar status no Trâmite: ${r.data?.erro || r.status}`,
              sync_estado: 'pendente_sync',
              idempotency_key: r.idempotencyKey || `${baseIdemKey}-st`,
              reprocessavel: true,
            });
          }
        } else if (atual.sistema === 'nexaerp') {
          const statusPayload = {
            status: mapearStatusNexaBaseSys(novoStatus),
            motivo: String(corpo.motivo || `Alteração contratual para ${novoStatus} via BaseSys Central`).slice(0, 500),
            origemDecisao: 'basesys_admin',
            ...(novoVenc ? { proximaCobranca: String(novoVenc).slice(0, 10) } : {}),
            ...(corpo.plano_id_reativacao ? { planoIdReativacao: corpo.plano_id_reativacao } : {}),
          };
          const r = await chamarNexaBaseSys({
            pool,
            baseUrl: NEXAERP_API_URL,
            apiKey: NEXAERP_BASESYS_KEY,
            actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
            admin,
            method: 'PATCH',
            path: `/api/basesys/empresas/${encodeURIComponent(atual.cliente_externo_id)}/status`,
            body: statusPayload,
            targetEmpresaId: atual.cliente_externo_id,
            idempotencyKey: `${baseIdemKey}-st`,
            operacao: `assinatura.status.${atual.cliente_externo_id}`,
            fetchImpl: _fetchImpl,
          });
          if (!r.ok) {
            await pool
              .query(
                `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
                [id, String(r.data?.erro || `HTTP ${r.status}`).slice(0, 500), r.idempotencyKey || `${baseIdemKey}-st`],
              )
              .catch(() => null);
            const httpErr = [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502;
            return enviar(res, httpErr, {
              erro: `Falha ao confirmar status no NexaERP: ${r.data?.erro || r.status}`,
              sync_estado: 'pendente_sync',
              idempotency_key: r.idempotencyKey || `${baseIdemKey}-st`,
              reprocessavel: true,
            });
          }
          nexaResult = r.data;
        }
      }

      const precisaEntitlementsSync =
        (atual.sistema === 'nexaerp' || atual.sistema === 'tramite') &&
        Boolean(atual.cliente_externo_id) &&
        (temPlano || temCiclo || temValorMensal || temValorContratado || temModulos || temLimites || temVenc || temExpLic) &&
        (novoStatus || atual.status) !== 'cancelada';

      if (precisaEntitlementsSync && atual.sistema === 'tramite') {
        const entTramite = {
          ...(temPlano && novoPlano ? { plano_codigo: novoPlano.codigo, plano_nome: novoPlano.nome } : {}),
          ...(temCiclo ? { ciclo_cobranca: novoCiclo } : {}),
          ...(temModulos ? { modulos_ativos: novosModulos } : {}),
          ...(temLimites && corpo.limites && corpo.limites.max_usuarios !== undefined
            ? { max_usuarios: corpo.limites.max_usuarios }
            : temPlano && novoPlano?.max_usuarios
              ? { max_usuarios: novoPlano.max_usuarios }
              : {}),
          ...(temExpLic ? { licenca_expira_em: novaExpLic } : {}),
          origemDecisao: 'basesys_admin',
        };
        if (Object.keys(entTramite).length > 1) {
          const entKey = precisaStatusSync ? `${baseIdemKey}-ent` : baseIdemKey;
          const rEnt = await chamarTramiteBaseSys({
            pool,
            baseUrl: TRAMITE_API_URL,
            apiKey: TRAMITE_BASESYS_KEY,
            actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
            admin,
            method: 'PATCH',
            path: `/api/basesys/escritorios/${encodeURIComponent(atual.cliente_externo_id)}/entitlements`,
            body: entTramite,
            targetEscritorioId: String(atual.cliente_externo_id),
            idempotencyKey: entKey,
            operacao: `assinatura.entitlements.${atual.cliente_externo_id}`,
            fetchImpl: _fetchImpl,
          });
          if (!rEnt.ok) {
            await pool
              .query(
                `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
                [id, String(rEnt.data?.erro || `HTTP ${rEnt.status}`).slice(0, 500), rEnt.idempotencyKey || entKey],
              )
              .catch(() => null);
            const httpErr = [400, 403, 404, 409, 422, 504].includes(rEnt.status) ? rEnt.status : 502;
            return enviar(res, httpErr, {
              erro: `Falha ao confirmar entitlements no Trâmite: ${rEnt.data?.erro || rEnt.status}`,
              sync_estado: 'pendente_sync',
              idempotency_key: rEnt.idempotencyKey || entKey,
              reprocessavel: true,
            });
          }
          nexaResult = rEnt.data;
        }
      } else if (precisaEntitlementsSync && atual.sistema === 'nexaerp') {
        const entPayload = {
          ...(temPlano && novoPlano ? { planoCodigo: novoPlano.codigo } : {}),
          ...(temCiclo ? { cicloCobranca: novoCiclo } : {}),
          ...(temValorMensal && novoValorMensal !== null ? { valorMensal: novoValorMensal } : {}),
          ...(temValorContratado && novoValorContratado !== null ? { valorContratado: novoValorContratado } : {}),
          ...(temModulos && Array.isArray(novosModulos) ? { modulosSlugs: novosModulos } : {}),
          ...(temVenc && novoVenc ? { proximaCobranca: String(novoVenc).slice(0, 10) } : {}),
          ...(temExpLic && novaExpLic ? { dataExpiracaoLicenca: String(novaExpLic).slice(0, 10) } : {}),
        };
        if (Object.keys(entPayload).length > 0) {
          const entKey = precisaStatusSync ? `${baseIdemKey}-ent` : baseIdemKey;
          const rEnt = await chamarNexaBaseSys({
            pool,
            baseUrl: NEXAERP_API_URL,
            apiKey: NEXAERP_BASESYS_KEY,
            actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
            admin,
            method: 'PATCH',
            path: `/api/basesys/empresas/${encodeURIComponent(atual.cliente_externo_id)}/entitlements`,
            body: entPayload,
            targetEmpresaId: atual.cliente_externo_id,
            idempotencyKey: entKey,
            operacao: `assinatura.entitlements.${atual.cliente_externo_id}`,
            fetchImpl: _fetchImpl,
          });
          if (!rEnt.ok) {
            await pool
              .query(
                `UPDATE public.basesys_assinaturas SET sync_estado = 'pendente_sync', sync_erro = $2, ultima_idempotency_key = $3, atualizado_em = NOW() WHERE id = $1`,
                [id, String(rEnt.data?.erro || `HTTP ${rEnt.status}`).slice(0, 500), rEnt.idempotencyKey || entKey],
              )
              .catch(() => null);
            const httpErr = [400, 403, 404, 409, 422, 504].includes(rEnt.status) ? rEnt.status : 502;
            return enviar(res, httpErr, {
              erro: `Falha ao confirmar entitlements no NexaERP: ${rEnt.data?.erro || rEnt.status}`,
              sync_estado: 'pendente_sync',
              idempotency_key: rEnt.idempotencyKey || entKey,
              reprocessavel: true,
            });
          }
          nexaResult = rEnt.data;
        }
      }

      sets.push("sync_estado = 'sincronizado'", 'sync_erro = NULL', 'ultima_sincronizacao_em = NOW()', 'atualizado_em = now()');
      let upd;
      try {
        upd = (
          await pool.query(
            `UPDATE public.basesys_assinaturas SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
            vals,
          )
        ).rows[0];
      } catch (err) {
        if (err?.code !== '42703') throw err;
        const basicSets = sets.filter((s) => !s.startsWith('sync_') && !s.startsWith('ultima_'));
        upd = (
          await pool.query(
            `UPDATE public.basesys_assinaturas SET ${basicSets.join(', ')} WHERE id = $1 RETURNING *`,
            vals,
          )
        ).rows[0];
      }
      if (!upd) {
        return enviar(res, 500, { erro: 'Falha ao persistir atualização da assinatura.' });
      }
      await registrarAuditoria(admin, 'assinatura.atualizar', 'basesys_assinaturas', id, atual.sistema, corpo);
      return enviar(res, 200, { assinatura: upd, ...(nexaResult ? { nexa: nexaResult } : {}) });
    }

    // Rotina financeira central BaseSys (substitui FinanceiroSchedulerService legado do NexaERP)
    if (caminho === '/api/basesys-admin/financeiro/executar-rotina' && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const result = await executarRotinaFinanceiraCentral({
        pool,
        nexaApiUrl: NEXAERP_API_URL,
        nexaApiKey: NEXAERP_BASESYS_KEY,
        nexaActorSecret: NEXAERP_BASESYS_ACTOR_SECRET,
        tramiteApiUrl: TRAMITE_API_URL,
        tramiteApiKey: TRAMITE_BASESYS_KEY,
        tramiteActorSecret: TRAMITE_BASESYS_ACTOR_SECRET,
        fetchImpl: _fetchImpl,
        trigger: 'manual_admin',
        admin,
        referenciaData: corpo.referenciaData || null,
      });
      await registrarAuditoria(admin, 'financeiro.executar_rotina_central', 'basesys_assinaturas', null, 'global', {
        processadas: result.processadas,
        lembretesEnviados: result.lembretesEnviados,
        assinaturasEmCarencia: result.assinaturasEmCarencia,
        empresasBloqueadas: result.empresasBloqueadas,
        pendentesSync: result.pendentesSync,
      });
      return enviar(res, 200, result);
    }

    // Faturas centrais (enriquecidas com plano e documento reais via JOIN)
    if (caminho === '/api/basesys-admin/faturas' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewFinanceiro');
      const faturas = (
        await pool.query(`
          SELECT
            f.*,
            a.ciclo_cobranca,
            p.nome AS plano_nome,
            COALESCE(c.documento, a.cliente_documento) AS cliente_documento
          FROM public.basesys_faturas f
          LEFT JOIN public.basesys_assinaturas a ON a.id = f.assinatura_id
          LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
          LEFT JOIN public.basesys_clientes c ON c.id = a.cliente_id
          ORDER BY f.criado_em DESC
          LIMIT 200
        `)
      ).rows;
      return enviar(res, 200, { faturas });
    }

    if (caminho === '/api/basesys-admin/faturas' && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const sis = corpo.sistema || corpo.sistema_codigo || 'nexaerp';
      const metodo = String(corpo.metodo || corpo.forma_pagamento || 'pix').trim().toLowerCase();
      const clienteNome = String(corpo.cliente_nome || '').trim();
      const valor = Number(corpo.valor);
      if (clienteNome.length < 2) return enviar(res, 422, { erro: 'Informe o nome do cliente (mínimo 2 caracteres).' });
      if (!Number.isFinite(valor) || valor <= 0) return enviar(res, 422, { erro: 'Valor da fatura deve ser maior que zero.' });
      if (!['pix', 'cartao', 'boleto'].includes(metodo)) return enviar(res, 422, { erro: 'Método de pagamento inválido.' });
      const vencimento = validarDataOuNula(corpo.vencimento, 'Vencimento');
      const f = (
        await pool.query(
          `INSERT INTO public.basesys_faturas (assinatura_id, sistema, cliente_externo_id, cliente_nome, cliente_email, descricao, valor, metodo, vencimento)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            corpo.assinatura_id || null,
            sis,
            corpo.cliente_externo_id || null,
            clienteNome,
            corpo.cliente_email || null,
            corpo.descricao || null,
            valor,
            metodo,
            vencimento,
          ],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'fatura.criar', 'basesys_faturas', f.id, f.sistema, { valor: f.valor });
      return enviar(res, 201, { fatura: f });
    }

    // Usuários administrativos BaseSys
    if (caminho === '/api/basesys-admin/admins' && req.method === 'GET') {
      exigirPermissao(admin, 'canManageAdmins');
      const admins = (await pool.query('SELECT id, nome, email, nivel, ativo, criado_em FROM public.basesys_admins ORDER BY criado_em')).rows;
      return enviar(res, 200, { admins });
    }

    if (caminho === '/api/basesys-admin/admins' && req.method === 'POST') {
      exigirPermissao(admin, 'canManageAdmins');
      const corpo = await lerJson(req);
      const nome = String(corpo.nome || '').trim();
      const email = String(corpo.email || '').trim().toLowerCase();
      const nivelRaw = corpo.nivel !== undefined ? String(corpo.nivel).trim().toLowerCase() : 'suporte';
      if (nome.length < 2) return enviar(res, 422, { erro: 'Informe o nome do administrador (mínimo 2 caracteres).' });
      if (!ehEmailValido(email)) return enviar(res, 422, { erro: 'Informe um e-mail válido.' });
      if (!['superadmin', 'admin', 'financeiro', 'suporte'].includes(nivelRaw)) {
        return enviar(res, 422, { erro: 'Nível administrativo inválido.' });
      }
      if (nivelRaw === 'superadmin' && admin.nivel !== 'superadmin') {
        return enviar(res, 403, { erro: 'Apenas SuperAdmin pode criar outro SuperAdmin.' });
      }
      const nivel = nivelRaw;
      const senha = String(corpo.senha || `BaseSys@${crypto.randomBytes(4).toString('hex')}`);

      const authRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SECRET_KEY,
          Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
        },
        body: JSON.stringify({ email, password: senha, email_confirm: true, user_metadata: { nome } }),
        signal: AbortSignal.timeout(10000),
      });
      const authData = await authRes.json();
      if (!authRes.ok) return enviar(res, authRes.status, { erro: authData?.msg || authData?.message || 'Erro ao criar admin no Auth.' });

      const novo = (
        await pool.query(
          `INSERT INTO public.basesys_admins (auth_user_id, nome, email, nivel) VALUES ($1, $2, $3, $4) RETURNING id, nome, email, nivel, ativo, criado_em`,
          [authData.id, nome, email, nivel],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'admin.criar', 'basesys_admins', novo.id, null, { email, nivel });
      return enviar(res, 201, { admin: novo, senha_provisoria: corpo.senha ? undefined : senha });
    }

    m = caminho.match(/^\/api\/basesys-admin\/admins\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageAdmins');
      const alvoId = m[1];
      const corpo = await lerJson(req);

      const txRes = await executarTransacao(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('basesys_superadmin_guard'))");
        const locked = (
          await client.query(
            `SELECT id, auth_user_id, nome, email, nivel, ativo
               FROM public.basesys_admins
              WHERE id = $1 OR (nivel = 'superadmin' AND ativo = true)
              ORDER BY id
              FOR UPDATE`,
            [alvoId],
          )
        ).rows;
        const alvo = locked.find((r) => r.id === alvoId);
        if (!alvo) return { httpStatus: 404, body: { erro: 'Administrador não encontrado.' } };
        if ((alvo.nivel === 'superadmin' || corpo.nivel === 'superadmin') && admin.nivel !== 'superadmin') {
          return { httpStatus: 403, body: { erro: 'Apenas SuperAdmin pode alterar contas de SuperAdmin.' } };
        }

        const outrosSuperAtivos = locked.filter(
          (r) => r.nivel === 'superadmin' && r.ativo === true && r.id !== alvoId,
        ).length;

        const sets = [];
        const vals = [alvoId];
        if (corpo.nome !== undefined) {
          const nome = String(corpo.nome || '').trim();
          if (nome.length < 2) {
            return { httpStatus: 422, body: { erro: 'Informe o nome do administrador (mínimo 2 caracteres).' } };
          }
          vals.push(nome);
          sets.push(`nome = $${vals.length}`);
        }
        if (corpo.nivel !== undefined) {
          const nivel = String(corpo.nivel || '').trim().toLowerCase();
          if (!['superadmin', 'admin', 'financeiro', 'suporte'].includes(nivel)) {
            return { httpStatus: 422, body: { erro: 'Nível administrativo inválido.' } };
          }
          if (alvo.id === admin.id && nivel !== 'superadmin') {
            return { httpStatus: 409, body: { erro: 'Não é permitido rebaixar o próprio nível de SuperAdmin.' } };
          }
          if (alvo.nivel === 'superadmin' && alvo.ativo && nivel !== 'superadmin' && outrosSuperAtivos === 0) {
            return { httpStatus: 409, body: { erro: 'Não é possível rebaixar o último SuperAdmin ativo.' } };
          }
          vals.push(nivel);
          sets.push(`nivel = $${vals.length}`);
        }
        if (corpo.ativo !== undefined) {
          if (typeof corpo.ativo !== 'boolean') {
            return { httpStatus: 422, body: { erro: 'Campo ativo deve ser booleano.' } };
          }
          if (alvo.id === admin.id && corpo.ativo === false) {
            return { httpStatus: 409, body: { erro: 'Não é permitido desativar a própria conta administrativa.' } };
          }
          if (alvo.nivel === 'superadmin' && alvo.ativo && corpo.ativo === false && outrosSuperAtivos === 0) {
            return { httpStatus: 409, body: { erro: 'Não é possível desativar o último SuperAdmin ativo.' } };
          }
          vals.push(corpo.ativo);
          sets.push(`ativo = $${vals.length}`);
        }
        if (!sets.length) return { httpStatus: 400, body: { erro: 'Nenhum campo válido para atualizar.' } };

        const upd = (
          await client.query(
            `UPDATE public.basesys_admins SET ${sets.join(', ')} WHERE id = $1 RETURNING id, nome, email, nivel, ativo, criado_em`,
            vals,
          )
        ).rows[0];
        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, entidade, entidade_id, detalhes)
           VALUES ($1, $2, 'admin.editar', 'basesys_admins', $3, $4::jsonb)`,
          [admin.id, admin.email, alvoId, JSON.stringify(corpo)],
        );
        return { httpStatus: 200, body: { admin: upd } };
      });

      return enviar(res, txRes.httpStatus, txRes.body);
    }

    if (m && req.method === 'DELETE') {
      exigirPermissao(admin, 'canManageAdmins');
      const alvoId = m[1];

      const txRes = await executarTransacao(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('basesys_superadmin_guard'))");
        const locked = (
          await client.query(
            `SELECT id, auth_user_id, nome, email, nivel, ativo
               FROM public.basesys_admins
              WHERE id = $1 OR (nivel = 'superadmin' AND ativo = true)
              ORDER BY id
              FOR UPDATE`,
            [alvoId],
          )
        ).rows;
        const alvo = locked.find((r) => r.id === alvoId);
        if (!alvo) return { httpStatus: 404, body: { erro: 'Administrador não encontrado.' } };
        if (alvo.nivel === 'superadmin' && admin.nivel !== 'superadmin') {
          return { httpStatus: 403, body: { erro: 'Apenas SuperAdmin pode desativar contas de SuperAdmin.' } };
        }
        if (alvo.id === admin.id) {
          return { httpStatus: 409, body: { erro: 'Não é permitido desativar a própria conta administrativa.' } };
        }
        const outrosSuperAtivos = locked.filter(
          (r) => r.nivel === 'superadmin' && r.ativo === true && r.id !== alvoId,
        ).length;
        if (alvo.nivel === 'superadmin' && alvo.ativo && outrosSuperAtivos === 0) {
          return { httpStatus: 409, body: { erro: 'Não é possível desativar o último SuperAdmin ativo.' } };
        }
        const upd = (
          await client.query(
            'UPDATE public.basesys_admins SET ativo = false WHERE id = $1 RETURNING id, nome, email, nivel, ativo, criado_em',
            [alvoId],
          )
        ).rows[0];
        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, entidade, entidade_id, detalhes)
           VALUES ($1, $2, 'admin.desativar', 'basesys_admins', $3, $4::jsonb)`,
          [admin.id, admin.email, alvoId, JSON.stringify({ email: alvo.email, nivel: alvo.nivel })],
        );
        return { httpStatus: 200, body: { ok: true, desativado_logicamente: true, admin: upd } };
      });

      return enviar(res, txRes.httpStatus, txRes.body);
    }

    // Auditoria & Logs de integração
    if (caminho === '/api/basesys-admin/auditoria' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewAuditoria');
      const logs = (await pool.query('SELECT * FROM public.basesys_auditoria ORDER BY criado_em DESC LIMIT 150')).rows;
      return enviar(res, 200, { auditoria: logs });
    }

    if (caminho === '/api/basesys-admin/integracoes/logs' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewAuditoria');
      const logs = (await pool.query('SELECT * FROM public.basesys_integracao_logs ORDER BY criado_em DESC LIMIT 150')).rows;
      return enviar(res, 200, { logs });
    }

    const faturaConciliarMatch = caminho.match(/^\/api\/basesys-admin\/faturas\/([^/]+)\/conciliar$/);
    if (faturaConciliarMatch && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const faturaId = faturaConciliarMatch[1];
      const atual = (await pool.query('SELECT * FROM public.basesys_faturas WHERE id = $1', [faturaId])).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Fatura não encontrada.' });
      if (atual.status === 'cancelada') {
        return enviar(res, 409, { erro: 'Não é possível conciliar fatura cancelada.' });
      }
      if (atual.status === 'pago') {
        return enviar(res, 200, { fatura: atual, idempotente: true, ja_paga: true });
      }

      const tipo = String(corpo.tipo || 'provedor').trim().toLowerCase();
      const metodo = corpo.metodo ?? corpo.forma_pagamento ?? 'pix';

      if (tipo === 'baixa_manual') {
        if (admin.nivel !== 'superadmin') {
          return enviar(res, 403, { erro: 'Baixa manual exige perfil superadmin.' });
        }
        const motivo = String(corpo.motivo || '').trim();
        if (motivo.length < 5) {
          return enviar(res, 400, { erro: 'Informe o motivo da baixa manual (mínimo 5 caracteres).' });
        }
        const fatura = await executarTransacao(async (client) => {
          const upd = (
            await client.query(
              `UPDATE public.basesys_faturas
                  SET status = 'pago',
                      metodo = COALESCE($2, metodo),
                      pago_em = COALESCE(pago_em, NOW())
                WHERE id = $1 AND status <> 'pago' AND status <> 'cancelada'
                RETURNING *`,
              [faturaId, metodo],
            )
          ).rows[0];
          if (!upd) return null;
          if (upd.assinatura_id) {
            await client.query(
              `UPDATE public.basesys_assinaturas SET status = 'ativa', atualizado_em = NOW() WHERE id = $1 AND status <> 'ativa'`,
              [upd.assinatura_id],
            );
          }
          await client.query(
            `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
             VALUES ($1, $2, 'fatura.baixa_manual', $3, 'basesys_faturas', $4, $5::jsonb)`,
            [
              admin.id,
              admin.email,
              upd.sistema,
              upd.id,
              JSON.stringify({ valor: upd.valor, metodo: upd.metodo, motivo, assinatura_id: upd.assinatura_id }),
            ],
          );
          return upd;
        });
        if (!fatura) return enviar(res, 409, { erro: 'Fatura já processada.' });
        const sincronizacao = await sincronizarAtivacaoPorFatura(fatura, admin);
        return enviar(res, 200, { fatura, origem: 'baixa_manual', sincronizacao });
      }

      // Conciliação via provedor exige identificador da cobrança + valor conferido + confirmação real
      const paymentId = String(corpo.asaas_payment_id || atual.asaas_payment_id || '').trim();
      if (!paymentId) {
        return enviar(res, 422, { erro: 'Identificador da cobrança do provedor (asaas_payment_id) é obrigatório.' });
      }
      if (corpo.valor_pago !== undefined && Math.abs(Number(corpo.valor_pago) - Number(atual.valor)) > 0.01) {
        return enviar(res, 422, {
          erro: `Valor divergente: esperado ${atual.valor}, recebido ${corpo.valor_pago}.`,
        });
      }

      const asaasCfg = await resolverConfigAsaas();
      if (!asaasCfg.apiKey) {
        return enviar(res, 422, {
          erro: 'Confirmação automática indisponível: ASAAS_API_KEY não configurada no servidor BaseSys. Utilize baixa_manual autorizada ou configure o provedor.',
        });
      }
      if (asaasCfg.erro) {
        return enviar(res, 422, { erro: asaasCfg.erro });
      }
      const pRes = await chamarServico('asaas', `payment.get.${paymentId}`, `${asaasCfg.apiUrl}/payments/${encodeURIComponent(paymentId)}`, {
        method: 'GET',
        headers: { access_token: asaasCfg.apiKey },
      });
      if (!pRes.ok || !['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'].includes(String(pRes.data?.status || '').toUpperCase())) {
        return enviar(res, 422, {
          erro: `Pagamento não confirmado no provedor Asaas (status: ${pRes.data?.status || pRes.status}).`,
        });
      }
      if (Math.abs(Number(pRes.data?.value || 0) - Number(atual.valor)) > 0.01) {
        return enviar(res, 422, { erro: 'Valor confirmado pelo Asaas diverge do valor da fatura.' });
      }

      const fatura = await executarTransacao(async (client) => {
        const upd = (
          await client.query(
            `UPDATE public.basesys_faturas
                SET status = 'pago',
                    metodo = COALESCE($2, metodo),
                    asaas_payment_id = $3,
                    pago_em = COALESCE(pago_em, NOW())
              WHERE id = $1 AND status <> 'pago' AND status <> 'cancelada'
              RETURNING *`,
            [faturaId, metodo, paymentId],
          )
        ).rows[0];
        if (!upd) return null;
        if (upd.assinatura_id) {
          await client.query(
            `UPDATE public.basesys_assinaturas SET status = 'ativa', atualizado_em = NOW() WHERE id = $1 AND status <> 'ativa'`,
            [upd.assinatura_id],
          );
        }
        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ($1, $2, 'fatura.conciliada_provedor', $3, 'basesys_faturas', $4, $5::jsonb)`,
          [
            admin.id,
            admin.email,
            upd.sistema,
            upd.id,
            JSON.stringify({ valor: upd.valor, metodo: upd.metodo, asaas_payment_id: paymentId, assinatura_id: upd.assinatura_id }),
          ],
        );
        return upd;
      });
      if (!fatura) return enviar(res, 409, { erro: 'Fatura já conciliada.' });
      const sincronizacao = await sincronizarAtivacaoPorFatura(fatura, admin);
      return enviar(res, 200, { fatura, origem: 'provedor', sincronizacao });
    }

    const faturaPatchMatch = caminho.match(/^\/api\/basesys-admin\/faturas\/([^/]+)$/);
    if (faturaPatchMatch && req.method === 'PATCH') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const status = corpo.status !== undefined && corpo.status !== null ? String(corpo.status).trim().toLowerCase() : null;
      const metodoRaw = corpo.metodo ?? corpo.forma_pagamento ?? null;
      const metodo = metodoRaw !== null ? String(metodoRaw).trim().toLowerCase() : null;
      if (status !== null && !['pendente', 'pago', 'vencida', 'cancelada'].includes(status)) {
        return enviar(res, 422, { erro: 'Status de fatura inválido.' });
      }
      if (metodo !== null && !['pix', 'cartao', 'boleto'].includes(metodo)) {
        return enviar(res, 422, { erro: 'Método de pagamento inválido.' });
      }
      const { rows } = await pool.query(
        `UPDATE public.basesys_faturas
            SET status = COALESCE($1, status),
                metodo = COALESCE($2, metodo),
                pago_em = CASE WHEN $1 = 'pago' THEN COALESCE(pago_em, NOW()) ELSE pago_em END
          WHERE id = $3
          RETURNING *`,
        [status, metodo, faturaPatchMatch[1]],
      );
      if (!rows[0]) return enviar(res, 404, { erro: 'Fatura não encontrada.' });
      await registrarAuditoria(admin, 'fatura.atualizada', 'fatura', faturaPatchMatch[1], rows[0].sistema, corpo);
      return enviar(res, 200, { fatura: rows[0] });
    }

    if (caminho === '/api/basesys-admin/configuracoes' && req.method === 'GET') {
      exigirPermissao(admin, 'canManageConfiguracoes');
      const { rows } = await pool.query('SELECT chave, valor, atualizado_em FROM public.basesys_configuracoes ORDER BY chave');
      const config = {};
      for (const r of rows) config[r.chave] = r.valor;
      return enviar(res, 200, { configuracoes: config, itens: rows });
    }

    if (caminho === '/api/basesys-admin/configuracoes' && req.method === 'PUT') {
      exigirPermissao(admin, 'canManageConfiguracoes');
      const corpo = await lerJson(req);
      const entries = Object.entries(corpo || {});
      for (const [chave, valor] of entries) {
        await pool.query(
          `INSERT INTO public.basesys_configuracoes (chave, valor, atualizado_em)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = NOW()`,
          [chave, JSON.stringify(valor)],
        );
      }
      await registrarAuditoria(admin, 'configuracoes.atualizadas', 'configuracao', 'global', null, {
        chaves: entries.map(([k]) => k),
      });
      return enviar(res, 200, { ok: true });
    }

    // Gestão exclusiva de credenciais Asaas (somente SuperAdmin; cifragem AES-256-GCM; nunca retorna segredo)
    if (caminho === '/api/basesys-admin/integracoes/asaas' && req.method === 'GET') {
      if (admin.nivel !== 'superadmin') {
        return enviar(res, 403, { erro: 'Apenas SuperAdmin pode consultar credenciais de gateway.' });
      }
      const stored = await obterCredenciaisAsaasArmazenadas();
      const envKey = String(process.env.ASAAS_API_KEY || '').trim();
      const envWh = String(process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
      const row = stored.row;
      const ambiente =
        row?.ambiente ||
        (envKey.startsWith('$aact_prod_') ? 'producao' : 'sandbox');
      const apiUrl =
        ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
      return enviar(res, 200, {
        gateway: 'asaas',
        ambiente,
        api_url: apiUrl,
        api_key_configurada: Boolean(row?.api_key_enc || envKey),
        api_key_mascarada: row?.api_key_mask || mascararSegredo(envKey),
        webhook_token_configurado: Boolean(row?.webhook_token_enc || envWh),
        webhook_token_mascarado: row?.webhook_token_mask || mascararSegredo(envWh),
        origem: row?.api_key_enc ? 'banco_criptografado' : envKey ? 'variavel_ambiente' : 'nao_configurada',
        atualizado_em: row?.atualizado_em || null,
        atualizado_por_email: row?.atualizado_por_email || null,
        chave_mestra_configurada: (() => {
          try {
            obterChaveMestraSecrets();
            return true;
          } catch {
            return false;
          }
        })(),
      });
    }

    if (caminho === '/api/basesys-admin/integracoes/asaas' && req.method === 'PUT') {
      if (admin.nivel !== 'superadmin') {
        return enviar(res, 403, { erro: 'Apenas SuperAdmin pode cadastrar ou atualizar credenciais Asaas.' });
      }
      const corpo = await lerJson(req);
      const ambiente = String(corpo.ambiente || '').trim().toLowerCase();
      if (!['sandbox', 'producao'].includes(ambiente)) {
        return enviar(res, 400, { erro: 'Ambiente inválido. Use sandbox ou producao.' });
      }
      const apiKeyNova = typeof corpo.api_key === 'string' ? corpo.api_key.trim() : '';
      const whNovo = typeof corpo.webhook_token === 'string' ? corpo.webhook_token.trim() : '';

      if (apiKeyNova) {
        if (apiKeyNova.length < 16) {
          return enviar(res, 400, { erro: 'Formato de ASAAS_API_KEY inválido.' });
        }
        if (ambiente === 'producao' && apiKeyNova.startsWith('$aact_hmlg_')) {
          return enviar(res, 422, { erro: 'Chave Sandbox ($aact_hmlg_) não pode ser salva no ambiente Produção.' });
        }
        if (ambiente === 'sandbox' && apiKeyNova.startsWith('$aact_prod_')) {
          return enviar(res, 422, { erro: 'Chave Produção ($aact_prod_) não pode ser salva no ambiente Sandbox.' });
        }
      }
      if (whNovo && whNovo.length < 8) {
        return enviar(res, 400, { erro: 'Token de webhook deve possuir pelo menos 8 caracteres.' });
      }

      // Garante chave mestra obrigatória antes de qualquer persistência
      obterChaveMestraSecrets();

      const atual = (
        await pool.query('SELECT * FROM public.basesys_gateway_credenciais WHERE gateway = $1 LIMIT 1', ['asaas'])
      ).rows[0] || null;

      if (!apiKeyNova && !atual?.api_key_enc) {
        return enviar(res, 400, { erro: 'Informe a ASAAS_API_KEY para o cadastro inicial.' });
      }

      const apiKeyEnc = apiKeyNova ? JSON.stringify(cifrarSegredo(apiKeyNova)) : null;
      const apiKeyMask = apiKeyNova ? mascararSegredo(apiKeyNova) : null;
      const whEnc = whNovo ? JSON.stringify(cifrarSegredo(whNovo)) : null;
      const whMask = whNovo ? mascararSegredo(whNovo) : null;

      // Se apenas o ambiente foi trocado, verifica compatibilidade com a chave já armazenada
      if (!apiKeyNova && atual?.api_key_enc) {
        const decExistente = decifrarSegredo(atual.api_key_enc);
        if (ambiente === 'producao' && decExistente.startsWith('$aact_hmlg_')) {
          return enviar(res, 422, { erro: 'A chave armazenada é de Sandbox ($aact_hmlg_); informe uma chave de Produção.' });
        }
        if (ambiente === 'sandbox' && decExistente.startsWith('$aact_prod_')) {
          return enviar(res, 422, { erro: 'A chave armazenada é de Produção ($aact_prod_); informe uma chave de Sandbox.' });
        }
      }

      const saved = (
        await pool.query(
          `INSERT INTO public.basesys_gateway_credenciais
             (gateway, ambiente, api_key_enc, api_key_mask, webhook_token_enc, webhook_token_mask, atualizado_por, atualizado_por_email, atualizado_em)
           VALUES ('asaas', $1, $2::jsonb, $3, $4::jsonb, $5, $6, $7, NOW())
           ON CONFLICT (gateway) DO UPDATE SET
             ambiente = EXCLUDED.ambiente,
             api_key_enc = COALESCE(EXCLUDED.api_key_enc, public.basesys_gateway_credenciais.api_key_enc),
             api_key_mask = COALESCE(EXCLUDED.api_key_mask, public.basesys_gateway_credenciais.api_key_mask),
             webhook_token_enc = COALESCE(EXCLUDED.webhook_token_enc, public.basesys_gateway_credenciais.webhook_token_enc),
             webhook_token_mask = COALESCE(EXCLUDED.webhook_token_mask, public.basesys_gateway_credenciais.webhook_token_mask),
             atualizado_por = EXCLUDED.atualizado_por,
             atualizado_por_email = EXCLUDED.atualizado_por_email,
             atualizado_em = NOW()
           RETURNING gateway, ambiente, api_key_mask, webhook_token_mask, atualizado_em, atualizado_por_email`,
          [ambiente, apiKeyEnc, apiKeyMask, whEnc, whMask, admin.id, admin.email],
        )
      ).rows[0];

      // Auditoria estritamente sem segredos
      await registrarAuditoria(admin, 'integracao.asaas.atualizar', 'basesys_gateway_credenciais', 'asaas', null, {
        ambiente: saved.ambiente,
        api_key_atualizada: Boolean(apiKeyNova),
        api_key_mask: saved.api_key_mask,
        webhook_token_atualizado: Boolean(whNovo),
        webhook_token_mask: saved.webhook_token_mask,
      });

      return enviar(res, 200, {
        ok: true,
        gateway: 'asaas',
        ambiente: saved.ambiente,
        api_url: saved.ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3',
        api_key_configurada: true,
        api_key_mascarada: saved.api_key_mask,
        webhook_token_configurado: Boolean(saved.webhook_token_mask),
        webhook_token_mascarado: saved.webhook_token_mask,
        origem: 'banco_criptografado',
        atualizado_em: saved.atualizado_em,
        atualizado_por_email: saved.atualizado_por_email,
      });
    }

    if (caminho === '/api/basesys-admin/integracoes/asaas/validar' && req.method === 'POST') {
      if (admin.nivel !== 'superadmin') {
        return enviar(res, 403, { erro: 'Apenas SuperAdmin pode validar credenciais Asaas.' });
      }
      const corpo = await lerJson(req);
      const transitoria = typeof corpo.api_key === 'string' ? corpo.api_key.trim() : '';
      let apiKey = transitoria;
      let ambiente = corpo.sandbox === true ? 'sandbox' : corpo.sandbox === false ? 'producao' : '';
      let apiUrl = '';

      if (transitoria) {
        const keyEnv = transitoria.startsWith('$aact_prod_')
          ? 'producao'
          : transitoria.startsWith('$aact_hmlg_')
            ? 'sandbox'
            : ambiente || 'sandbox';
        if (ambiente && transitoria.startsWith('$aact_prod_') && ambiente === 'sandbox') {
          return enviar(res, 422, { erro: 'Conflito: chave de Produção informada com Modo Sandbox ativo.' });
        }
        if (ambiente && transitoria.startsWith('$aact_hmlg_') && ambiente === 'producao') {
          return enviar(res, 422, { erro: 'Conflito: chave de Sandbox informada com Modo Produção ativo.' });
        }
        ambiente = keyEnv;
        apiUrl = ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
      } else {
        const cfg = await resolverConfigAsaas();
        if (cfg.erro) return enviar(res, 422, { erro: cfg.erro });
        if (!cfg.apiKey) {
          return enviar(res, 422, { erro: 'Nenhuma ASAAS_API_KEY configurada na BaseSys para validação.' });
        }
        apiKey = cfg.apiKey;
        apiUrl = cfg.apiUrl;
        ambiente = cfg.ambiente;
      }

      try {
        const r = await fetch(`${apiUrl}/finance/balance`, {
          method: 'GET',
          headers: { access_token: apiKey, 'User-Agent': 'BaseSys-Admin/1.0' },
          signal: AbortSignal.timeout(8000),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          const msg = sanitizarErroAsaas(data?.errors?.[0]?.description || data?.message || `HTTP ${r.status}`);
          return enviar(res, 200, { ok: false, resultado: { valido: false, ambiente, erro: msg } });
        }
        return enviar(res, 200, {
          ok: true,
          resultado: {
            valido: true,
            ambiente,
            conta: { saldo: typeof data?.balance === 'number' ? data.balance : undefined },
          },
        });
      } catch (err) {
        return enviar(res, 200, {
          ok: false,
          resultado: { valido: false, ambiente, erro: sanitizarErroAsaas(err?.message) },
        });
      }
    }

    // ========================================================================
    // Integração Oficial BaseSys -> Trâmite (/api/basesys/*) — Etapa C
    // ========================================================================

    // Provisionamento 1:N centralizado e idempotente (exclusivo SuperAdmin)
    if (caminho === '/api/basesys-admin/tramite/escritorios/provisionar' && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const corpo = await lerJson(req);

      const escritorio = String(corpo.escritorio || corpo.nome || '').trim();
      const responsavel = String(corpo.responsavel || corpo.nomeResponsavel || corpo.nome_responsavel || escritorio).trim();
      const emailNorm = String(corpo.email || '').trim().toLowerCase();
      const oab = corpo.oab ? String(corpo.oab).trim().slice(0, 20) : undefined;
      const senha = typeof corpo.senha === 'string' && corpo.senha.length >= 8 ? corpo.senha : undefined;
      const cicloCobranca = String(corpo.cicloCobranca || corpo.ciclo_cobranca || 'mensal').trim().toLowerCase();
      const statusInicial = String(corpo.statusInicial || corpo.status_inicial || 'ativa').trim().toLowerCase();

      if (escritorio.length < 2) return enviar(res, 422, { erro: 'Informe o nome do escritório.' });
      if (responsavel.length < 2) return enviar(res, 422, { erro: 'Informe o nome do responsável.' });
      if (!ehEmailValido(emailNorm)) return enviar(res, 422, { erro: 'Informe um e-mail válido.' });
      if (!['mensal', 'anual'].includes(cicloCobranca)) return enviar(res, 422, { erro: 'cicloCobranca inválido.' });
      if (!['ativa', 'suspensa'].includes(statusInicial)) return enviar(res, 422, { erro: 'statusInicial inválido.' });

      // Resolver plano central BaseSys para o produto 'tramite'
      const planoIdReq = corpo.planoId || corpo.plano_id || null;
      const planoCodReq = corpo.planoCodigo || corpo.plano_codigo || null;
      let planoCentral = null;
      if (planoIdReq && ehUuidValido(planoIdReq)) {
        planoCentral = (
          await pool.query("SELECT * FROM public.basesys_planos WHERE id = $1 AND sistema = 'tramite'", [planoIdReq])
        ).rows[0];
      }
      if (!planoCentral && planoCodReq) {
        planoCentral = (
          await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'tramite'", [String(planoCodReq).trim()])
        ).rows[0];
      }
      if (!planoCentral) {
        return enviar(res, 422, { erro: 'Plano Trâmite não encontrado no catálogo central da BaseSys.' });
      }

      // Resolver cliente central BaseSys (modelo 1:N: cliente existente pode receber N escritórios Trâmite)
      let cliente = null;
      const clienteIdReq = corpo.clienteId || corpo.cliente_id || corpo.basesysClienteId || null;
      if (clienteIdReq) {
        if (!ehUuidValido(clienteIdReq)) return enviar(res, 422, { erro: 'cliente_id inválido.' });
        cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteIdReq])).rows[0];
        if (!cliente) return enviar(res, 404, { erro: 'Cliente central não encontrado na BaseSys.' });
      } else {
        const docDigits = corpo.documento ? String(corpo.documento).replace(/\D/g, '') : '';
        cliente = (
          await pool.query(
            `SELECT * FROM public.basesys_clientes
              WHERE lower(email) = lower($1)
                 OR ($2 <> '' AND documento = $2)
              ORDER BY criado_em ASC LIMIT 1`,
            [emailNorm, docDigits],
          )
        ).rows[0];
        if (!cliente) {
          cliente = (
            await pool.query(
              `INSERT INTO public.basesys_clientes (nome, razao_social, documento, email, telefone)
               VALUES ($1, $2, $3, $4, $5)
               RETURNING *`,
              [
                corpo.clienteNome || escritorio,
                corpo.razaoSocial || escritorio,
                docDigits || null,
                emailNorm,
                corpo.telefone || null,
              ],
            )
          ).rows[0];
        }
      }

      const maxUsuarios =
        corpo.maxUsuarios !== undefined
          ? corpo.maxUsuarios
          : corpo.max_usuarios !== undefined
            ? corpo.max_usuarios
            : (planoCentral.max_usuarios ?? null);
      const rawMods = corpo.modulosAtivos ?? corpo.modulos_ativos ?? corpo.modulosSlugs ?? corpo.modulos_slugs;
      const modulosAtivos =
        rawMods !== undefined
          ? (Array.isArray(rawMods) ? rawMods.map((s) => String(s).trim().toLowerCase()).filter(Boolean) : rawMods)
          : (Array.isArray(planoCentral.modulos_slugs) && planoCentral.modulos_slugs.length > 0 ? planoCentral.modulos_slugs : null);
      const licencaExpiraEm = corpo.licencaExpiraEm ?? corpo.licenca_expira_em ?? null;
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-tr-prov');

      const trPayload = {
        escritorio,
        responsavel,
        email: emailNorm,
        ...(oab ? { oab } : {}),
        ...(senha ? { senha } : {}),
        basesys_cliente_id: cliente.id,
        plano_codigo: planoCentral.codigo,
        plano_nome: planoCentral.nome,
        ciclo_cobranca: cicloCobranca,
        ...(maxUsuarios !== null ? { max_usuarios: Number(maxUsuarios) } : {}),
        ...(modulosAtivos !== null ? { modulos_ativos: modulosAtivos } : {}),
        ...(licencaExpiraEm ? { licenca_expira_em: licencaExpiraEm } : {}),
        status_inicial: statusInicial,
      };

      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'POST',
        path: '/api/basesys/escritorios',
        body: trPayload,
        basesysClienteId: cliente.id,
        idempotencyKey,
        operacao: 'tramite.escritorio.provisionar',
        fetchImpl: _fetchImpl,
      });

      if (!r.ok || !r.data?.escritorio?.id) {
        const httpErr = [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502;
        return enviar(res, httpErr, {
          erro: r.data?.erro || 'Falha ao provisionar escritório no Trâmite.',
          sync_estado: 'pendente_sync',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
          cliente_id: cliente.id,
          timeout: Boolean(r.timeout),
        });
      }

      const escId = String(r.data.escritorio.id);
      const valorMensal = Number(planoCentral.valor_mensal || 0);
      const valorContratado =
        cicloCobranca === 'anual' && planoCentral.valor_anual != null
          ? Number(planoCentral.valor_anual)
          : valorMensal;
      const proxVenc = new Date(Date.now() + (cicloCobranca === 'anual' ? 365 : 30) * 86400000)
        .toISOString()
        .slice(0, 10);

      const persisted = await executarTransacao(async (client) => {
        const conflito = (
          await client.query(
            `SELECT cliente_id FROM public.basesys_cliente_vinculos
              WHERE sistema = 'tramite' AND externo_id = $1 AND cliente_id <> $2 LIMIT 1`,
            [escId, cliente.id],
          )
        ).rows[0];
        if (conflito) {
          throw Object.assign(new Error(`Escritório Trâmite #${escId} já está vinculado a outro cliente BaseSys.`), { status: 409 });
        }

        const vinc = (
          await client.query(
            `INSERT INTO public.basesys_cliente_vinculos (
               cliente_id, sistema, externo_id, externo_nome, status, sync_estado, sync_erro, ultima_sincronizacao_em
             )
             VALUES ($1, 'tramite', $2, $3, $4, 'sincronizado', NULL, NOW())
             ON CONFLICT (sistema, externo_id) DO UPDATE
               SET externo_nome = EXCLUDED.externo_nome,
                   status = EXCLUDED.status,
                   sync_estado = 'sincronizado',
                   sync_erro = NULL,
                   ultima_sincronizacao_em = NOW(),
                   atualizado_em = NOW()
             RETURNING *`,
            [cliente.id, escId, escritorio, statusInicial === 'ativa' ? 'ativo' : 'suspenso'],
          )
        ).rows[0];

        let ass = (
          await client.query(
            `SELECT * FROM public.basesys_assinaturas
              WHERE sistema = 'tramite' AND cliente_externo_id = $1 AND ultima_idempotency_key = $2
              LIMIT 1`,
            [escId, idempotencyKey],
          )
        ).rows[0];
        if (!ass) {
          ass = (
            await client.query(
              `INSERT INTO public.basesys_assinaturas (
                 cliente_id, sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email,
                 status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites,
                 proximo_vencimento, sync_estado, sync_erro, ultima_sincronizacao_em, ultima_idempotency_key
               )
               VALUES ($1, 'tramite', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12::jsonb, $13::date, 'sincronizado', NULL, NOW(), $14)
               RETURNING *`,
              [
                cliente.id,
                planoCentral.id,
                escId,
                escritorio,
                cliente.documento || null,
                emailNorm,
                statusInicial,
                cicloCobranca,
                valorMensal,
                valorContratado,
                modulosAtivos,
                JSON.stringify(maxUsuarios !== null ? { max_usuarios: Number(maxUsuarios) } : {}),
                proxVenc,
                idempotencyKey,
              ],
            )
          ).rows[0];
        }

        return { vinculo: vinc, assinatura: ass };
      });

      await registrarAuditoria(admin, 'tramite.escritorio_provisionado', 'basesys_cliente_vinculos', persisted.vinculo.id, 'tramite', {
        cliente_id: cliente.id,
        escritorio_id: escId,
        plano_codigo: planoCentral.codigo,
        ciclo_cobranca: cicloCobranca,
        idempotency_key: idempotencyKey,
        idempotente: Boolean(r.data?.idempotente),
      });

      return enviar(res, r.data?.idempotente ? 200 : 201, {
        ok: true,
        idempotente: Boolean(r.data?.idempotente),
        idempotency_key: idempotencyKey,
        cliente,
        vinculo: persisted.vinculo,
        assinatura: persisted.assinatura,
        escritorio: r.data.escritorio,
        usuario: r.data.usuario,
        ...(r.data.senha_provisoria ? { senha_provisoria: r.data.senha_provisoria } : {}),
      });
    }

    // Reprocessamento idempotente de provisionamento Trâmite (pós-timeout/falha parcial)
    if (caminho === '/api/basesys-admin/tramite/escritorios/reprocessar-provisionamento' && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const corpo = await lerJson(req);
      const idempotencyKey = String(corpo.idempotency_key || corpo.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
      if (!idempotencyKey) return enviar(res, 400, { erro: 'Informe idempotency_key do provisionamento original.' });
      const clienteId = corpo.clienteId || corpo.cliente_id;
      if (!clienteId || !ehUuidValido(clienteId)) return enviar(res, 422, { erro: 'clienteId inválido.' });
      const cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteId])).rows[0];
      if (!cliente) return enviar(res, 404, { erro: 'Cliente central não encontrado.' });

      const planoCodReq = corpo.planoCodigo || corpo.plano_codigo || null;
      const planoIdReq = corpo.planoId || corpo.plano_id || null;
      let planoCentral = null;
      if (planoIdReq && ehUuidValido(planoIdReq)) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE id = $1 AND sistema = 'tramite'", [planoIdReq])).rows[0];
      }
      if (!planoCentral && planoCodReq) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'tramite'", [String(planoCodReq).trim()])).rows[0];
      }
      if (!planoCentral) return enviar(res, 422, { erro: 'Plano Trâmite não encontrado.' });

      const trPayload = corpo.payload || {
        escritorio: String(corpo.escritorio || corpo.nome || '').trim(),
        responsavel: String(corpo.responsavel || corpo.escritorio || corpo.nome || '').trim(),
        email: String(corpo.email || '').trim().toLowerCase(),
        basesys_cliente_id: cliente.id,
        plano_codigo: planoCentral.codigo,
        plano_nome: planoCentral.nome,
        ciclo_cobranca: String(corpo.cicloCobranca || corpo.ciclo_cobranca || 'mensal').trim().toLowerCase(),
        ...(corpo.max_usuarios !== undefined ? { max_usuarios: corpo.max_usuarios } : planoCentral.max_usuarios ? { max_usuarios: planoCentral.max_usuarios } : {}),
        ...(corpo.modulos_ativos !== undefined ? { modulos_ativos: corpo.modulos_ativos } : Array.isArray(planoCentral.modulos_slugs) && planoCentral.modulos_slugs.length > 0 ? { modulos_ativos: planoCentral.modulos_slugs } : {}),
        status_inicial: String(corpo.statusInicial || corpo.status_inicial || 'ativa').trim().toLowerCase(),
      };

      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'POST',
        path: '/api/basesys/escritorios',
        body: trPayload,
        basesysClienteId: cliente.id,
        idempotencyKey,
        operacao: 'tramite.escritorio.reprocessar',
        fetchImpl: _fetchImpl,
      });

      if (!r.ok || !r.data?.escritorio?.id) {
        return enviar(res, [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao reprocessar provisionamento no Trâmite.',
          reprocessavel: true,
          idempotency_key: idempotencyKey,
        });
      }

      const escId = String(r.data.escritorio.id);
      const cicloCobranca = trPayload.ciclo_cobranca || 'mensal';
      const valorMensal = Number(planoCentral.valor_mensal || 0);
      const valorContratado = cicloCobranca === 'anual' && planoCentral.valor_anual != null ? Number(planoCentral.valor_anual) : valorMensal;
      const proxVenc = new Date(Date.now() + (cicloCobranca === 'anual' ? 365 : 30) * 86400000).toISOString().slice(0, 10);

      const persisted = await executarTransacao(async (client) => {
        const vinc = (
          await client.query(
            `INSERT INTO public.basesys_cliente_vinculos (
               cliente_id, sistema, externo_id, externo_nome, status, sync_estado, sync_erro, ultima_sincronizacao_em
             )
             VALUES ($1, 'tramite', $2, $3, 'ativo', 'sincronizado', NULL, NOW())
             ON CONFLICT (sistema, externo_id) DO UPDATE
               SET sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), atualizado_em = NOW()
             RETURNING *`,
            [cliente.id, escId, String(r.data.escritorio.nome || trPayload.escritorio)],
          )
        ).rows[0];
        let ass = (
          await client.query(
            `SELECT * FROM public.basesys_assinaturas
              WHERE sistema = 'tramite' AND cliente_externo_id = $1
              ORDER BY atualizado_em DESC LIMIT 1`,
            [escId],
          )
        ).rows[0];
        if (!ass) {
          ass = (
            await client.query(
              `INSERT INTO public.basesys_assinaturas (
                 cliente_id, sistema, plano_id, cliente_externo_id, cliente_nome, cliente_email,
                 status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites,
                 proximo_vencimento, sync_estado, sync_erro, ultima_sincronizacao_em, ultima_idempotency_key
               )
               VALUES ($1, 'tramite', $2, $3, $4, $5, 'ativa', $6, $7, $8, $9::text[], $10::jsonb, $11::date, 'sincronizado', NULL, NOW(), $12)
               RETURNING *`,
              [
                cliente.id,
                planoCentral.id,
                escId,
                String(r.data.escritorio.nome || trPayload.escritorio),
                trPayload.email,
                cicloCobranca,
                valorMensal,
                valorContratado,
                trPayload.modulos_ativos ?? null,
                JSON.stringify(trPayload.max_usuarios ? { max_usuarios: Number(trPayload.max_usuarios) } : {}),
                proxVenc,
                idempotencyKey,
              ],
            )
          ).rows[0];
        }
        return { vinculo: vinc, assinatura: ass };
      });

      await registrarAuditoria(admin, 'tramite.escritorio_reprocessado', 'basesys_cliente_vinculos', persisted.vinculo.id, 'tramite', {
        cliente_id: cliente.id,
        escritorio_id: escId,
        idempotency_key: idempotencyKey,
        idempotente: Boolean(r.data?.idempotente),
      });

      return enviar(res, 200, {
        ok: true,
        idempotente: Boolean(r.data?.idempotente),
        vinculo: persisted.vinculo,
        assinatura: persisted.assinatura,
        escritorio: r.data.escritorio,
      });
    }

    if (caminho === '/api/basesys-admin/tramite-v2/modulos' && req.method === 'GET') {
      return enviar(res, 200, { modulos: CATALOGO_MODULOS_TRAMITE });
    }

    if (caminho === '/api/basesys-admin/tramite-v2/escritorios' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'GET',
        path: '/api/basesys/escritorios',
        operacao: 'tramite.escritorios.list',
        fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/tramite-v2\/escritorios\/(\d+)$/);
    if (m && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const escId = m[1];
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'GET',
        path: `/api/basesys/escritorios/${escId}`,
        targetEscritorioId: escId,
        operacao: `tramite.escritorio.get.${escId}`,
        fetchImpl: _fetchImpl,
      });
      if (!r.ok) return enviar(res, r.status, r.data);
      const vinculo = (
        await pool.query(
          `SELECT * FROM public.basesys_cliente_vinculos WHERE sistema = 'tramite' AND externo_id = $1 LIMIT 1`,
          [escId],
        )
      ).rows[0] || null;
      const assinatura = admin.capabilities.canViewFinanceiro
        ? (
            await pool.query(
              `SELECT a.*, p.nome AS plano_nome, p.codigo AS plano_codigo
                 FROM public.basesys_assinaturas a
                 LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
                WHERE a.sistema = 'tramite' AND a.cliente_externo_id = $1
                ORDER BY a.atualizado_em DESC LIMIT 1`,
              [escId],
            )
          ).rows[0] || null
        : null;
      return enviar(res, 200, { ...r.data, vinculo, assinatura });
    }

    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageEmpresas');
      const escId = m[1];
      const corpo = await lerJson(req);
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], `bs-tr-ed-${escId}`);
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'PATCH',
        path: `/api/basesys/escritorios/${escId}`,
        body: corpo,
        targetEscritorioId: escId,
        idempotencyKey,
        operacao: `tramite.escritorio.patch.${escId}`,
        fetchImpl: _fetchImpl,
      });
      if (r.ok && corpo.nome) {
        await pool.query(
          `UPDATE public.basesys_cliente_vinculos SET externo_nome = $2, atualizado_em = NOW()
            WHERE sistema = 'tramite' AND externo_id = $1`,
          [escId, String(corpo.nome).trim()],
        ).catch(() => null);
        await registrarAuditoria(admin, 'tramite.escritorio_editar', 'tramite_escritorio', escId, 'tramite', corpo);
      }
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/tramite-v2\/escritorios\/(\d+)\/usuarios$/);
    if (m && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const escId = m[1];
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'GET',
        path: `/api/basesys/escritorios/${escId}/usuarios`,
        targetEscritorioId: escId,
        operacao: `tramite.escritorio.usuarios.${escId}`,
        fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/tramite-v2\/escritorios\/(\d+)\/status$/);
    if (m && req.method === 'PATCH') {
      if (!admin.capabilities.canManageEmpresas && !admin.capabilities.canOperateFinanceiro) {
        return enviar(res, 403, { erro: 'Permissão insuficiente para alterar status do escritório.' });
      }
      const escId = m[1];
      const corpo = await lerJson(req);
      const statusTramite = mapearStatusTramiteBaseSys(corpo.status ?? (typeof corpo.ativo === 'boolean' ? (corpo.ativo ? 'ativa' : 'suspensa') : ''));
      if (!statusTramite) return enviar(res, 422, { erro: 'Status inválido. Use ativa, suspensa, bloqueada ou cancelada.' });
      if (statusTramite === 'cancelada') {
        exigirPermissao(admin, 'canManageAssinaturas');
      }

      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], `bs-tr-st-${escId}`);
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'PATCH',
        path: `/api/basesys/escritorios/${escId}/status`,
        body: {
          status: statusTramite,
          motivo: String(corpo.motivo || `Alteração para ${statusTramite} via BaseSys Central`).slice(0, 500),
          origemDecisao: 'basesys_admin',
        },
        targetEscritorioId: escId,
        idempotencyKey,
        operacao: `tramite.escritorio.status.${escId}`,
        fetchImpl: _fetchImpl,
      });

      if (!r.ok) {
        return enviar(res, [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao atualizar status no Trâmite.',
          sync_estado: 'pendente_sync',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }

      const statusVinc = statusTramite === 'ativa' ? 'ativo' : statusTramite === 'cancelada' ? 'cancelado' : 'suspenso';
      const statusAss = statusTramite === 'ativa' ? 'ativa' : statusTramite === 'cancelada' ? 'cancelada' : 'suspensa';
      await pool.query(
        `UPDATE public.basesys_cliente_vinculos
            SET status = $2, sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), atualizado_em = NOW()
          WHERE sistema = 'tramite' AND externo_id = $1`,
        [escId, statusVinc],
      ).catch(() => null);
      await pool.query(
        `UPDATE public.basesys_assinaturas
            SET status = $2, sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), ultima_idempotency_key = $3, atualizado_em = NOW()
          WHERE sistema = 'tramite' AND cliente_externo_id = $1`,
        [escId, statusAss, idempotencyKey],
      ).catch(() => null);

      await registrarAuditoria(admin, 'tramite.escritorio_status', 'tramite_escritorio', escId, 'tramite', {
        status: statusTramite,
        motivo: corpo.motivo || null,
        idempotency_key: idempotencyKey,
      });
      return enviar(res, 200, { ok: true, escritorio: r.data.escritorio, idempotency_key: idempotencyKey });
    }

    m = caminho.match(/^\/api\/basesys-admin\/tramite-v2\/escritorios\/(\d+)\/entitlements$/);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const escId = m[1];
      const corpo = await lerJson(req);

      // Resolver plano central caso planoId ou planoCodigo tenha sido enviado
      let planoCentral = null;
      const planoIdReq = corpo.planoId || corpo.plano_id || null;
      const planoCodReq = corpo.planoCodigo || corpo.plano_codigo || null;
      if (planoIdReq && ehUuidValido(planoIdReq)) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE id = $1 AND sistema = 'tramite'", [planoIdReq])).rows[0];
        if (!planoCentral) return enviar(res, 404, { erro: 'Plano Trâmite não encontrado.' });
      } else if (planoCodReq) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'tramite'", [String(planoCodReq).trim()])).rows[0];
      }

      const payload = {
        ...(planoCentral ? { plano_codigo: planoCentral.codigo, plano_nome: planoCentral.nome } : {}),
        ...(!planoCentral && planoCodReq ? { plano_codigo: String(planoCodReq).trim() } : {}),
        ...(!planoCentral && (corpo.planoNome || corpo.plano_nome) ? { plano_nome: String(corpo.planoNome || corpo.plano_nome).trim() } : {}),
        ...(corpo.cicloCobranca !== undefined || corpo.ciclo_cobranca !== undefined ? { ciclo_cobranca: corpo.cicloCobranca ?? corpo.ciclo_cobranca } : {}),
        ...(corpo.maxUsuarios !== undefined || corpo.max_usuarios !== undefined
          ? { max_usuarios: corpo.maxUsuarios ?? corpo.max_usuarios }
          : planoCentral?.max_usuarios
            ? { max_usuarios: planoCentral.max_usuarios }
            : {}),
        ...(corpo.modulosAtivos !== undefined || corpo.modulos_ativos !== undefined || corpo.modulosSlugs !== undefined || corpo.modulos_slugs !== undefined
          ? { modulos_ativos: corpo.modulosAtivos ?? corpo.modulos_ativos ?? corpo.modulosSlugs ?? corpo.modulos_slugs }
          : planoCentral && Array.isArray(planoCentral.modulos_slugs) && planoCentral.modulos_slugs.length > 0
            ? { modulos_ativos: planoCentral.modulos_slugs }
            : {}),
        ...(corpo.licencaExpiraEm !== undefined || corpo.licenca_expira_em !== undefined ? { licenca_expira_em: corpo.licencaExpiraEm ?? corpo.licenca_expira_em } : {}),
        origemDecisao: 'basesys_admin',
      };

      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], `bs-tr-ent-${escId}`);
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: 'PATCH',
        path: `/api/basesys/escritorios/${escId}/entitlements`,
        body: payload,
        targetEscritorioId: escId,
        idempotencyKey,
        operacao: `tramite.escritorio.entitlements.${escId}`,
        fetchImpl: _fetchImpl,
      });

      if (!r.ok) {
        return enviar(res, [400, 403, 404, 409, 422, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao atualizar entitlements no Trâmite.',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }

      // Sincroniza assinatura central correspondente na BaseSys
      const assSets = ["sync_estado = 'sincronizado'", 'sync_erro = NULL', 'ultima_sincronizacao_em = NOW()', 'atualizado_em = NOW()'];
      const assVals = [escId];
      if (planoCentral) {
        assVals.push(planoCentral.id);
        assSets.push(`plano_id = $${assVals.length}`);
        assVals.push(Number(planoCentral.valor_mensal || 0));
        assSets.push(`valor_mensal = $${assVals.length}`);
        const cicloRef = payload.ciclo_cobranca || 'mensal';
        assVals.push(cicloRef === 'anual' && planoCentral.valor_anual != null ? Number(planoCentral.valor_anual) : Number(planoCentral.valor_mensal || 0));
        assSets.push(`valor_contratado = $${assVals.length}`);
      }
      if (payload.ciclo_cobranca) {
        assVals.push(payload.ciclo_cobranca);
        assSets.push(`ciclo_cobranca = $${assVals.length}`);
      }
      if (payload.modulos_ativos !== undefined) {
        assVals.push(payload.modulos_ativos);
        assSets.push(`modulos_slugs = $${assVals.length}::text[]`);
      }
      if (payload.max_usuarios !== undefined) {
        assVals.push(JSON.stringify(payload.max_usuarios === null ? {} : { max_usuarios: Number(payload.max_usuarios) }));
        assSets.push(`limites = $${assVals.length}::jsonb`);
      }
      assVals.push(idempotencyKey);
      assSets.push(`ultima_idempotency_key = $${assVals.length}`);

      await pool.query(
        `UPDATE public.basesys_assinaturas SET ${assSets.join(', ')} WHERE sistema = 'tramite' AND cliente_externo_id = $1`,
        assVals,
      ).catch(() => null);

      await registrarAuditoria(admin, 'tramite.escritorio_entitlements', 'tramite_escritorio', escId, 'tramite', {
        ...payload,
        idempotency_key: idempotencyKey,
      });
      return enviar(res, 200, { ok: true, escritorio: r.data.escritorio, idempotency_key: idempotencyKey });
    }

    // Proxy Seguro -> Trâmite (/api/basesys-admin/tramite/* -> TRAMITE_API_URL/api/basesys/*)
    if (caminho.startsWith('/api/basesys-admin/tramite/')) {
      const sub = validarPermissaoProxy(
        admin,
        'tramite',
        req.method,
        caminho.replace('/api/basesys-admin/tramite', '/api/basesys'),
      );
      const corpo = ['GET', 'HEAD'].includes(req.method) ? null : await lerJson(req);
      const escMatch = sub.match(/^\/api\/basesys\/escritorios\/(\d+)/);
      const escTarget = escMatch ? escMatch[1] : undefined;
      const r = await chamarTramiteBaseSys({
        pool,
        baseUrl: TRAMITE_API_URL,
        apiKey: TRAMITE_BASESYS_KEY,
        actorSecretRaw: TRAMITE_BASESYS_ACTOR_SECRET,
        admin,
        method: req.method,
        path: sub,
        query: url.search,
        body: corpo || undefined,
        targetEscritorioId: escTarget,
        idempotencyKey: req.method !== 'GET' ? normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-tr-px') : undefined,
        operacao: `${req.method} ${sub}`,
        fetchImpl: _fetchImpl,
      });
      if (req.method !== 'GET' && r.ok) {
        const escId = escTarget || (r.data?.escritorio?.id ? String(r.data.escritorio.id) : null);
        let clienteVinculado = null;
        if (escId) {
          clienteVinculado = (
            await pool.query(
              `SELECT v.cliente_id, c.nome AS cliente_nome
                 FROM public.basesys_cliente_vinculos v
                 JOIN public.basesys_clientes c ON c.id = v.cliente_id
                WHERE v.sistema = 'tramite' AND v.externo_id = $1
                LIMIT 1`,
              [escId],
            )
          ).rows[0] || null;
        }
        await registrarAuditoria(admin, `tramite.${req.method.toLowerCase()}`, 'tramite_escritorio', escId || sub, 'tramite', {
          escritorio_id: escId,
          cliente_id: clienteVinculado?.cliente_id || corpo?.cliente_id || null,
          cliente_nome: clienteVinculado?.cliente_nome || null,
          payload: corpo || {},
        });
      }
      return enviar(res, r.status, r.data);
    }

    // ========================================================================
    // Integração Oficial BaseSys -> NexaERP (/api/basesys/*) — Etapa B.1
    // ========================================================================

    // Provisionamento 1:N centralizado e idempotente (exclusivo SuperAdmin)
    if (caminho === '/api/basesys-admin/nexaerp/empresas/provisionar' && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const corpo = await lerJson(req);

      const cnpjDigits = String(corpo.cnpj || '').replace(/\D/g, '');
      const emailNorm = String(corpo.email || '').trim().toLowerCase();
      const razaoSocial = String(corpo.razaoSocial || corpo.razao_social || '').trim();
      const segmentoCodigo = String(corpo.segmentoCodigo || corpo.segmento_codigo || 'mercados').trim().toLowerCase();
      const cicloCobranca = String(corpo.cicloCobranca || corpo.ciclo_cobranca || 'mensal').trim().toLowerCase();
      const statusInicial = String(corpo.statusInicial || corpo.status_inicial || 'ativa').trim().toLowerCase();

      if (razaoSocial.length < 2) return enviar(res, 422, { erro: 'Informe a razão social da empresa.' });
      if (cnpjDigits.length !== 14) return enviar(res, 422, { erro: 'CNPJ deve conter 14 dígitos.' });
      if (!ehEmailValido(emailNorm)) return enviar(res, 422, { erro: 'Informe um e-mail válido.' });
      if (!['mensal', 'anual'].includes(cicloCobranca)) return enviar(res, 422, { erro: 'cicloCobranca inválido.' });
      if (!['ativa', 'pendente'].includes(statusInicial)) return enviar(res, 422, { erro: 'statusInicial inválido.' });

      // Resolver plano central BaseSys (autoridade comercial)
      const planoIdReq = corpo.planoId || corpo.plano_id || null;
      const planoCodReq = corpo.planoCodigo || corpo.plano_codigo || null;
      let planoCentral = null;
      if (planoIdReq && ehUuidValido(planoIdReq)) {
        planoCentral = (
          await pool.query("SELECT * FROM public.basesys_planos WHERE id = $1 AND sistema = 'nexaerp'", [planoIdReq])
        ).rows[0];
      }
      if (!planoCentral && planoCodReq) {
        planoCentral = (
          await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'nexaerp'", [String(planoCodReq).trim()])
        ).rows[0];
      }
      if (!planoCentral) {
        return enviar(res, 422, { erro: 'Plano NexaERP não encontrado no catálogo central da BaseSys.' });
      }

      // Resolver cliente central BaseSys (modelo 1:N: cliente existente pode receber N empresas NexaERP)
      let cliente = null;
      const clienteIdReq = corpo.clienteId || corpo.cliente_id || corpo.basesysClienteId || null;
      if (clienteIdReq) {
        if (!ehUuidValido(clienteIdReq)) return enviar(res, 422, { erro: 'cliente_id inválido.' });
        cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteIdReq])).rows[0];
        if (!cliente) return enviar(res, 404, { erro: 'Cliente central não encontrado na BaseSys.' });
      } else {
        cliente = (
          await pool.query(
            'SELECT * FROM public.basesys_clientes WHERE (documento = $1 AND $1 IS NOT NULL) OR lower(email) = $2 LIMIT 1',
            [cnpjDigits, emailNorm],
          )
        ).rows[0];
        if (!cliente) {
          cliente = (
            await pool.query(
              `INSERT INTO public.basesys_clientes (nome, razao_social, documento, email, telefone)
               VALUES ($1, $2, $3, $4, $5) RETURNING *`,
              [corpo.nomeFantasia || razaoSocial, razaoSocial, cnpjDigits, emailNorm, corpo.telefone || null],
            )
          ).rows[0];
        }
      }

      const modulosSlugs =
        corpo.modulosSlugs !== undefined
          ? normalizarModulosSlugs(corpo.modulosSlugs)
          : Array.isArray(planoCentral.modulos_slugs) && planoCentral.modulos_slugs.length
            ? planoCentral.modulos_slugs
            : undefined;

      const valorContratado =
        corpo.valorContratado !== undefined
          ? validarValorNaoNegativo(corpo.valorContratado, 'valorContratado', false)
          : cicloCobranca === 'anual'
            ? (planoCentral.valor_anual !== null && planoCentral.valor_anual !== undefined ? Number(planoCentral.valor_anual) : undefined)
            : Number(planoCentral.valor_mensal);
      const valorMensal =
        corpo.valorMensal !== undefined
          ? validarValorNaoNegativo(corpo.valorMensal, 'valorMensal', false)
          : cicloCobranca === 'anual' && valorContratado !== undefined && valorContratado !== null
            ? Math.round((valorContratado / 12) * 100) / 100
            : Number(planoCentral.valor_mensal);

      const provPayload = {
        basesysClienteId: cliente.id,
        segmentoCodigo,
        planoCodigo: planoCentral.codigo,
        cicloCobranca,
        razaoSocial,
        ...(corpo.nomeFantasia || corpo.nome_fantasia ? { nomeFantasia: String(corpo.nomeFantasia || corpo.nome_fantasia).trim() } : {}),
        cnpj: cnpjDigits,
        email: emailNorm,
        responsavelNome: String(corpo.responsavelNome || corpo.responsavel_nome || '').trim(),
        responsavelCpf: String(corpo.responsavelCpf || corpo.responsavel_cpf || '').replace(/\D/g, ''),
        telefone: String(corpo.telefone || '').replace(/\D/g, ''),
        cep: String(corpo.cep || '').replace(/\D/g, ''),
        rua: String(corpo.rua || '').trim(),
        numero: String(corpo.numero || '').trim(),
        bairro: String(corpo.bairro || '').trim(),
        ...(corpo.complemento ? { complemento: String(corpo.complemento).trim() } : {}),
        cidade: String(corpo.cidade || '').trim(),
        uf: String(corpo.uf || '').trim().toUpperCase(),
        statusInicial,
        ...(modulosSlugs ? { modulosSlugs } : {}),
        ...(corpo.proximaCobranca ? { proximaCobranca: corpo.proximaCobranca } : {}),
        ...(valorMensal !== undefined && valorMensal !== null ? { valorMensal } : {}),
        ...(valorContratado !== undefined && valorContratado !== null ? { valorContratado } : {}),
      };

      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-prov');
      const r = await chamarNexaBaseSys({
        pool,
        baseUrl: NEXAERP_API_URL,
        apiKey: NEXAERP_BASESYS_KEY,
        actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin,
        method: 'POST',
        path: '/api/basesys/empresas',
        body: provPayload,
        basesysClienteId: cliente.id,
        idempotencyKey,
        operacao: 'empresa.provisionar',
        fetchImpl: _fetchImpl,
      });

      if (!r.ok) {
        return enviar(res, [400, 401, 403, 404, 409, 422, 503, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao provisionar empresa no NexaERP.',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
          timeout: Boolean(r.timeout),
        });
      }

      const empresaId = String(r.data?.empresa_id || '').trim();
      if (!empresaId) {
        return enviar(res, 502, {
          erro: 'NexaERP não retornou empresa_id confirmado.',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }

      const persisted = await executarTransacao(async (client) => {
        const conflito = (
          await client.query(
            `SELECT v.cliente_id, c.nome AS cliente_nome
               FROM public.basesys_cliente_vinculos v
               JOIN public.basesys_clientes c ON c.id = v.cliente_id
              WHERE v.sistema = 'nexaerp' AND v.externo_id = $1 AND v.cliente_id <> $2`,
            [empresaId, cliente.id],
          )
        ).rows[0];
        if (conflito) {
          throw Object.assign(
            new Error(`Isolamento: empresa NexaERP ${empresaId} já está vinculada ao cliente "${conflito.cliente_nome}".`),
            { status: 409 },
          );
        }

        const vincStatus = statusInicial === 'ativa' ? 'ativo' : 'suspenso';
        const vinculo = (
          await client.query(
            `INSERT INTO public.basesys_cliente_vinculos (cliente_id, sistema, externo_id, externo_nome, status, sync_estado, sync_erro, ultima_sincronizacao_em, metadados)
             VALUES ($1, 'nexaerp', $2, $3, $4, 'sincronizado', NULL, NOW(), $5::jsonb)
             ON CONFLICT (sistema, externo_id) DO UPDATE
               SET externo_nome = EXCLUDED.externo_nome,
                   sync_estado = 'sincronizado',
                   sync_erro = NULL,
                   ultima_sincronizacao_em = NOW(),
                   atualizado_em = NOW()
             RETURNING *`,
            [
              cliente.id,
              empresaId,
              provPayload.nomeFantasia || provPayload.razaoSocial,
              vincStatus,
              JSON.stringify({ idempotency_key: idempotencyKey, segmento: segmentoCodigo, cnpj: cnpjDigits }),
            ],
          )
        ).rows[0];

        const assExist = (
          await client.query(
            `SELECT * FROM public.basesys_assinaturas WHERE sistema = 'nexaerp' AND cliente_externo_id = $1 AND ultima_idempotency_key = $2 LIMIT 1`,
            [empresaId, idempotencyKey],
          )
        ).rows[0];

        const assinatura =
          assExist ||
          (
            await client.query(
              `INSERT INTO public.basesys_assinaturas
                (cliente_id, sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites, proximo_vencimento, sync_estado, sync_erro, ultima_sincronizacao_em, ultima_idempotency_key)
               VALUES ($1, 'nexaerp', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12::jsonb, $13, 'sincronizado', NULL, NOW(), $14)
               RETURNING *`,
              [
                cliente.id,
                planoCentral.id,
                empresaId,
                provPayload.nomeFantasia || provPayload.razaoSocial,
                cnpjDigits,
                emailNorm,
                statusInicial === 'ativa' ? 'ativa' : 'pendente',
                cicloCobranca,
                valorMensal ?? null,
                valorContratado ?? null,
                modulosSlugs ?? (Array.isArray(r.data?.modulos) ? r.data.modulos : null),
                JSON.stringify(planoCentral.limites || {}),
                corpo.proximaCobranca || null,
                idempotencyKey,
              ],
            )
          ).rows[0];

        return { vinculo, assinatura };
      });

      await registrarAuditoria(admin, 'nexaerp.provisionar_empresa', 'basesys_cliente_vinculos', persisted.vinculo.id, 'nexaerp', {
        cliente_id: cliente.id,
        empresa_id: empresaId,
        plano_codigo: planoCentral.codigo,
        idempotency_key: idempotencyKey,
        idempotente: Boolean(r.data?.idempotente),
      });

      return enviar(res, r.data?.idempotente ? 200 : 201, {
        ok: true,
        idempotente: Boolean(r.data?.idempotente),
        idempotency_key: idempotencyKey,
        cliente,
        vinculo: persisted.vinculo,
        assinatura: persisted.assinatura,
        empresa_id: empresaId,
        usuario_id: r.data?.usuario_id || null,
        nexa: r.data,
      });
    }

    // Reprocessamento seguro de provisionamento após timeout/falha parcial (exclusivo SuperAdmin)
    if (caminho === '/api/basesys-admin/nexaerp/empresas/reprocessar-provisionamento' && req.method === 'POST') {
      exigirPermissao(admin, 'canCreateEmpresa');
      const corpo = await lerJson(req);
      const idempotencyKey = String(corpo.idempotency_key || req.headers['x-idempotency-key'] || '').trim();
      if (!idempotencyKey) return enviar(res, 422, { erro: 'Informe idempotency_key para reprocessar.' });

      const logPrev = (
        await pool.query(
          `SELECT payload FROM public.basesys_integracao_logs
            WHERE sistema = 'nexaerp' AND operacao = 'empresa.provisionar' AND idempotency_key = $1
            ORDER BY criado_em DESC LIMIT 1`,
          [idempotencyKey],
        )
      ).rows[0];
      if (!logPrev || !logPrev.payload || !logPrev.payload.basesysClienteId) {
        return enviar(res, 404, { erro: 'Provisionamento anterior não encontrado nos logs de integração.' });
      }
      const provPayload = logPrev.payload;
      const cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [provPayload.basesysClienteId])).rows[0];
      if (!cliente) return enviar(res, 404, { erro: 'Cliente central associado não encontrado.' });

      const r = await chamarNexaBaseSys({
        pool,
        baseUrl: NEXAERP_API_URL,
        apiKey: NEXAERP_BASESYS_KEY,
        actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin,
        method: 'POST',
        path: '/api/basesys/empresas',
        body: provPayload,
        basesysClienteId: cliente.id,
        idempotencyKey,
        operacao: 'empresa.provisionar',
        fetchImpl: _fetchImpl,
      });
      if (!r.ok) {
        return enviar(res, [400, 401, 403, 404, 409, 422, 503, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao reprocessar provisionamento no NexaERP.',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }

      const empresaId = String(r.data?.empresa_id || '').trim();
      const planoCentral = (
        await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'nexaerp' LIMIT 1", [
          String(provPayload.planoCodigo || ''),
        ])
      ).rows[0];

      const persisted = await executarTransacao(async (client) => {
        const vinculo = (
          await client.query(
            `INSERT INTO public.basesys_cliente_vinculos (cliente_id, sistema, externo_id, externo_nome, status, sync_estado, sync_erro, ultima_sincronizacao_em, metadados)
             VALUES ($1, 'nexaerp', $2, $3, $4, 'sincronizado', NULL, NOW(), $5::jsonb)
             ON CONFLICT (sistema, externo_id) DO UPDATE
               SET sync_estado = 'sincronizado',
                   sync_erro = NULL,
                   ultima_sincronizacao_em = NOW(),
                   atualizado_em = NOW()
             RETURNING *`,
            [
              cliente.id,
              empresaId,
              provPayload.nomeFantasia || provPayload.razaoSocial,
              provPayload.statusInicial === 'pendente' ? 'suspenso' : 'ativo',
              JSON.stringify({ idempotency_key: idempotencyKey, segmento: provPayload.segmentoCodigo, cnpj: provPayload.cnpj }),
            ],
          )
        ).rows[0];
        const assExist = (
          await client.query(
            `SELECT * FROM public.basesys_assinaturas WHERE sistema = 'nexaerp' AND cliente_externo_id = $1 AND ultima_idempotency_key = $2 LIMIT 1`,
            [empresaId, idempotencyKey],
          )
        ).rows[0];
        const assinatura =
          assExist ||
          (planoCentral
            ? (
                await client.query(
                  `INSERT INTO public.basesys_assinaturas
                    (cliente_id, sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, ciclo_cobranca, valor_mensal, valor_contratado, modulos_slugs, limites, sync_estado, sync_erro, ultima_sincronizacao_em, ultima_idempotency_key)
                   VALUES ($1, 'nexaerp', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12::jsonb, 'sincronizado', NULL, NOW(), $13)
                   RETURNING *`,
                  [
                    cliente.id,
                    planoCentral.id,
                    empresaId,
                    provPayload.nomeFantasia || provPayload.razaoSocial,
                    provPayload.cnpj,
                    provPayload.email,
                    provPayload.statusInicial === 'pendente' ? 'pendente' : 'ativa',
                    provPayload.cicloCobranca || 'mensal',
                    provPayload.valorMensal ?? null,
                    provPayload.valorContratado ?? null,
                    Array.isArray(r.data?.modulos) ? r.data.modulos : provPayload.modulosSlugs || null,
                    JSON.stringify(planoCentral.limites || {}),
                    idempotencyKey,
                  ],
                )
              ).rows[0]
            : null);
        return { vinculo, assinatura };
      });

      return enviar(res, 200, {
        ok: true,
        idempotente: Boolean(r.data?.idempotente),
        idempotency_key: idempotencyKey,
        cliente,
        vinculo: persisted.vinculo,
        assinatura: persisted.assinatura,
        empresa_id: empresaId,
        nexa: r.data,
      });
    }

    // Endpoints diretos oficiais /api/basesys-admin/nexaerp-v2/*
    if (caminho === '/api/basesys-admin/nexaerp-v2/saude' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'GET', path: '/api/basesys/saude', operacao: 'nexa.saude', fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    if (caminho === '/api/basesys-admin/nexaerp-v2/empresas' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'GET', path: '/api/basesys/empresas', query: url.search, operacao: 'nexa.empresas.list', fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/empresas\/([0-9a-f-]+)\/usuarios$/i);
    if (m && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const empresaId = m[1];
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'GET', path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}/usuarios`,
        targetEmpresaId: empresaId, operacao: `nexa.empresas.usuarios.${empresaId}`, fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/empresas\/([0-9a-f-]+)\/status$/i);
    if (m && req.method === 'PATCH') {
      const empresaId = m[1];
      const corpo = await lerJson(req);
      const statusAlvo = mapearStatusNexaBaseSys(corpo.status);
      if (!statusAlvo) return enviar(res, 422, { erro: 'status inválido. Use ativa, suspensa, bloqueada ou cancelada.' });
      if (statusAlvo === 'cancelada' || corpo.planoIdReativacao || corpo.plano_id_reativacao) {
        exigirPermissao(admin, 'canManageEmpresas');
      } else {
        exigirPermissao(admin, 'canOperateFinanceiro');
      }
      const payload = {
        status: statusAlvo,
        motivo: String(corpo.motivo || `Alteração para ${statusAlvo} via BaseSys Central`).trim().slice(0, 500),
        origemDecisao: String(corpo.origemDecisao || 'basesys_admin').slice(0, 80),
        ...(corpo.proximaCobranca ? { proximaCobranca: corpo.proximaCobranca } : {}),
        ...(corpo.planoIdReativacao || corpo.plano_id_reativacao ? { planoIdReativacao: corpo.planoIdReativacao || corpo.plano_id_reativacao } : {}),
      };
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-status');
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'PATCH', path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}/status`,
        body: payload, targetEmpresaId: empresaId, idempotencyKey, operacao: `empresa.status.${empresaId}`, fetchImpl: _fetchImpl,
      });
      if (!r.ok) {
        await pool.query(
          `UPDATE public.basesys_cliente_vinculos SET sync_estado = 'pendente_sync', sync_erro = $2, atualizado_em = NOW() WHERE sistema = 'nexaerp' AND externo_id = $1`,
          [empresaId, String(r.data?.erro || `HTTP ${r.status}`).slice(0, 500)],
        ).catch(() => null);
        return enviar(res, [400, 401, 403, 404, 409, 422, 503, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao aplicar status no NexaERP.',
          sync_estado: 'pendente_sync',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }
      const mapped = mapearStatusCentralPorNexa(statusAlvo);
      await pool.query(
        `UPDATE public.basesys_cliente_vinculos SET status = $2, sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), atualizado_em = NOW() WHERE sistema = 'nexaerp' AND externo_id = $1`,
        [empresaId, mapped.vinculo],
      ).catch(() => null);
      await pool.query(
        `UPDATE public.basesys_assinaturas SET status = $2, sync_estado = 'sincronizado', sync_erro = NULL, ultima_sincronizacao_em = NOW(), atualizado_em = NOW() WHERE sistema = 'nexaerp' AND cliente_externo_id = $1 AND status <> 'cancelada'`,
        [empresaId, mapped.assinatura],
      ).catch(() => null);
      await registrarAuditoria(admin, 'nexaerp.empresa_status', 'basesys_cliente_vinculos', empresaId, 'nexaerp', { ...payload, idempotency_key: idempotencyKey });
      return enviar(res, 200, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/empresas\/([0-9a-f-]+)\/entitlements$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const empresaId = m[1];
      const corpo = await lerJson(req);
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-ent');
      let planoCentral = null;
      if (corpo.planoId && ehUuidValido(corpo.planoId)) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE id = $1 AND sistema = 'nexaerp'", [corpo.planoId])).rows[0];
      } else if (corpo.planoCodigo) {
        planoCentral = (await pool.query("SELECT * FROM public.basesys_planos WHERE lower(codigo) = lower($1) AND sistema = 'nexaerp'", [String(corpo.planoCodigo)])).rows[0];
      }
      const payload = {
        ...(planoCentral ? { planoCodigo: planoCentral.codigo } : corpo.planoCodigo ? { planoCodigo: corpo.planoCodigo } : {}),
        ...(corpo.cicloCobranca ? { cicloCobranca: String(corpo.cicloCobranca).toLowerCase() } : {}),
        ...(corpo.valorMensal !== undefined ? { valorMensal: Number(corpo.valorMensal) } : {}),
        ...(corpo.valorContratado !== undefined ? { valorContratado: Number(corpo.valorContratado) } : {}),
        ...(corpo.modulosSlugs !== undefined ? { modulosSlugs: normalizarModulosSlugs(corpo.modulosSlugs) } : {}),
        ...(corpo.proximaCobranca ? { proximaCobranca: corpo.proximaCobranca } : {}),
        ...(corpo.dataExpiracaoLicenca ? { dataExpiracaoLicenca: corpo.dataExpiracaoLicenca } : {}),
      };
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'PATCH', path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}/entitlements`,
        body: payload, targetEmpresaId: empresaId, idempotencyKey, operacao: `empresa.entitlements.${empresaId}`, fetchImpl: _fetchImpl,
      });
      if (!r.ok) {
        return enviar(res, [400, 401, 403, 404, 409, 422, 503, 504].includes(r.status) ? r.status : 502, {
          erro: r.data?.erro || 'Falha ao projetar entitlements no NexaERP.',
          sync_estado: 'pendente_sync',
          idempotency_key: idempotencyKey,
          reprocessavel: true,
        });
      }
      if (planoCentral || payload.cicloCobranca || payload.modulosSlugs || payload.proximaCobranca) {
        await pool.query(
          `UPDATE public.basesys_assinaturas
              SET plano_id = COALESCE($2, plano_id),
                  ciclo_cobranca = COALESCE($3, ciclo_cobranca),
                  modulos_slugs = COALESCE($4::text[], modulos_slugs),
                  proximo_vencimento = COALESCE($5::date, proximo_vencimento),
                  sync_estado = 'sincronizado',
                  sync_erro = NULL,
                  ultima_sincronizacao_em = NOW(),
                  atualizado_em = NOW()
            WHERE sistema = 'nexaerp' AND cliente_externo_id = $1 AND status <> 'cancelada'`,
          [empresaId, planoCentral?.id || null, payload.cicloCobranca || null, Array.isArray(r.data?.modulos_ativos) ? r.data.modulos_ativos : payload.modulosSlugs || null, payload.proximaCobranca || null],
        ).catch(() => null);
      }
      await registrarAuditoria(admin, 'nexaerp.empresa_entitlements', 'basesys_assinaturas', empresaId, 'nexaerp', { ...payload, idempotency_key: idempotencyKey });
      return enviar(res, 200, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/empresas\/([0-9a-f-]+)$/i);
    if (m && req.method === 'GET') {
      exigirPermissao(admin, 'canViewClientes');
      const empresaId = m[1];
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'GET', path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}`,
        targetEmpresaId: empresaId, operacao: `nexa.empresas.get.${empresaId}`, fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageEmpresas');
      const empresaId = m[1];
      const corpo = await lerJson(req);
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-upd');
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'PATCH', path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}`,
        body: corpo, targetEmpresaId: empresaId, idempotencyKey, operacao: `empresa.atualizar_cadastro.${empresaId}`, fetchImpl: _fetchImpl,
      });
      if (!r.ok) return enviar(res, r.status, r.data);
      if (corpo.nomeFantasia || corpo.razaoSocial) {
        await pool.query(
          `UPDATE public.basesys_cliente_vinculos SET externo_nome = $2, atualizado_em = NOW() WHERE sistema = 'nexaerp' AND externo_id = $1`,
          [empresaId, String(corpo.nomeFantasia || corpo.razaoSocial).trim()],
        ).catch(() => null);
      }
      await registrarAuditoria(admin, 'nexaerp.empresa_editar', 'basesys_cliente_vinculos', empresaId, 'nexaerp', corpo);
      return enviar(res, 200, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/usuarios\/([0-9a-f-]+)\/reenviar-acesso$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canReenviarAcesso');
      const usuarioId = m[1];
      const corpo = await lerJson(req);
      const empresaId = String(corpo.empresaId || url.searchParams.get('empresaId') || '').trim();
      if (!ehUuidValido(empresaId)) return enviar(res, 422, { erro: 'Informe empresaId (UUID) para escopo de segurança.' });
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'POST', path: `/api/basesys/usuarios/${encodeURIComponent(usuarioId)}/reenviar-acesso`,
        body: {}, targetEmpresaId: empresaId, idempotencyKey: normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-reenv'),
        operacao: `usuario.reenviar_acesso.${usuarioId}`, fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/usuarios\/([0-9a-f-]+)\/regularizar-acesso$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canRegularizarAcessoEmergencial');
      const usuarioId = m[1];
      const corpo = await lerJson(req);
      const empresaId = String(corpo.empresaId || url.searchParams.get('empresaId') || '').trim();
      if (!ehUuidValido(empresaId)) return enviar(res, 422, { erro: 'Informe empresaId (UUID) para escopo de segurança.' });
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'POST', path: `/api/basesys/usuarios/${encodeURIComponent(usuarioId)}/regularizar-acesso`,
        body: { motivo: corpo.motivo }, targetEmpresaId: empresaId,
        idempotencyKey: normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-regul'),
        operacao: `usuario.regularizar_acesso.${usuarioId}`, fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/empresas\/([0-9a-f-]+)\/notificar-cobranca$/i);
    if (m && req.method === 'POST') {
      if (!admin.capabilities.canOperateFinanceiro && !admin.capabilities.canOperateFilaEmail) {
        return enviar(res, 403, { erro: 'Permissão insuficiente para enviar notificação de cobrança.' });
      }
      const empresaId = m[1];
      const corpo = await lerJson(req);
      const fatRow = (
        await pool.query(
          `SELECT f.*, p.nome AS plano_nome
             FROM public.basesys_faturas f
             LEFT JOIN public.basesys_assinaturas a ON a.id = f.assinatura_id
             LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
            WHERE f.sistema = 'nexaerp'
              AND f.cliente_externo_id = $1
              AND f.status IN ('pendente', 'vencida')
            ORDER BY f.vencimento ASC NULLS LAST, f.criado_em DESC
            LIMIT 1`,
          [empresaId],
        )
      ).rows[0];
      const assRow = !fatRow
        ? (
            await pool.query(
              `SELECT a.*, p.nome AS plano_nome, p.valor_mensal AS plano_valor_mensal
                 FROM public.basesys_assinaturas a
                 LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
                WHERE a.sistema = 'nexaerp' AND a.cliente_externo_id = $1
                ORDER BY a.criado_em DESC LIMIT 1`,
              [empresaId],
            )
          ).rows[0]
        : null;
      const payload = {
        tipo: corpo.tipo || (fatRow?.status === 'vencida' ? 'INADIMPLENCIA' : 'COBRANCA_FATURA'),
        ...(corpo.destinatario || fatRow?.cliente_email || assRow?.cliente_email
          ? { destinatario: String(corpo.destinatario || fatRow?.cliente_email || assRow?.cliente_email).trim().toLowerCase() }
          : {}),
        ...(corpo.assunto ? { assunto: String(corpo.assunto).slice(0, 180) } : {}),
        valor: Number(corpo.valor ?? fatRow?.valor ?? assRow?.valor_contratado ?? assRow?.valor_mensal ?? assRow?.plano_valor_mensal ?? 0),
        vencimento: String(
          corpo.vencimento ||
            (fatRow?.vencimento instanceof Date ? fatRow.vencimento.toISOString().slice(0, 10) : fatRow?.vencimento) ||
            (assRow?.proximo_vencimento instanceof Date ? assRow.proximo_vencimento.toISOString().slice(0, 10) : assRow?.proximo_vencimento) ||
            new Date().toISOString().slice(0, 10),
        ).slice(0, 10),
        planoNome: String(corpo.planoNome || fatRow?.plano_nome || assRow?.plano_nome || 'Plano NexaERP').slice(0, 120),
        ...(fatRow?.id ? { numeroFatura: String(fatRow.id).slice(0, 8).toUpperCase() } : {}),
        ...(corpo.motivo ? { motivo: String(corpo.motivo).slice(0, 500) } : {}),
        origemDecisao: 'basesys_admin',
      };
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-cob');
      const r = await chamarNexaBaseSys({
        pool,
        baseUrl: NEXAERP_API_URL,
        apiKey: NEXAERP_BASESYS_KEY,
        actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin,
        method: 'POST',
        path: `/api/basesys/empresas/${encodeURIComponent(empresaId)}/notificar-cobranca`,
        body: payload,
        targetEmpresaId: empresaId,
        idempotencyKey,
        operacao: `empresa.notificar_cobranca.${empresaId}`,
        fetchImpl: _fetchImpl,
      });
      if (r.ok) {
        await registrarAuditoria(admin, 'financeiro.notificar_cobranca', 'basesys_cliente_vinculos', empresaId, 'nexaerp', {
          valor: payload.valor,
          vencimento: payload.vencimento,
          tipo: payload.tipo,
          idempotency_key: idempotencyKey,
        });
      }
      return enviar(res, r.status, r.data);
    }

    if (caminho === '/api/basesys-admin/nexaerp-v2/pedidos' && req.method === 'GET') {
      exigirPermissao(admin, 'canViewFinanceiro');
      const r = await chamarNexaBaseSys({
        pool,
        baseUrl: NEXAERP_API_URL,
        apiKey: NEXAERP_BASESYS_KEY,
        actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin,
        method: 'GET',
        path: '/api/basesys/pedidos',
        query: url.search,
        operacao: 'nexa.pedidos.list',
        fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/pedidos\/([^/]+)\/cancelar$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const sessionId = decodeURIComponent(m[1]);
      const idempotencyKey = normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-ped-canc');
      const r = await chamarNexaBaseSys({
        pool,
        baseUrl: NEXAERP_API_URL,
        apiKey: NEXAERP_BASESYS_KEY,
        actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin,
        method: 'PATCH',
        path: `/api/basesys/pedidos/${encodeURIComponent(sessionId)}/cancelar`,
        body: {},
        idempotencyKey,
        operacao: `pedido.cancelar.${sessionId}`,
        fetchImpl: _fetchImpl,
      });
      if (r.ok) {
        await registrarAuditoria(admin, 'pedido.cancelar', 'nexaerp_pedido', sessionId, 'nexaerp', {
          idempotency_key: idempotencyKey,
        });
      }
      return enviar(res, r.status, r.data);
    }

    if (caminho === '/api/basesys-admin/nexaerp-v2/mail/queue' && req.method === 'GET') {
      exigirPermissao(admin, 'canOperateFilaEmail');
      const empresaId = url.searchParams.get('empresaId') || undefined;
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'GET', path: '/api/basesys/mail/queue', query: url.search,
        targetEmpresaId: empresaId, operacao: 'mail.queue.list', fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    m = caminho.match(/^\/api\/basesys-admin\/nexaerp-v2\/mail\/queue\/retry\/([0-9a-f-]+)$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFilaEmail');
      const jobId = m[1];
      const corpo = await lerJson(req);
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'POST', path: `/api/basesys/mail/queue/retry/${encodeURIComponent(jobId)}`,
        body: {}, targetEmpresaId: corpo.empresaId || undefined,
        idempotencyKey: normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-mail-r'),
        operacao: `mail.queue.retry.${jobId}`, fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    if (caminho === '/api/basesys-admin/nexaerp-v2/mail/queue/process' && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFilaEmail');
      const r = await chamarNexaBaseSys({
        pool, baseUrl: NEXAERP_API_URL, apiKey: NEXAERP_BASESYS_KEY, actorSecretRaw: NEXAERP_BASESYS_ACTOR_SECRET,
        admin, method: 'POST', path: '/api/basesys/mail/queue/process',
        body: {}, idempotencyKey: normalizarIdempotencyKey(req.headers['x-idempotency-key'], 'bs-mail-p'),
        operacao: 'mail.queue.process', fetchImpl: _fetchImpl,
      });
      return enviar(res, r.status, r.data);
    }

    // Proxy Seguro -> NexaERP (/api/basesys-admin/nexaerp/* -> NEXAERP_API_URL/api/*)
    if (caminho.startsWith('/api/basesys-admin/nexaerp/')) {
      const sub = validarPermissaoProxy(
        admin,
        'nexaerp',
        req.method,
        caminho.replace('/api/basesys-admin/nexaerp', '/api'),
      );
      const corpo = ['GET', 'HEAD'].includes(req.method) ? null : await lerJson(req);
      const nexaToken = String(req.headers['x-nexa-token'] || '').trim();
      const headers = { 'Content-Type': 'application/json' };
      if (NEXAERP_BASESYS_KEY) {
        headers['X-BaseSys-Key'] = NEXAERP_BASESYS_KEY;
        headers['X-BaseSys-Admin-Email'] = admin.email;
      }
      if (nexaToken) headers.Authorization = `Bearer ${nexaToken}`;
      const r = await chamarServico(
        'nexaerp',
        `${req.method} ${sub}`,
        `${NEXAERP_API_URL}${sub}${url.search}`,
        {
          method: req.method,
          headers,
          body: corpo ? JSON.stringify(corpo) : undefined,
          bodyObj: corpo || {},
        },
        String(req.headers['x-idempotency-key'] || '') || null,
      );
      if (req.method !== 'GET' && r.ok) {
        await registrarAuditoria(admin, `nexaerp.${req.method.toLowerCase()}`, 'nexaerp_api', sub, 'nexaerp', corpo || {});
      }
      return enviar(res, r.status, r.data);
    }

    return enviar(res, 404, { erro: 'Rota não encontrada.' });
  } catch (err) {
    if (err && typeof err.code === 'string' && err.code.length > 0 && !Number.isInteger(err.status)) {
      const mapped = mapearErroPg(err);
      return enviar(res, mapped.status, { erro: mapped.erro });
    }
    if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 600) {
      return enviar(res, err.status, { erro: err?.message || 'Erro ao processar requisição.' });
    }
    console.error('[BaseSys API]', err?.name || 'Error');
    return enviar(res, 500, { erro: 'Erro interno no backend da BaseSys.' });
  }
});

export function createBaseSysServer(opts = {}) {
  if (opts.pool) pool = opts.pool;
  if (opts.nexaApiUrl !== undefined) NEXAERP_API_URL = String(opts.nexaApiUrl).replace(/\/+$/, '');
  if (opts.nexaApiKey !== undefined) NEXAERP_BASESYS_KEY = String(opts.nexaApiKey).trim();
  if (opts.nexaActorSecret !== undefined) NEXAERP_BASESYS_ACTOR_SECRET = String(opts.nexaActorSecret).trim();
  if (opts.tramiteApiUrl !== undefined) TRAMITE_API_URL = String(opts.tramiteApiUrl).replace(/\/+$/, '');
  if (opts.tramiteApiKey !== undefined) TRAMITE_BASESYS_KEY = String(opts.tramiteApiKey).trim();
  if (opts.tramiteActorSecret !== undefined) TRAMITE_BASESYS_ACTOR_SECRET = String(opts.tramiteActorSecret).trim();
  if (opts.fetchImpl) _fetchImpl = opts.fetchImpl;
  if (opts.autenticarAdmin) _autenticarAdminOverride = opts.autenticarAdmin;
  return server;
}

if (IS_MAIN_MODULE) {
  server.listen(PORT, HOST, () => {
    console.log(`BaseSys Admin Backend em http://${HOST}:${PORT}`);
  });
  if (String(process.env.BASESYS_BILLING_SCHEDULER_ENABLED || '').trim().toLowerCase() === 'true') {
    const intervalMs = Math.max(60 * 60 * 1000, Number(process.env.BASESYS_BILLING_INTERVAL_MS || 24 * 60 * 60 * 1000));
    setInterval(() => {
      executarRotinaFinanceiraCentral({
        pool,
        nexaApiUrl: NEXAERP_API_URL,
        nexaApiKey: NEXAERP_BASESYS_KEY,
        nexaActorSecret: NEXAERP_BASESYS_ACTOR_SECRET,
        tramiteApiUrl: TRAMITE_API_URL,
        tramiteApiKey: TRAMITE_BASESYS_KEY,
        tramiteActorSecret: TRAMITE_BASESYS_ACTOR_SECRET,
        fetchImpl: _fetchImpl,
        trigger: 'cron_basesys',
      }).catch((err) => console.error('[BaseSys Billing Scheduler]', err?.message || 'ERROR'));
    }, intervalMs).unref?.();
    console.log(`[BaseSys] Scheduler Financeiro Central habilitado (intervalo ${intervalMs}ms).`);
  }
}
