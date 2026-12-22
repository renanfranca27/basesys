// Motor Financeiro Central da BaseSys
// Substitui schedulers autônomos legados dos produtos.
// Toda decisão comercial (lembrete, vencimento, inadimplência, carência e bloqueio)
// parte exclusivamente do banco central BaseSys e comanda NexaERP e Trâmite via API
// assinada com a identidade técnica `basesys-billing-scheduler`.
import { chamarNexaBaseSys, criarAtorTecnicoBaseSys } from './nexaerpClient.js';
import { chamarTramiteBaseSys } from './tramiteClient.js';

function parseIsoDateOnly(raw) {
  if (!raw) return null;
  const s = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function executarRotinaFinanceiraCentral({
  pool,
  nexaApiUrl,
  nexaApiKey,
  nexaActorSecret,
  tramiteApiUrl,
  tramiteApiKey,
  tramiteActorSecret,
  fetchImpl = fetch,
  trigger = 'cron_basesys',
  admin = null,
  referenciaData = null,
}) {
  const erros = [];
  let lembretesEnviados = 0;
  let assinaturasEmCarencia = 0;
  let empresasBloqueadas = 0;
  let pendentesSync = 0;

  let diasBloqueio = 5;
  let avisarAntes = 5;
  let ativarLembretes = true;

  try {
    const cfgRows = (
      await pool.query(
        `SELECT chave, valor FROM public.basesys_configuracoes WHERE chave IN ('financeiro', 'ativar_lembretes')`,
      )
    ).rows;
    for (const row of cfgRows) {
      if (row.chave === 'financeiro' && row.valor && typeof row.valor === 'object') {
        const db = Number.parseInt(String(row.valor.diasBloqueio ?? ''), 10);
        if (Number.isFinite(db) && db >= 0) diasBloqueio = db;
        const aa = Number.parseInt(String(row.valor.avisarAntes ?? ''), 10);
        if (Number.isFinite(aa) && aa >= 0) avisarAntes = aa;
      }
      if (row.chave === 'ativar_lembretes' && typeof row.valor === 'boolean') {
        ativarLembretes = row.valor;
      }
    }
  } catch (err) {
    erros.push(`configuracoes: ${err?.message || 'erro'}`);
  }

  const hoje = parseIsoDateOnly(referenciaData) || parseIsoDateOnly(new Date());
  const hojeStr = hoje.toISOString().slice(0, 10);
  const serviceActor = criarAtorTecnicoBaseSys('basesys-billing-scheduler');

  const assinaturas = (
    await pool.query(`
      SELECT
        a.id,
        a.cliente_id,
        a.sistema,
        a.plano_id,
        a.cliente_externo_id,
        a.cliente_nome,
        a.cliente_email,
        a.status,
        a.ciclo_cobranca,
        a.valor_mensal,
        a.valor_contratado,
        a.proximo_vencimento,
        p.nome AS plano_nome,
        p.valor_mensal AS plano_valor_mensal,
        v.id AS vinculo_id,
        v.status AS vinculo_status
      FROM public.basesys_assinaturas a
      LEFT JOIN public.basesys_planos p ON p.id = a.plano_id
      LEFT JOIN public.basesys_cliente_vinculos v
        ON v.sistema = a.sistema AND v.externo_id = a.cliente_externo_id
      WHERE a.sistema IN ('nexaerp', 'tramite')
        AND a.status IN ('ativa', 'pendente')
        AND a.proximo_vencimento IS NOT NULL
      ORDER BY a.proximo_vencimento ASC, a.criado_em ASC
    `)
  ).rows;

  const auditActorId = admin?.id || null;
  const auditActorEmail = admin?.email || serviceActor.email;

  async function auditar(sistema, acao, entidade, entidadeId, detalhes) {
    await pool
      .query(
        `INSERT INTO public.basesys_auditoria (admin_id, admin_email, acao, sistema, entidade, entidade_id, detalhes)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          auditActorId,
          auditActorEmail,
          acao,
          sistema,
          entidade,
          String(entidadeId),
          JSON.stringify({ trigger, service_id: serviceActor.service_id, ...detalhes }),
        ],
      )
      .catch(() => null);
  }

  for (const ass of assinaturas) {
    const venc = parseIsoDateOnly(ass.proximo_vencimento);
    if (!venc) continue;
    const diffDias = Math.round((venc.getTime() - hoje.getTime()) / (24 * 60 * 60 * 1000));
    const valorRef = Number(ass.valor_contratado ?? ass.valor_mensal ?? ass.plano_valor_mensal ?? 0);
    const vencStr = venc.toISOString().slice(0, 10);
    const isTramite = ass.sistema === 'tramite';

    try {
      // A. Lembrete pré-vencimento (somente via contrato oficial do produto, sem ler fatura local)
      if (ativarLembretes && ass.cliente_email && ass.cliente_externo_id && diffDias >= 0 && diffDias <= avisarAntes) {
        const notifBody = {
          tipo: 'LEMBRETE_VENCIMENTO',
          destinatario: ass.cliente_email,
          assunto: `Lembrete de Vencimento: assinatura vence ${diffDias === 0 ? 'hoje' : `em ${diffDias} dia(s)`}`,
          valor: valorRef,
          vencimento: vencStr,
          planoNome: ass.plano_nome || (isTramite ? 'Plano Trâmite' : 'Plano NexaERP'),
          origemDecisao: 'basesys_billing_scheduler',
        };
        const notifRes = isTramite
          ? await chamarTramiteBaseSys({
              pool,
              baseUrl: tramiteApiUrl,
              apiKey: tramiteApiKey,
              actorSecretRaw: tramiteActorSecret,
              admin: serviceActor,
              method: 'POST',
              path: `/api/basesys/escritorios/${encodeURIComponent(ass.cliente_externo_id)}/notificar-cobranca`,
              body: notifBody,
              targetEscritorioId: ass.cliente_externo_id,
              idempotencyKey: `bs-bill-lemb-${ass.id}-${hojeStr}`,
              operacao: `billing.lembrete.${ass.id}`,
              fetchImpl,
            })
          : await chamarNexaBaseSys({
              pool,
              baseUrl: nexaApiUrl,
              apiKey: nexaApiKey,
              actorSecretRaw: nexaActorSecret,
              admin: serviceActor,
              method: 'POST',
              path: `/api/basesys/empresas/${encodeURIComponent(ass.cliente_externo_id)}/notificar-cobranca`,
              body: notifBody,
              targetEmpresaId: ass.cliente_externo_id,
              idempotencyKey: `bs-bill-lemb-${ass.id}-${hojeStr}`,
              operacao: `billing.lembrete.${ass.id}`,
              fetchImpl,
            });
        if (notifRes.ok) {
          lembretesEnviados++;
          await auditar(ass.sistema, 'billing.lembrete_enviado', 'basesys_assinaturas', ass.id, {
            cliente_externo_id: ass.cliente_externo_id,
            diff_dias: diffDias,
            idempotente: Boolean(notifRes.data?.idempotente),
          });
        } else {
          erros.push(`lembrete ${ass.id}: ${notifRes.data?.erro || `HTTP ${notifRes.status}`}`);
        }
      }

      // B. Carência pós-vencimento: faturas pendentes vencidas -> vencida; assinatura ativa -> pendente
      if (diffDias < 0 && diffDias >= -diasBloqueio) {
        await pool.query(
          `UPDATE public.basesys_faturas
              SET status = 'vencida'
            WHERE assinatura_id = $1
              AND status = 'pendente'
              AND vencimento < $2::date`,
          [ass.id, hojeStr],
        );
        if (ass.status === 'ativa') {
          await pool.query(
            `UPDATE public.basesys_assinaturas
                SET status = 'pendente',
                    atualizado_em = NOW()
              WHERE id = $1 AND status = 'ativa'`,
            [ass.id],
          );
          assinaturasEmCarencia++;
          await auditar(ass.sistema, 'billing.carencia_inadimplencia', 'basesys_assinaturas', ass.id, {
            cliente_externo_id: ass.cliente_externo_id,
            dias_atraso: Math.abs(diffDias),
            dias_bloqueio: diasBloqueio,
          });
        }
      }

      // C. Bloqueio por inadimplência após tolerância `diasBloqueio`
      if (diffDias < -diasBloqueio) {
        await pool.query(
          `UPDATE public.basesys_faturas
              SET status = 'vencida'
            WHERE assinatura_id = $1
              AND status = 'pendente'`,
          [ass.id],
        );
        await pool.query(
          `UPDATE public.basesys_assinaturas
              SET status = 'suspensa',
                  sync_estado = 'pendente_sync',
                  atualizado_em = NOW()
            WHERE id = $1 AND status IN ('ativa', 'pendente')`,
          [ass.id],
        );

        const blqKey = `bs-bill-bloq-${ass.id}-${hojeStr}`;
        const blqBody = {
          status: 'bloqueada',
          motivo: `Bloqueio por inadimplência (${Math.abs(diffDias)} dias de atraso; tolerância ${diasBloqueio}d)`,
          origemDecisao: 'basesys_billing_scheduler',
        };
        const blqRes = isTramite
          ? await chamarTramiteBaseSys({
              pool,
              baseUrl: tramiteApiUrl,
              apiKey: tramiteApiKey,
              actorSecretRaw: tramiteActorSecret,
              admin: serviceActor,
              method: 'PATCH',
              path: `/api/basesys/escritorios/${encodeURIComponent(ass.cliente_externo_id)}/status`,
              body: blqBody,
              targetEscritorioId: ass.cliente_externo_id,
              idempotencyKey: blqKey,
              operacao: `billing.bloqueio.${ass.id}`,
              fetchImpl,
            })
          : await chamarNexaBaseSys({
              pool,
              baseUrl: nexaApiUrl,
              apiKey: nexaApiKey,
              actorSecretRaw: nexaActorSecret,
              admin: serviceActor,
              method: 'PATCH',
              path: `/api/basesys/empresas/${encodeURIComponent(ass.cliente_externo_id)}/status`,
              body: blqBody,
              targetEmpresaId: ass.cliente_externo_id,
              idempotencyKey: blqKey,
              operacao: `billing.bloqueio.${ass.id}`,
              fetchImpl,
            });

        if (blqRes.ok) {
          empresasBloqueadas++;
          await pool.query(
            `UPDATE public.basesys_assinaturas
                SET sync_estado = 'sincronizado',
                    sync_erro = NULL,
                    ultima_sincronizacao_em = NOW(),
                    ultima_idempotency_key = $2,
                    atualizado_em = NOW()
              WHERE id = $1`,
            [ass.id, blqKey],
          );
          if (ass.vinculo_id) {
            await pool.query(
              `UPDATE public.basesys_cliente_vinculos
                  SET status = 'suspenso',
                      sync_estado = 'sincronizado',
                      sync_erro = NULL,
                      ultima_sincronizacao_em = NOW(),
                      atualizado_em = NOW()
                WHERE id = $1`,
              [ass.vinculo_id],
            );
          }
          await auditar(ass.sistema, 'billing.empresa_bloqueada', 'basesys_assinaturas', ass.id, {
            cliente_externo_id: ass.cliente_externo_id,
            dias_atraso: Math.abs(diffDias),
            dias_bloqueio: diasBloqueio,
            idempotente: Boolean(blqRes.data?.idempotente),
          });
        } else {
          pendentesSync++;
          const errMsg = String(blqRes.data?.erro || `HTTP ${blqRes.status}`).slice(0, 500);
          await pool.query(
            `UPDATE public.basesys_assinaturas
                SET sync_estado = 'pendente_sync',
                    sync_erro = $2,
                    ultima_idempotency_key = $3,
                    atualizado_em = NOW()
              WHERE id = $1`,
            [ass.id, errMsg, blqKey],
          );
          if (ass.vinculo_id) {
            await pool.query(
              `UPDATE public.basesys_cliente_vinculos
                  SET sync_estado = 'pendente_sync',
                      sync_erro = $2,
                      atualizado_em = NOW()
                WHERE id = $1`,
              [ass.vinculo_id, errMsg],
            );
          }
          erros.push(`bloqueio ${ass.id}: ${errMsg}`);
        }
      }
    } catch (procErr) {
      erros.push(`assinatura ${ass.id}: ${procErr?.message || 'erro'}`);
    }
  }

  return {
    ok: true,
    autoridade: 'basesys',
    trigger,
    referencia: hojeStr,
    diasBloqueio,
    avisarAntes,
    ativarLembretes,
    processadas: assinaturas.length,
    lembretesEnviados,
    assinaturasEmCarencia,
    empresasBloqueadas,
    pendentesSync,
    erros,
  };
}
