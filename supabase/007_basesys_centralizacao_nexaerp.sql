-- Migration 007 (LOCAL — Etapa B.1): Centralização Definitiva NexaERP -> BaseSys
-- Adiciona colunas comerciais centrais em basesys_planos, colunas de ciclo/projeção/sync
-- em basesys_assinaturas e índices não-únicos para cardinalidade 1:N (cliente BaseSys -> N empresas NexaERP).
-- Preserva integralmente a unicidade UNIQUE (sistema, externo_id) em basesys_cliente_vinculos (Migration 002).
-- ATENÇÃO: Arquivo local. NÃO aplicar remotamente sem autorização expressa.

-- 1. Catálogo central de planos (limites, módulos e recursos comerciais)
ALTER TABLE public.basesys_planos
  ADD COLUMN IF NOT EXISTS max_usuarios integer CHECK (max_usuarios IS NULL OR max_usuarios > 0),
  ADD COLUMN IF NOT EXISTS recursos text,
  ADD COLUMN IF NOT EXISTS limites jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS modulos_slugs text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS atualizado_em timestamptz NOT NULL DEFAULT now();

-- 2. Assinaturas centrais (ciclo, valores, módulos/limites projetados, vínculo 1:N e sync)
ALTER TABLE public.basesys_assinaturas
  ADD COLUMN IF NOT EXISTS cliente_id uuid REFERENCES public.basesys_clientes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ciclo_cobranca text NOT NULL DEFAULT 'mensal'
    CHECK (ciclo_cobranca IN ('mensal', 'anual')),
  ADD COLUMN IF NOT EXISTS valor_mensal numeric(12,2) CHECK (valor_mensal IS NULL OR valor_mensal >= 0),
  ADD COLUMN IF NOT EXISTS valor_contratado numeric(12,2) CHECK (valor_contratado IS NULL OR valor_contratado >= 0),
  ADD COLUMN IF NOT EXISTS modulos_slugs text[],
  ADD COLUMN IF NOT EXISTS limites jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS sync_estado text NOT NULL DEFAULT 'sincronizado'
    CHECK (sync_estado IN ('pendente', 'pendente_sync', 'sincronizado', 'falha', 'erro_sync')),
  ADD COLUMN IF NOT EXISTS sync_erro text,
  ADD COLUMN IF NOT EXISTS ultima_sincronizacao_em timestamptz,
  ADD COLUMN IF NOT EXISTS ultima_idempotency_key text;

-- 3. Índices NÃO-ÚNICOS para cardinalidade 1:N (cliente -> várias empresas NexaERP) e reconciliação
--    NÃO cria UNIQUE (cliente_id, sistema); preserva apenas UNIQUE (sistema, externo_id) da Migration 002.
CREATE INDEX IF NOT EXISTS idx_basesys_vinculos_cliente_sistema
  ON public.basesys_cliente_vinculos (cliente_id, sistema);

CREATE INDEX IF NOT EXISTS idx_basesys_assinaturas_cliente_id
  ON public.basesys_assinaturas (cliente_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_basesys_assinaturas_sistema_externo
  ON public.basesys_assinaturas (sistema, cliente_externo_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_basesys_assinaturas_sync_estado
  ON public.basesys_assinaturas (sync_estado, atualizado_em DESC);
