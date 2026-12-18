-- 006_basesys_gateway_credenciais.sql
-- Armazenamento isolado e criptografado (AES-256-GCM no backend) para credenciais de gateway da BaseSys.

CREATE TABLE IF NOT EXISTS public.basesys_gateway_credenciais (
  gateway text PRIMARY KEY,
  ambiente text NOT NULL DEFAULT 'sandbox'
    CHECK (ambiente IN ('sandbox', 'producao')),
  api_key_enc jsonb,
  api_key_mask text,
  webhook_token_enc jsonb,
  webhook_token_mask text,
  atualizado_por uuid REFERENCES public.basesys_admins(id),
  atualizado_por_email text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.basesys_gateway_credenciais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS basesys_gateway_credenciais_service_only ON public.basesys_gateway_credenciais;
CREATE POLICY basesys_gateway_credenciais_service_only
  ON public.basesys_gateway_credenciais
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
