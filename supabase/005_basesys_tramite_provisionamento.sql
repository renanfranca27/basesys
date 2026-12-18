-- 005_basesys_tramite_provisionamento.sql
-- Autorizações temporárias de uso único emitidas pela BaseSys para provisionamento autorizado no Trâmite.

CREATE TABLE IF NOT EXISTS public.basesys_tramite_autorizacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.basesys_clientes(id) ON DELETE CASCADE,
  vinculo_id uuid NOT NULL REFERENCES public.basesys_cliente_vinculos(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  email_autorizado text,
  emitido_por uuid REFERENCES public.basesys_admins(id),
  emitido_por_email text,
  status text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'reservada', 'consumida', 'revogada', 'expirada')),
  expira_em timestamptz NOT NULL,
  reservada_em timestamptz,
  consumida_em timestamptz,
  escritorio_criado_id text,
  metadados jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_basesys_tramite_aut_cliente_status
  ON public.basesys_tramite_autorizacoes (cliente_id, status, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_basesys_tramite_aut_expira
  ON public.basesys_tramite_autorizacoes (expira_em)
  WHERE status = 'pendente';

ALTER TABLE public.basesys_tramite_autorizacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS basesys_tramite_autorizacoes_service_only ON public.basesys_tramite_autorizacoes;
CREATE POLICY basesys_tramite_autorizacoes_service_only
  ON public.basesys_tramite_autorizacoes
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
