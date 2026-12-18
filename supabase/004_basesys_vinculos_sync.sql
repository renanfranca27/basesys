-- Migration 004: Campos de sincronização, atualização e metadados em basesys_cliente_vinculos
-- OBS: Validada localmente; aplicar no banco remoto da BaseSys apenas quando autorizado.

ALTER TABLE public.basesys_cliente_vinculos
  ADD COLUMN IF NOT EXISTS atualizado_em timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS sync_estado text NOT NULL DEFAULT 'sincronizado'
    CHECK (sync_estado IN ('pendente', 'pendente_sync', 'sincronizado', 'falha', 'erro_sync')),
  ADD COLUMN IF NOT EXISTS sync_erro text,
  ADD COLUMN IF NOT EXISTS ultima_sincronizacao_em timestamptz,
  ADD COLUMN IF NOT EXISTS metadados jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_basesys_vinculos_sync_estado
  ON public.basesys_cliente_vinculos (sync_estado, atualizado_em DESC);
