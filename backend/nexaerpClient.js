// Cliente Assinado BaseSys -> NexaERP (/api/basesys/*)
// Compatível byte-a-byte com nexaerp-backend/src/basesys/basesys-actor.util.ts e BaseSysServiceGuard.
import crypto from 'node:crypto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;
const VALID_NIVEIS = new Set(['superadmin', 'admin', 'financeiro', 'suporte', 'servico_financeiro']);
const ALLOWED_SERVICE_IDS = new Set(['basesys-webhook-worker', 'basesys-billing-scheduler']);
const MIN_SIGNING_SECRET_BYTES = 32;
const DEFAULT_ASSERTION_TTL_SECONDS = 30;
const MAX_ASSERTION_TTL_SECONDS = 120;

export const SERVICE_ACTOR_IDS = Object.freeze({
  'basesys-webhook-worker': String(
    process.env.BASESYS_WEBHOOK_ACTOR_ID || 'b5a00001-0000-4000-8000-000000000001',
  ).trim(),
  'basesys-billing-scheduler': String(
    process.env.BASESYS_SCHEDULER_ACTOR_ID || 'b5a00002-0000-4000-8000-000000000002',
  ).trim(),
});

export function criarAtorTecnicoBaseSys(serviceId) {
  const sid = String(serviceId || '').trim().toLowerCase();
  if (!ALLOWED_SERVICE_IDS.has(sid)) {
    throw Object.assign(new Error(`Identidade técnica BaseSys não autorizada: ${serviceId}`), {
      status: 403,
    });
  }
  const actorId = SERVICE_ACTOR_IDS[sid];
  if (!UUID_REGEX.test(actorId)) {
    throw Object.assign(new Error(`UUID inválido configurado para serviço técnico ${sid}.`), {
      status: 500,
    });
  }
  return {
    id: actorId,
    email: `${sid}@service.basesys.internal`,
    nivel: 'servico_financeiro',
    actor_type: 'service',
    service_id: sid,
  };
}

export function canonicalizeJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`).join(',')}}`;
}

export function computePayloadHash(payload) {
  return crypto.createHash('sha256').update(canonicalizeJson(payload)).digest('hex');
}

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
 * Decodifica e valida o segredo dedicado HMAC para assertions BaseSys -> NexaERP.
 * Fail-closed: sem fallback para NEXAERP_BASESYS_KEY; exige >= 32 bytes reais.
 */
export function resolveNexaActorSecret(env = process.env, overrideRaw = undefined, apiKeyOverride = undefined) {
  const dedicated = String(
    overrideRaw !== undefined
      ? overrideRaw
      : env.NEXAERP_BASESYS_ACTOR_SECRET || env.BASESYS_ACTOR_SIGNING_SECRET || '',
  ).trim();

  if (!dedicated) {
    return {
      ok: false,
      reason: 'NEXAERP_BASESYS_ACTOR_SECRET não configurada no servidor BaseSys.',
    };
  }

  const apiKey = String(
    apiKeyOverride !== undefined ? apiKeyOverride : env.NEXAERP_BASESYS_KEY || '',
  ).trim();

  if (apiKey && safeEqualStrings(dedicated, apiKey)) {
    return {
      ok: false,
      reason: 'NEXAERP_BASESYS_ACTOR_SECRET não pode ser idêntica a NEXAERP_BASESYS_KEY.',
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
      if (
        candidate.length > 0 &&
        candidate.toString('base64').replace(/=+$/, '') === normNoPad
      ) {
        decoded = candidate;
      }
    }
  }

  if (!decoded) {
    return {
      ok: false,
      reason: 'Formato de NEXAERP_BASESYS_ACTOR_SECRET inválido. Utilize Hexadecimal ou Base64/Base64URL canônico.',
    };
  }

  if (decoded.length < MIN_SIGNING_SECRET_BYTES) {
    return {
      ok: false,
      reason: `NEXAERP_BASESYS_ACTOR_SECRET insuficiente: mínimo de ${MIN_SIGNING_SECRET_BYTES} bytes reais após decodificação.`,
    };
  }

  if (apiKey) {
    const apiBuf = Buffer.from(apiKey, 'utf8');
    if (decoded.length === apiBuf.length && crypto.timingSafeEqual(decoded, apiBuf)) {
      return {
        ok: false,
        reason: 'NEXAERP_BASESYS_ACTOR_SECRET não pode equivaler a NEXAERP_BASESYS_KEY.',
      };
    }
  }

  return { ok: true, secret: decoded };
}

export function signNexaActorAssertion(claims, secretBuf) {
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
    ...(claims.target_empresa_id ? { target_empresa_id: String(claims.target_empresa_id).trim() } : {}),
    ...(claims.basesys_cliente_id ? { basesys_cliente_id: String(claims.basesys_cliente_id).trim() } : {}),
    ...(claims.idempotency_key ? { idempotency_key: String(claims.idempotency_key).trim() } : {}),
    ...(claims.payload_hash ? { payload_hash: String(claims.payload_hash).trim().toLowerCase() } : {}),
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secretBuf).update(encoded).digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function gerarIdempotencyKeyBaseSys(prefixo = 'bs') {
  const cleanPrefix = String(prefixo || 'bs')
    .toLowerCase()
    .replace(/[^a-z0-9._:-]/g, '')
    .slice(0, 24) || 'bs';
  return `${cleanPrefix}-${crypto.randomUUID()}`;
}

export function normalizarIdempotencyKey(raw, prefixoFallback = 'bs') {
  const candidate = String(raw || '').trim();
  if (candidate && IDEMPOTENCY_KEY_REGEX.test(candidate)) {
    return candidate;
  }
  if (candidate) {
    throw Object.assign(
      new Error('Cabeçalho X-Idempotency-Key inválido (8 a 128 chars: letras, números, ., _, :, -).'),
      { status: 400 },
    );
  }
  return gerarIdempotencyKeyBaseSys(prefixoFallback);
}

/**
 * Executa chamada autenticada e assinada ao contrato /api/basesys/* do NexaERP.
 * Registra rastreabilidade em basesys_integracao_logs e jamais retorna falso sucesso.
 */
export async function chamarNexaBaseSys({
  pool,
  baseUrl,
  apiKey,
  actorSecretRaw,
  admin,
  method = 'GET',
  path,
  query = '',
  body = undefined,
  targetEmpresaId = undefined,
  basesysClienteId = undefined,
  idempotencyKey = undefined,
  operacao = undefined,
  timeoutMs = 10000,
  fetchImpl = fetch,
}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  const isWrite = !['GET', 'HEAD'].includes(upperMethod);
  const cleanPath = String(path || '').split('?')[0];
  const fullQuery = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const cleanKey = String(apiKey || '').trim();

  if (!cleanBase || !cleanKey) {
    return {
      ok: false,
      status: 503,
      data: { erro: 'Integração NexaERP não configurada (NEXAERP_API_URL / NEXAERP_BASESYS_KEY).' },
      idempotencyKey: null,
      timeout: false,
    };
  }

  const secretRes = resolveNexaActorSecret(process.env, actorSecretRaw, cleanKey);
  if (!secretRes.ok) {
    return {
      ok: false,
      status: 503,
      data: { erro: secretRes.reason },
      idempotencyKey: null,
      timeout: false,
    };
  }

  // Exigir identidade verificável (administrador humano ou ator técnico de serviço restrito)
  const adminId = String(admin?.id || '').trim();
  const adminEmail = String(admin?.email || '').trim().toLowerCase();
  const adminNivel = String(admin?.nivel || '').trim().toLowerCase();
  const actorType = admin?.actor_type ? String(admin.actor_type).trim().toLowerCase() : 'admin';
  const serviceId = admin?.service_id ? String(admin.service_id).trim().toLowerCase() : null;

  if (!UUID_REGEX.test(adminId) || !adminEmail.includes('@') || !VALID_NIVEIS.has(adminNivel)) {
    return {
      ok: false,
      status: 403,
      data: { erro: 'Identidade autenticada de administrador ou serviço BaseSys obrigatória para comandar o NexaERP.' },
      idempotencyKey: null,
      timeout: false,
    };
  }
  if (actorType === 'service' || adminNivel === 'servico_financeiro') {
    if (
      actorType !== 'service' ||
      adminNivel !== 'servico_financeiro' ||
      !serviceId ||
      !ALLOWED_SERVICE_IDS.has(serviceId) ||
      adminEmail !== `${serviceId}@service.basesys.internal`
    ) {
      return {
        ok: false,
        status: 403,
        data: { erro: 'Identidade técnica de serviço BaseSys inválida ou inconsistente.' },
        idempotencyKey: null,
        timeout: false,
      };
    }
    if (!targetEmpresaId || !UUID_REGEX.test(String(targetEmpresaId).trim())) {
      return {
        ok: false,
        status: 403,
        data: { erro: 'Ator técnico de serviço exige targetEmpresaId válido (escopo mínimo por empresa).' },
        idempotencyKey: null,
        timeout: false,
      };
    }
  }

  let effectiveIdem = null;
  let payloadHash = undefined;
  const effectiveBody = isWrite ? (body !== undefined ? body : {}) : undefined;

  if (isWrite) {
    try {
      effectiveIdem = normalizarIdempotencyKey(idempotencyKey, 'bs-nexa');
    } catch (err) {
      return {
        ok: false,
        status: err.status || 400,
        data: { erro: err.message },
        idempotencyKey: null,
        timeout: false,
      };
    }
    payloadHash = computePayloadHash(effectiveBody);
  }

  const assertion = signNexaActorAssertion(
    {
      admin_id: adminId,
      admin_email: adminEmail,
      nivel: adminNivel,
      ...(actorType === 'service' ? { actor_type: 'service', service_id: serviceId } : {}),
      method: upperMethod,
      path: cleanPath,
      ...(targetEmpresaId ? { target_empresa_id: String(targetEmpresaId).trim() } : {}),
      ...(basesysClienteId ? { basesys_cliente_id: String(basesysClienteId).trim() } : {}),
      ...(effectiveIdem ? { idempotency_key: effectiveIdem, payload_hash: payloadHash } : {}),
    },
    secretRes.secret,
  );

  const headers = {
    'X-BaseSys-Key': cleanKey,
    'X-BaseSys-Actor-Token': assertion,
  };
  if (isWrite) {
    headers['Content-Type'] = 'application/json';
    headers['X-Idempotency-Key'] = effectiveIdem;
  }

  const opName = operacao || `${upperMethod} ${cleanPath}`;
  let logId = null;
  if (pool) {
    try {
      const ins = await pool.query(
        `INSERT INTO public.basesys_integracao_logs (sistema, operacao, idempotency_key, status, payload)
         VALUES ('nexaerp', $1, $2, 'pendente', $3)
         ON CONFLICT (sistema, operacao, idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET status = 'pendente', erro = NULL, payload = EXCLUDED.payload
         RETURNING id`,
        [opName, effectiveIdem, JSON.stringify(effectiveBody ?? {})],
      );
      logId = ins.rows[0]?.id ?? null;
    } catch {
      /* log opcional não deve mascarar resposta do serviço */
    }
  }

  try {
    const res = await fetchImpl(`${cleanBase}${cleanPath}${fullQuery}`, {
      method: upperMethod,
      headers,
      body: isWrite ? JSON.stringify(effectiveBody) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok;
    const errText = ok
      ? null
      : String(
          (Array.isArray(data?.message) ? data.message.join(', ') : data?.message) ||
            data?.erro ||
            data?.error ||
            `HTTP ${res.status}`,
        ).slice(0, 500);

    if (pool && logId) {
      await pool
        .query(
          `UPDATE public.basesys_integracao_logs
              SET status = $2, http_status = $3, resposta = $4, erro = $5
            WHERE id = $1`,
          [logId, ok ? 'confirmada' : 'falha', res.status, JSON.stringify(data), errText],
        )
        .catch(() => null);
    }

    return {
      ok,
      status: res.status,
      data: ok ? data : { ...data, erro: errText },
      idempotencyKey: effectiveIdem,
      timeout: false,
    };
  } catch (err) {
    const isTimeout =
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      /timeout|ETIMEDOUT|aborted/i.test(String(err?.code || err?.message || ''));
    const msg = isTimeout
      ? 'Tempo limite excedido ao aguardar confirmação do NexaERP. Reprocesse com a mesma chave de idempotência.'
      : err instanceof Error
        ? err.message
        : 'Falha de comunicação com o NexaERP.';

    if (pool && logId) {
      await pool
        .query(
          `UPDATE public.basesys_integracao_logs
              SET status = 'falha', http_status = $2, erro = $3
            WHERE id = $1`,
          [logId, isTimeout ? 504 : 502, msg.slice(0, 500)],
        )
        .catch(() => null);
    }

    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      data: { erro: msg, timeout: isTimeout, idempotency_key: effectiveIdem },
      idempotencyKey: effectiveIdem,
      timeout: isTimeout,
    };
  }
}
