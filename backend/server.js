// Backend Central da BaseSys (Admin Multi-Produto, Clientes Centrais, Planos, Assinaturas, Auditoria e Proxies Seguros)
import http from 'node:http';
import crypto from 'node:crypto';
import pg from 'pg';

const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || '127.0.0.1';
const DATABASE_URL = process.env.BASESYS_DATABASE_URL;
const SUPABASE_URL = String(process.env.BASESYS_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SECRET_KEY = String(process.env.BASESYS_SUPABASE_SECRET_KEY || '').trim();
const TRAMITE_API_URL = String(process.env.TRAMITE_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const TRAMITE_BASESYS_KEY = String(process.env.TRAMITE_BASESYS_KEY || '').trim();
const NEXAERP_API_URL = String(process.env.NEXAERP_API_URL || 'https://nexaerp.shardweb.app').replace(/\/+$/, '');
const NEXAERP_BASESYS_KEY = String(process.env.NEXAERP_BASESYS_KEY || '').trim();
const ORIGENS = new Set(
  String(process.env.CORS_ORIGENS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

if (!DATABASE_URL) {
  throw new Error('BASESYS_DATABASE_URL não configurada.');
}

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

function capabilitiesDe(nivel) {
  const isSuper = nivel === 'superadmin';
  const isCore = nivel === 'superadmin' || nivel === 'admin';
  const isSuporte = nivel === 'suporte';
  const isFinanceiro = nivel === 'financeiro';
  const isAny = isCore || isSuporte || isFinanceiro;
  return {
    canCreateEmpresa: isCore,
    canManageEmpresas: isCore,
    canManagePlanos: isCore,
    canManageConfiguracoes: isCore,
    canManageAssinaturas: isCore,
    canManageSistemas: isSuper,
    canManageAdmins: isSuper,
    canReenviarAcesso: isCore || isSuporte,
    canRegularizarAcessoEmergencial: isSuper,
    canOperateFinanceiro: isCore || isFinanceiro,
    canOperateFilaEmail: isAny,
    canViewAuditoria: isAny,
  };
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
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Nexa-Token, X-Idempotency-Key',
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
  const auth = String(req.headers.authorization || '');
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) throw Object.assign(new Error('Token ausente.'), { status: 401 });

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

async function sincronizarStatusVinculo(vinculo, novoStatus, idempotencyKey = null, adminEmail = null) {
  let r = { ok: true, status: 200, data: {}, cached: false };
  if (vinculo.sistema === 'tramite') {
    const ativo = novoStatus === 'ativo';
    r = await chamarServico(
      'tramite',
      `vinculo.status.${vinculo.externo_id}`,
      `${TRAMITE_API_URL}/api/basesys/escritorios/${encodeURIComponent(vinculo.externo_id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-BaseSys-Key': TRAMITE_BASESYS_KEY },
        body: JSON.stringify({ ativo }),
        bodyObj: { ativo },
      },
      idempotencyKey,
    );
  } else if (vinculo.sistema === 'nexaerp') {
    const statusCodigo = novoStatus === 'ativo' ? 'ativa' : 'suspensa';
    const headers = { 'Content-Type': 'application/json' };
    if (NEXAERP_BASESYS_KEY) {
      headers['X-BaseSys-Key'] = NEXAERP_BASESYS_KEY;
      if (adminEmail) headers['X-BaseSys-Admin-Email'] = adminEmail;
    }
    r = await chamarServico(
      'nexaerp',
      `vinculo.status.${vinculo.externo_id}`,
      `${NEXAERP_API_URL}/api/empresas/${encodeURIComponent(vinculo.externo_id)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status_codigo: statusCodigo }),
        bodyObj: { status_codigo: statusCodigo },
      },
      idempotencyKey,
    );
  }

  if (!r.ok) {
    const errMsg = String(r.data?.erro || r.data?.message || `HTTP ${r.status}`).slice(0, 500);
    await pool
      .query(
        `UPDATE public.basesys_cliente_vinculos
            SET sync_estado = 'pendente_sync',
                sync_erro = $2,
                atualizado_em = NOW()
          WHERE id = $1`,
        [vinculo.id, errMsg],
      )
      .catch((err) => {
        if (err?.code !== '42703') throw err;
      });
    return { ok: false, status: r.status || 502, erro: errMsg, estado: 'pendente_sync' };
  }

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
        [vinculo.id, novoStatus],
      )
    ).rows[0];
  } catch (err) {
    if (err?.code !== '42703') throw err;
    upd = (
      await pool.query(
        `UPDATE public.basesys_cliente_vinculos SET status = $2 WHERE id = $1 RETURNING *`,
        [vinculo.id, novoStatus],
      )
    ).rows[0];
  }
  return { ok: true, status: 200, vinculo: upd, cached: Boolean(r.cached), estado: 'sincronizado' };
}

async function sincronizarAtivacaoPorFatura(fatura, adminEmail = null) {
  let externoId = fatura.cliente_externo_id ? String(fatura.cliente_externo_id) : '';
  if (!externoId && fatura.assinatura_id) {
    const ass = (
      await pool.query('SELECT cliente_externo_id FROM public.basesys_assinaturas WHERE id = $1', [fatura.assinatura_id])
    ).rows[0];
    externoId = ass?.cliente_externo_id ? String(ass.cliente_externo_id) : '';
  }
  if (!externoId) return null;

  const vinculo = (
    await pool.query(
      'SELECT * FROM public.basesys_cliente_vinculos WHERE sistema = $1 AND externo_id = $2 LIMIT 1',
      [fatura.sistema, externoId],
    )
  ).rows[0];
  if (!vinculo) return null;

  return sincronizarStatusVinculo(vinculo, 'ativo', `fatura.${fatura.id}.ativar`, adminEmail);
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
  const r = await chamarServico(
    'tramite',
    `autorizacao.reconciliar.${aut.id}`,
    `${TRAMITE_API_URL}/api/basesys/escritorios/${encodeURIComponent(aut.escritorio_criado_id)}`,
    { headers: { 'X-BaseSys-Key': TRAMITE_BASESYS_KEY } },
  );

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

      if (!['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'].includes(event)) {
        return enviar(res, 200, { ok: true, ignorado: true, event });
      }

      const fatura = (
        await pool.query(
          'SELECT * FROM public.basesys_faturas WHERE asaas_payment_id = $1 OR id::text = $2 LIMIT 1',
          [paymentId, String(payment.externalReference || '')],
        )
      ).rows[0];
      if (!fatura) return enviar(res, 404, { erro: 'Fatura não localizada para este pagamento.' });
      if (fatura.asaas_payment_id && fatura.asaas_payment_id !== paymentId) {
        return enviar(res, 409, { erro: 'Pagamento divergente do identificador já vinculado à fatura.' });
      }
      if (fatura.status === 'cancelada') return enviar(res, 409, { erro: 'Fatura cancelada.' });
      if (fatura.status === 'pago') {
        return enviar(res, 200, { ok: true, idempotente: true, fatura_id: fatura.id });
      }

      const valorPago = Number(payment.value);
      if (!Number.isFinite(valorPago) || Math.abs(valorPago - Number(fatura.valor)) > 0.01) {
        return enviar(res, 422, { erro: `Valor divergente: esperado ${fatura.valor}, recebido ${payment.value}.` });
      }

      const txResult = await executarTransacao(async (client) => {
        const upd = (
          await client.query(
            `UPDATE public.basesys_faturas
                SET status = 'pago',
                    asaas_payment_id = $2,
                    pago_em = COALESCE(pago_em, NOW())
              WHERE id = $1 AND status <> 'pago' AND status <> 'cancelada'
              RETURNING *`,
            [fatura.id, paymentId],
          )
        ).rows[0];
        if (!upd) return { idempotente: true };

        if (upd.assinatura_id) {
          await client.query(
            `UPDATE public.basesys_assinaturas SET status = 'ativa', atualizado_em = NOW() WHERE id = $1 AND status <> 'ativa'`,
            [upd.assinatura_id],
          );
        }
        await client.query(
          `INSERT INTO public.basesys_auditoria (admin_email, acao, sistema, entidade, entidade_id, detalhes)
           VALUES ('webhook@asaas.local', 'fatura.conciliada_webhook', $1, 'basesys_faturas', $2, $3::jsonb)`,
          [upd.sistema, upd.id, JSON.stringify({ event, paymentId, valorPago, assinatura_id: upd.assinatura_id, cliente_nome: upd.cliente_nome })],
        );
        return { idempotente: false, fatura: upd };
      });

      if (txResult.idempotente) {
        return enviar(res, 200, { ok: true, idempotente: true, fatura_id: fatura.id });
      }

      const sincronizacao = await sincronizarAtivacaoPorFatura(txResult.fatura);
      return enviar(res, 200, { ok: true, fatura: txResult.fatura, sincronizacao });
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
        return { ok: true, aut };
      });
      if (!resTx.ok) return enviar(res, resTx.status, { erro: resTx.erro });
      return enviar(res, 200, { ok: true, autorizacao_id: resTx.aut.id, cliente_id: resTx.aut.cliente_id, vinculo_id: resTx.aut.vinculo_id });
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

    // Todas as rotas abaixo exigem Admin BaseSys autenticado
    const admin = await autenticarAdmin(req);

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
      const [clientes, planos, assinaturas, faturas, tramiteSaude] = await Promise.all([
        pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE ativo)::int AS ativos FROM public.basesys_clientes'),
        pool.query('SELECT sistema, count(*)::int AS total FROM public.basesys_planos WHERE ativo = true GROUP BY sistema'),
        pool.query('SELECT sistema, status, count(*)::int AS total FROM public.basesys_assinaturas GROUP BY sistema, status'),
        pool.query("SELECT sistema, status, COALESCE(sum(valor), 0)::float AS total FROM public.basesys_faturas GROUP BY sistema, status"),
        chamarServico('tramite', 'saude', `${TRAMITE_API_URL}/api/basesys/saude`, {
          headers: { 'X-BaseSys-Key': TRAMITE_BASESYS_KEY },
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
      exigirPermissao(admin, 'canManageEmpresas');
      const corpo = await lerJson(req);
      const r = (
        await pool.query(
          `INSERT INTO public.basesys_clientes (nome, razao_social, documento, email, telefone, observacoes)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [
            String(corpo.nome || '').trim(),
            corpo.razao_social || null,
            corpo.documento ? String(corpo.documento).replace(/\D/g, '') : null,
            String(corpo.email || '').trim().toLowerCase(),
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
          if (c === 'documento' && v) v = String(v).replace(/\D/g, '');
          if (c === 'email' && v) v = String(v).trim().toLowerCase();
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

    m = caminho.match(/^\/api\/basesys-admin\/clientes\/([0-9a-f-]+)\/vinculos$/i);
    if (m && req.method === 'POST') {
      exigirPermissao(admin, 'canManageEmpresas');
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
      const produto = String(url.searchParams.get('produto') || 'todos').trim().toLowerCase();
      const status = String(url.searchParams.get('status') || 'todos').trim().toLowerCase();
      const busca = String(url.searchParams.get('busca') || '').trim().toLowerCase();

      const rows = (
        await pool.query(`
          SELECT c.*,
            COALESCE((
              SELECT json_agg(v ORDER BY v.criado_em)
              FROM public.basesys_cliente_vinculos v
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
      const clienteId = m[1];
      const cliente = (await pool.query('SELECT * FROM public.basesys_clientes WHERE id = $1', [clienteId])).rows[0];
      if (!cliente) return enviar(res, 404, { erro: 'Cliente não encontrado.' });
      const vinculos = (
        await pool.query('SELECT * FROM public.basesys_cliente_vinculos WHERE cliente_id = $1 ORDER BY criado_em', [
          clienteId,
        ])
      ).rows;
      const extIds = vinculos.map((v) => String(v.externo_id));
      const assinaturas = extIds.length
        ? (
            await pool.query(
              'SELECT * FROM public.basesys_assinaturas WHERE cliente_externo_id = ANY($1::text[]) ORDER BY criado_em DESC',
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
        admin.email,
      );
      if (!sync.ok) {
        return enviar(res, 502, {
          erro: `Falha ao confirmar operação no ${vinculo.sistema}: ${sync.erro}`,
          sync_estado: sync.estado,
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
        admin.email,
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
      const sistemas = (await pool.query('SELECT * FROM public.basesys_sistemas ORDER BY criado_em')).rows;
      return enviar(res, 200, { sistemas });
    }

    if (caminho === '/api/basesys-admin/sistemas' && req.method === 'POST') {
      exigirPermissao(admin, 'canManageSistemas');
      const corpo = await lerJson(req);
      const s = (
        await pool.query(
          `INSERT INTO public.basesys_sistemas (codigo, nome, segmento, api_url, descricao)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [
            String(corpo.codigo).trim().toLowerCase(),
            corpo.nome,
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
      const sistema = url.searchParams.get('sistema');
      const q = sistema
        ? await pool.query('SELECT * FROM public.basesys_planos WHERE sistema = $1 ORDER BY ordem, valor_mensal', [sistema])
        : await pool.query('SELECT * FROM public.basesys_planos ORDER BY sistema, ordem, valor_mensal');
      return enviar(res, 200, { planos: q.rows });
    }

    if (caminho === '/api/basesys-admin/planos' && req.method === 'POST') {
      exigirPermissao(admin, 'canManagePlanos');
      const corpo = await lerJson(req);
      const p = (
        await pool.query(
          `INSERT INTO public.basesys_planos (sistema, codigo, nome, descricao, valor_mensal, valor_anual, destaque, ativo, ordem)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            corpo.sistema,
            corpo.codigo,
            corpo.nome,
            corpo.descricao || null,
            Number(corpo.valor_mensal),
            corpo.valor_anual != null ? Number(corpo.valor_anual) : null,
            Boolean(corpo.destaque),
            corpo.ativo !== false,
            Number(corpo.ordem || 0),
          ],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'plano.criar', 'basesys_planos', p.id, p.sistema, { codigo: p.codigo, valor_mensal: p.valor_mensal });
      return enviar(res, 201, { plano: p });
    }

    m = caminho.match(/^\/api\/basesys-admin\/planos\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManagePlanos');
      const id = m[1];
      const corpo = await lerJson(req);
      const campos = ['nome', 'descricao', 'valor_mensal', 'valor_anual', 'destaque', 'ativo', 'ordem'];
      const sets = [];
      const vals = [id];
      for (const c of campos) {
        if (corpo[c] !== undefined) {
          vals.push(corpo[c]);
          sets.push(`${c} = $${vals.length}`);
        }
      }
      if (!sets.length) return enviar(res, 400, { erro: 'Nenhum campo para atualizar.' });
      const p = (await pool.query(`UPDATE public.basesys_planos SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals)).rows[0];
      await registrarAuditoria(admin, 'plano.editar', 'basesys_planos', id, p?.sistema, corpo);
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

    // Assinaturas
    if (caminho === '/api/basesys-admin/assinaturas' && req.method === 'GET') {
      const rows = (
        await pool.query(`
          SELECT a.*, p.nome AS plano_nome, p.valor_mensal
          FROM public.basesys_assinaturas a
          JOIN public.basesys_planos p ON p.id = a.plano_id
          ORDER BY a.criado_em DESC
        `)
      ).rows;
      return enviar(res, 200, { assinaturas: rows });
    }

    if (caminho === '/api/basesys-admin/assinaturas' && req.method === 'POST') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const corpo = await lerJson(req);
      const sis = corpo.sistema || corpo.sistema_codigo;
      const extId = corpo.cliente_externo_id ?? corpo.produto_entidade_id ?? '';
      const a = (
        await pool.query(
          `INSERT INTO public.basesys_assinaturas (sistema, plano_id, cliente_externo_id, cliente_nome, cliente_documento, cliente_email, status, proximo_vencimento)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [
            sis,
            corpo.plano_id || null,
            String(extId),
            corpo.cliente_nome,
            corpo.cliente_documento || null,
            String(corpo.cliente_email || '').toLowerCase(),
            corpo.status || 'ativa',
            corpo.proximo_vencimento || null,
          ],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'assinatura.criar', 'basesys_assinaturas', a.id, a.sistema, { cliente: a.cliente_nome });
      return enviar(res, 201, { assinatura: a });
    }

    m = caminho.match(/^\/api\/basesys-admin\/assinaturas\/([0-9a-f-]+)$/i);
    if (m && req.method === 'PATCH') {
      exigirPermissao(admin, 'canManageAssinaturas');
      const id = m[1];
      const corpo = await lerJson(req);
      const atual = (await pool.query('SELECT * FROM public.basesys_assinaturas WHERE id = $1', [id])).rows[0];
      if (!atual) return enviar(res, 404, { erro: 'Assinatura não encontrada.' });

      if (corpo.status && ['ativa', 'suspensa', 'cancelada'].includes(corpo.status) && atual.sistema === 'tramite') {
        const ativo = corpo.status === 'ativa';
        const r = await chamarServico(
          'tramite',
          `escritorio.status.${atual.cliente_externo_id}`,
          `${TRAMITE_API_URL}/api/basesys/escritorios/${atual.cliente_externo_id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-BaseSys-Key': TRAMITE_BASESYS_KEY },
            body: JSON.stringify({ ativo }),
            bodyObj: { ativo },
          },
          String(req.headers['x-idempotency-key'] || '') || null,
        );
        if (!r.ok) {
          return enviar(res, 502, { erro: `Falha ao sincronizar status no Trâmite: ${r.data?.erro || r.status}` });
        }
      }

      const upd = (
        await pool.query(
          `UPDATE public.basesys_assinaturas
           SET status = COALESCE($2, status),
               plano_id = COALESCE($3, plano_id),
               atualizado_em = now()
           WHERE id = $1 RETURNING *`,
          [id, corpo.status || null, corpo.plano_id || null],
        )
      ).rows[0];
      await registrarAuditoria(admin, 'assinatura.atualizar', 'basesys_assinaturas', id, atual.sistema, corpo);
      return enviar(res, 200, { assinatura: upd });
    }

    // Faturas centrais
    if (caminho === '/api/basesys-admin/faturas' && req.method === 'GET') {
      const faturas = (await pool.query('SELECT * FROM public.basesys_faturas ORDER BY criado_em DESC LIMIT 200')).rows;
      return enviar(res, 200, { faturas });
    }

    if (caminho === '/api/basesys-admin/faturas' && req.method === 'POST') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const sis = corpo.sistema || corpo.sistema_codigo || 'nexaerp';
      const metodo = corpo.metodo || corpo.forma_pagamento || 'pix';
      const f = (
        await pool.query(
          `INSERT INTO public.basesys_faturas (assinatura_id, sistema, cliente_externo_id, cliente_nome, cliente_email, descricao, valor, metodo, vencimento)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            corpo.assinatura_id || null,
            sis,
            corpo.cliente_externo_id || null,
            corpo.cliente_nome,
            corpo.cliente_email || null,
            corpo.descricao || null,
            Number(corpo.valor),
            metodo,
            corpo.vencimento || null,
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
      const nivel = ['superadmin', 'admin', 'financeiro', 'suporte'].includes(corpo.nivel) ? corpo.nivel : 'suporte';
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
        const sincronizacao = await sincronizarAtivacaoPorFatura(fatura, admin.email);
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
      const sincronizacao = await sincronizarAtivacaoPorFatura(fatura, admin.email);
      return enviar(res, 200, { fatura, origem: 'provedor', sincronizacao });
    }

    const faturaPatchMatch = caminho.match(/^\/api\/basesys-admin\/faturas\/([^/]+)$/);
    if (faturaPatchMatch && req.method === 'PATCH') {
      exigirPermissao(admin, 'canOperateFinanceiro');
      const corpo = await lerJson(req);
      const metodo = corpo.metodo ?? corpo.forma_pagamento ?? null;
      const { rows } = await pool.query(
        `UPDATE public.basesys_faturas
            SET status = COALESCE($1, status),
                metodo = COALESCE($2, metodo),
                pago_em = CASE WHEN $1 = 'pago' THEN COALESCE(pago_em, NOW()) ELSE pago_em END
          WHERE id = $3
          RETURNING *`,
        [corpo.status ?? null, metodo, faturaPatchMatch[1]],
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

    // Proxy Seguro -> Trâmite (/api/basesys-admin/tramite/* -> TRAMITE_API_URL/api/basesys/*)
    if (caminho.startsWith('/api/basesys-admin/tramite/')) {
      const sub = caminho.replace('/api/basesys-admin/tramite', '/api/basesys');
      const corpo = ['GET', 'HEAD'].includes(req.method) ? null : await lerJson(req);
      if (req.method !== 'GET') exigirPermissao(admin, 'canManageEmpresas');
      const r = await chamarServico(
        'tramite',
        `${req.method} ${sub}`,
        `${TRAMITE_API_URL}${sub}${url.search}`,
        {
          method: req.method,
          headers: { 'Content-Type': 'application/json', 'X-BaseSys-Key': TRAMITE_BASESYS_KEY },
          body: corpo ? JSON.stringify(corpo) : undefined,
          bodyObj: corpo || {},
        },
        String(req.headers['x-idempotency-key'] || '') || null,
      );
      if (req.method !== 'GET' && r.ok) {
        const escMatch = sub.match(/^\/api\/basesys\/escritorios\/(\d+)/);
        const escId = escMatch ? escMatch[1] : r.data?.escritorio?.id ? String(r.data.escritorio.id) : null;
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

    // Proxy Seguro -> NexaERP (/api/basesys-admin/nexaerp/* -> NEXAERP_API_URL/api/*)
    if (caminho.startsWith('/api/basesys-admin/nexaerp/')) {
      const sub = caminho.replace('/api/basesys-admin/nexaerp', '/api');
      const corpo = ['GET', 'HEAD'].includes(req.method) ? null : await lerJson(req);
      if (req.method !== 'GET') exigirPermissao(admin, 'canManageEmpresas');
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
    const status = err?.status || 500;
    return enviar(res, status, { erro: err?.message || 'Erro interno no backend da BaseSys.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`BaseSys Admin Backend em http://${HOST}:${PORT}`);
});
