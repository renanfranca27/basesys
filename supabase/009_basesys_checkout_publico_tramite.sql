-- 009_basesys_checkout_publico_tramite.sql
-- Migration LOCAL: Sessões de checkout público do Trâmite na BaseSys.
-- Fluxo: Pré-cadastro público -> Cobrança real Asaas (PIX/Cartão) -> Confirmação via Webhook Asaas
-- -> Ativação do vínculo e emissão da autorização única de provisionamento no Trâmite.
-- ATENÇÃO: Arquivo local. NÃO aplicar remotamente sem autorização expressa.

CREATE TABLE IF NOT EXISTS public.basesys_checkout_sessoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema text NOT NULL REFERENCES public.basesys_sistemas(codigo) ON DELETE RESTRICT,
  checkout_token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'aguardando_pagamento'
    CHECK (status IN ('aguardando_pagamento', 'pagamento_pendente', 'pago', 'expirado', 'cancelado')),
  cliente_id uuid NOT NULL REFERENCES public.basesys_clientes(id) ON DELETE CASCADE,
  vinculo_id uuid NOT NULL REFERENCES public.basesys_cliente_vinculos(id) ON DELETE CASCADE,
  assinatura_id uuid NOT NULL REFERENCES public.basesys_assinaturas(id) ON DELETE CASCADE,
  fatura_id uuid NOT NULL REFERENCES public.basesys_faturas(id) ON DELETE CASCADE,
  plano_id uuid NOT NULL REFERENCES public.basesys_planos(id) ON DELETE RESTRICT,
  ciclo_cobranca text NOT NULL CHECK (ciclo_cobranca IN ('mensal', 'anual')),
  valor numeric(12,2) NOT NULL CHECK (valor > 0),
  metodo_pagamento text CHECK (metodo_pagamento IS NULL OR metodo_pagamento IN ('pix', 'cartao')),
  asaas_customer_id text,
  asaas_payment_id text UNIQUE,
  pix_payload text,
  pix_qr_code_base64 text,
  pix_expira_em timestamptz,
  dados_cadastro jsonb NOT NULL DEFAULT '{}'::jsonb,
  autorizacao_id uuid REFERENCES public.basesys_tramite_autorizacoes(id) ON DELETE SET NULL,
  autorizacao_token_enc jsonb,
  pago_em timestamptz,
  expira_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_basesys_checkout_fatura
  ON public.basesys_checkout_sessoes (fatura_id);

CREATE INDEX IF NOT EXISTS idx_basesys_checkout_cliente_sistema
  ON public.basesys_checkout_sessoes (cliente_id, sistema, criado_em DESC);

ALTER TABLE public.basesys_checkout_sessoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS basesys_checkout_sessoes_service_only ON public.basesys_checkout_sessoes;
CREATE POLICY basesys_checkout_sessoes_service_only
  ON public.basesys_checkout_sessoes
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
