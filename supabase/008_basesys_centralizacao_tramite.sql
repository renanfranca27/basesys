-- Migration 008 (LOCAL — Etapa C): Centralização Definitiva Trâmite -> BaseSys
-- Garante índices de performance para cobrança/autorização do Trâmite e defaults
-- comerciais seguros nos planos do segmento 'tramite' onde ainda não configurados.
-- ATENÇÃO: Arquivo local. NÃO aplicar remotamente sem autorização expressa.

CREATE INDEX IF NOT EXISTS idx_basesys_tramite_aut_vinculo_status
  ON public.basesys_tramite_autorizacoes (vinculo_id, status, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_basesys_assinaturas_sistema_status_venc
  ON public.basesys_assinaturas (sistema, status, proximo_vencimento)
  WHERE proximo_vencimento IS NOT NULL;

-- Preenche limites/módulos padrão somente em planos Trâmite que ainda não têm módulos definidos
UPDATE public.basesys_planos
   SET max_usuarios = COALESCE(max_usuarios, 5),
       modulos_slugs = ARRAY[
         'radar', 'whatsapp', 'agenda', 'clientes', 'documentos',
         'processos', 'intimacoes', 'pecas', 'financeiro', 'relatorios',
         'chat', 'equipe', 'configuracoes'
       ]::text[],
       atualizado_em = now()
 WHERE sistema = 'tramite'
   AND COALESCE(array_length(modulos_slugs, 1), 0) = 0;
