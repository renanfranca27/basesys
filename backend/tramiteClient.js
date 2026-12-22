// Cliente Assinado BaseSys -> Trâmite (/api/basesys/*)
// Espelho arquitetural de nexaerpClient.js (HMAC-SHA256 + JTI + Idempotência + Logs).
import crypto from 'node:crypto';
import {
  canonicalizeJson,
  computePayloadHash,
  criarAtorTecnicoBaseSys,
  gerarIdempotencyKeyBaseSys,
  normalizarIdempotencyKey,
} from './nexaerpClient.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_NIVEIS = new Set(['superadmin', 'admin', 'financeiro', 'suporte', 'servico_financeiro']);
const ALLOWED_SERVICE_IDS = new Set(['basesys-webhook-worker', 'basesys-billing-scheduler']);
const MIN_SIGNING_SECRET_BYTES = 32;
const DEFAULT_ASSERTION_TTL_SECONDS = 30;
const MAX_ASSERTION_TTL_SECONDS = 120;

export {
  canonicalizeJson,
  computePayloadHash,
  criarAtorTecnicoBaseSys,
  gerarIdempotencyKeyBaseSys,
  normalizarIdempotencyKey,
};

function safeEqualStrings(aRaw, bRaw) {
  const a = Buffer.from(String(aRaw || ''));
  const b = Buffer.from(String(bRaw || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Decodifica e valida TRAMITE_BASESYS_ACTOR_SECRET (ou BASESYS_ACTOR_SIGNING_SECRET).
 * Fail-closed: sem fallback para TRAMITE_BASESYS_KEY; exige >= 32 bytes reais.
 */
export function resolveTramiteActorSecret(env = process.env, overrideRaw = undefined, apiKeyOverride = undefined) {
  const dedicated = String(
    overrideRaw !== undefined
      ? overrideRaw
      : env.TRAMITE_BASESYS_ACTOR_SECRET || env.BASESYS_ACTOR_SIGNING_SECRET || '',
  ).trim();

  if (!dedicated) {
    return {
      ok: false,
      reason: 'TRAMITE_BASESYS_ACTOR_SECRET não configurada no servidor BaseSys.',
    };
  }

  const apiKey = String(
    apiKeyOverride !== undefined ? apiKeyOverride : env.TRAMITE_BASESYS_KEY || '',
  ).trim();

  if (apiKey && safeEqualStrings(dedicated, apiKey)) {
    return {
      ok: false,
      reason: 'TRAMITE_BASESYS_ACTOR_SECRET não pode ser idêntica a TRAMITE_BASESYS_KEY.',
    };
  }

  let decoded = null;
  if (/^[0-9a-f]+$/i.test(dedicated) && dedicated.length % 2 === 0) {
    decoded = Buffer.from(dedicated, 'hex');
  } else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(dedicated)) {
    const norm = dedicated.replace(/-/g, '+').replace(/_/g, '/');
    const normNoPad = norm.replace(/=+$/, '');
    if (normNoPad.length % 4 !== 1) {
      const padLen = (4 - (normNoPad.length % 4)) % 4;
      const candidate = Buffer.from(normNoPad + '='.repeat(padLen), 'base64');
      if (candidate.length > 0 && candidate.toString('base64').replace(/=+$/, '') === normNoPad) {
        decoded = candidate;
      }
    }
  }

  if (!decoded) {
    return {
      ok: false,
      reason: 'Formato de TRAMITE_BASESYS_ACTOR_SECRET inválido. Utilize Hexadecimal ou Base64/Base64URL canônico.',
    };
  }

  if (decoded.length < MIN_SIGNING_SECRET_BYTES) {
    return {
      ok: false,
      reason: `TRAMITE_BASESYS_ACTOR_SECRET insuficiente: mínimo de ${MIN_SIGNING_SECRET_BYTES} bytes reais após decodificação.`,
    };
  }

  if (apiKey) {
    const apiBuf = Buffer.from(apiKey, 'utf8');
    if (decoded.length === apiBuf.length && crypto.timingSafeEqual(decoded, apiBuf)) {
      return {
        ok: false,
        reason: 'TRAMITE_BASESYS_ACTOR_SECRET não pode equivaler a TRAMITE_BASESYS_KEY.',
      };
    }
  }

  return { ok: true, secret: decoded };
}

export function signTramiteActorAssertion(claims, secretBuf) {
  const now = Math.floor(Date.now() / 1000);
  const iat = claims.iat ?? now;
  const ttl = Math.min(MAX_ASSERTION_TTL_SECONDS, Math.max(1, claims.ttlSeconds ?? DEFAULT_ASSERTION_TTL_SECONDS));
  const exp = claims.exp ?? iat + ttl;
  const jti = claims.jti ?? crypto.randomUUID();
  const payload = {
    v: 1,
    admin_id: String(claims.admin_id).trim(),
    admin_email: String(claims.admin_email).trim().toLowerCase(),
    nivel: String(claims.nivel).trim().toLowerCase(),
    ...(claims.actor_type ? { actor_type: String(claims.actor_type).trim().toLowerCase() } : {}),
    ...(claims.service_id ? { service_id: String(claims.service_id).trim().toLowerCase() } : {}),
    iat,
    exp,
    jti,
    method: String(claims.method || '').trim().toUpperCase(),
    path: String(claims.path || '').trim(),
    ...(claims.target_escritorio_id ? { target_escritorio_id: String(claims.target_escritorio_id).trim() } : {}),
    ...(claims.basesys_cliente_id ? { basesys_cliente_id: String(claims.basesys_cliente_id).trim() } : {}),
    ...(claims.idempotency_key ? { idempotency_key: String(claims.idempotency_key).trim() } : {}),
    ...(claims.payload_hash ? { payload_hash: String(claims.payload_hash).trim().toLowerCase() } : {}),
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secretBuf).update(encoded).digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

/**
 * Executa chamada autenticada e assinada ao contrato /api/basesys/* do Trâmite.
 * Registra rastreabilidade em basesys_integracao_logs e jamais expõe segredos.
 */
export async function chamarTramiteBaseSys({
  pool,
  baseUrl,
  apiKey,
  actorSecretRaw,
  admin,
  method = 'GET',
  path,
  query = '',
  body = undefined,
  targetEscritorioId = undefined,
  basesysClienteId = undefined,
  idempotencyKey = undefined,
  operacao = undefined,
  timeoutMs = 10000,
  fetchImpl = fetch,
}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  const isWrite = !['GET', 'HEAD'].includes(upperMethod);
  const cleanPath = String(path || '').split('?')[0].replace(/\/+$/, '') || '/';
  const fullQuery = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const cleanKey = String(apiKey || '').trim();

  if (!cleanBase || !cleanKey) {
    return {
      ok: false,
      status: 503,
      data: { erro: 'Integração Trâmite não configurada (TRAMITE_API_URL / TRAMITE_BASESYS_KEY).' },
      idempotencyKey: null,
      timeout: false,
    };
  }

  const secretRes = resolveTramiteActorSecret(process.env, actorSecretRaw, cleanKey);
  if (!secretRes.ok) {
    return {
      ok: false,
      status: 503,
      data: { erro: secretRes.reason },
      idempotencyKey: null,
      timeout: false,
    };
  }

  const adminId = String(admin?.id || '').trim();
  const adminEmail = String(admin?.email || '').trim().toLowerCase();
  const adminNivel = String(admin?.nivel || '').trim().toLowerCase();
  const actorType = admin?.actor_type ? String(admin.actor_type).trim().toLowerCase() : 'human';
  const serviceId = admin?.service_id ? String(admin.service_id).trim().toLowerCase() : null;

  if (!UUID_REGEX.test(adminId) || !adminEmail || !VALID_NIVEIS.has(adminNivel)) {
    return {
      ok: false,
      status: 403,
      data: { erro: 'Identidade autenticada de administrador/serviço BaseSys inválida para chamar o Trâmite.' },
      idempotencyKey: null,
      timeout: false,
    };
  }

  if (actorType === 'service' && (adminNivel !== 'servico_financeiro' || !serviceId || !ALLOWED_SERVICE_IDS.has(serviceId))) {
    return {
      ok: false,
      status: 403,
      data: { erro: 'Identidade técnica de serviço BaseSys não autorizada.' },
      idempotencyKey: null,
      timeout: false,
    };
  }

  const cleanIdem = isWrite ? normalizarIdempotencyKey(idempotencyKey, 'bs-tr') : null;
  const payloadObj = isWrite ? (body ?? {}) : undefined;
  const payloadHash = isWrite ? computePayloadHash(payloadObj) : undefined;

  const assertionToken = signTramiteActorAssertion(
    {
      admin_id: adminId,
      admin_email: adminEmail,
      nivel: adminNivel,
      ...(actorType === 'service' ? { actor_type: 'service', service_id: serviceId } : {}),
      method: upperMethod,
      path: cleanPath,
      ...(targetEscritorioId !== undefined && targetEscritorioId !== null && String(targetEscritorioId).trim() !== ''
        ? { target_escritorio_id: String(targetEscritorioId).trim() }
        : {}),
      ...(basesysClienteId ? { basesys_cliente_id: String(basesysClienteId).trim() } : {}),
      ...(cleanIdem ? { idempotency_key: cleanIdem } : {}),
      ...(payloadHash ? { payload_hash: payloadHash } : {}),
    },
    secretRes.secret,
  );

  const headers = {
    'X-BaseSys-Key': cleanKey,
    'X-BaseSys-Actor-Token': assertionToken,
  };
  if (isWrite) {
    headers['Content-Type'] = 'application/json';
    headers['X-Idempotency-Key'] = cleanIdem;
  }

  const opLabel = operacao || `${upperMethod} ${cleanPath}`;
  let statusHttp = 0;
  let sucesso = false;
  let erroTexto = null;
  let data = {};
  let timeout = false;

  const sanitizarParaLog = (obj) => {
    if (!obj || typeof obj !== 'object') return {};
    const copy = Array.isArray(obj) ? obj.map(sanitizarParaLog) : { ...obj };
    if (!Array.isArray(copy)) {
      for (const k of ['senha', 'senha_provisoria', 'password', 'token', 'secret']) {
        if (k in copy) copy[k] = '[REDACTED]';
      }
    }
    return copy;
  };

  try {
    const res = await fetchImpl(`${cleanBase}${cleanPath}${fullQuery}`, {
      method: upperMethod,
      headers,
      body: isWrite ? JSON.stringify(payloadObj) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    statusHttp = res.status;
    data = await res.json().catch(() => ({}));
    sucesso = res.ok;
    if (!sucesso) {
      erroTexto = String(data?.erro || data?.message || `HTTP ${res.status}`).slice(0, 500);
    }
  } catch (err) {
    const isAbort = err?.name === 'TimeoutError' || err?.name === 'AbortError' || /timeout|aborted/i.test(String(err?.message || ''));
    timeout = isAbort;
    statusHttp = isAbort ? 504 : 502;
    erroTexto = isAbort
      ? 'Timeout ao aguardar resposta do Trâmite (resultado pode ter sido efetivado; seguro reprocessar com mesma chave).'
      : 'Serviço Trâmite indisponível no momento.';
    data = { erro: erroTexto, timeout: isAbort, ...(cleanIdem ? { idempotency_key: cleanIdem } : {}) };
  }

  if (pool) {
    const payloadLog = sanitizarParaLog({ path: cleanPath, method: upperMethod, ...(isWrite ? payloadObj : {}) });
    const respostaLog = sanitizarParaLog(data);
    await pool
      .query(
        `INSERT INTO public.basesys_integracao_logs
           (sistema, operacao, idempotency_key, status, http_status, payload, resposta, erro)
         VALUES ('tramite', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
         ON CONFLICT (sistema, operacao, idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET
           status = EXCLUDED.status,
           http_status = EXCLUDED.http_status,
           resposta = EXCLUDED.resposta,
           erro = EXCLUDED.erro`,
        [
          opLabel.slice(0, 120),
          cleanIdem,
          sucesso ? 'confirmada' : 'falha',
          statusHttp || null,
          JSON.stringify(payloadLog),
          JSON.stringify(respostaLog),
          erroTexto,
        ],
      )
      .catch(() => null);
  }

  return {
    ok: sucesso,
    status: statusHttp,
    data,
    idempotencyKey: cleanIdem,
    timeout,
  };
}
