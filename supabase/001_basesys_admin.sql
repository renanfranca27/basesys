-- Schema dedicado do Painel Administrativo BaseSys (orlqmhrjbymrefrusctb)
-- Separa completamente o gerenciamento da holding BaseSys dos bancos de operação
-- (NexaERP Varejo e Trâmite Jurídico).

CREATE TABLE IF NOT EXISTS public.basesys_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome text NOT NULL,
  email text NOT NULL UNIQUE,
  nivel text NOT NULL DEFAULT 'admin' CHECK (nivel IN ('superadmin', 'admin', 'financeiro', 'suporte')),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.basesys_sistemas (
  codigo text PRIMARY KEY CHECK (codigo IN ('nexaerp', 'tramite')),
  nome text NOT NULL,
  segmento text NOT NULL,
  api_url text,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.basesys_planos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema text NOT NULL REFERENCES public.basesys_sistemas(codigo) ON DELETE CASCADE,
  codigo text NOT NULL UNIQUE,
  nome text NOT NULL,
  descricao text,
  valor_mensal numeric(12,2) NOT NULL CHECK (valor_mensal >= 0),
  valor_anual numeric(12,2),
  destaque boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  ordem integer NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_basesys_plano_destaque_por_sistema
  ON public.basesys_planos (sistema, destaque)
  WHERE destaque = true AND ativo = true;

CREATE TABLE IF NOT EXISTS public.basesys_assinaturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema text NOT NULL REFERENCES public.basesys_sistemas(codigo) ON DELETE RESTRICT,
  plano_id uuid NOT NULL REFERENCES public.basesys_planos(id) ON DELETE RESTRICT,
  cliente_externo_id text NOT NULL,
  cliente_nome text NOT NULL,
  cliente_documento text,
  cliente_email text NOT NULL,
  status text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'pendente', 'suspensa', 'cancelada')),
  asaas_customer_id text,
  asaas_subscription_id text,
  proximo_vencimento date,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_basesys_assinaturas_sistema_status
  ON public.basesys_assinaturas (sistema, status);

CREATE TABLE IF NOT EXISTS public.basesys_faturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assinatura_id uuid REFERENCES public.basesys_assinaturas(id) ON DELETE SET NULL,
  sistema text NOT NULL REFERENCES public.basesys_sistemas(codigo) ON DELETE RESTRICT,
  cliente_externo_id text,
  cliente_nome text NOT NULL,
  cliente_email text,
  descricao text,
  valor numeric(12,2) NOT NULL CHECK (valor > 0),
  metodo text NOT NULL DEFAULT 'pix' CHECK (metodo IN ('pix', 'cartao', 'boleto')),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'pago', 'vencida', 'cancelada')),
  asaas_payment_id text UNIQUE,
  vencimento date NOT NULL,
  pago_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_basesys_faturas_sistema_status
  ON public.basesys_faturas (sistema, status);

CREATE TABLE IF NOT EXISTS public.basesys_configuracoes (
  chave text PRIMARY KEY,
  valor jsonb NOT NULL DEFAULT '{}'::jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- RLS em todas as tabelas
ALTER TABLE public.basesys_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_sistemas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_planos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_assinaturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_faturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_configuracoes ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.eh_admin_basesys()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.basesys_admins a
    WHERE a.auth_user_id = auth.uid()
      AND a.ativo = true
  );
$$;

-- Políticas: leitura pública apenas para catálogo ativo de sistemas e planos
DROP POLICY IF EXISTS "sistemas_leitura_publica" ON public.basesys_sistemas;
CREATE POLICY "sistemas_leitura_publica" ON public.basesys_sistemas
  FOR SELECT USING (ativo = true);

DROP POLICY IF EXISTS "planos_leitura_publica" ON public.basesys_planos;
CREATE POLICY "planos_leitura_publica" ON public.basesys_planos
  FOR SELECT USING (ativo = true);

-- Políticas: gestão completa apenas por admins da BaseSys
DROP POLICY IF EXISTS "admins_gerenciam_admins" ON public.basesys_admins;
CREATE POLICY "admins_gerenciam_admins" ON public.basesys_admins
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_sistemas" ON public.basesys_sistemas;
CREATE POLICY "admins_gerenciam_sistemas" ON public.basesys_sistemas
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_planos" ON public.basesys_planos;
CREATE POLICY "admins_gerenciam_planos" ON public.basesys_planos
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_assinaturas" ON public.basesys_assinaturas;
CREATE POLICY "admins_gerenciam_assinaturas" ON public.basesys_assinaturas
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_faturas" ON public.basesys_faturas;
CREATE POLICY "admins_gerenciam_faturas" ON public.basesys_faturas
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_config" ON public.basesys_configuracoes;
CREATE POLICY "admins_gerenciam_config" ON public.basesys_configuracoes
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

-- Seeds iniciais: sistemas e planos separados
INSERT INTO public.basesys_sistemas (codigo, nome, segmento, ativo)
VALUES
  ('nexaerp', 'NexaERP', 'Varejo e Comércio', true),
  ('tramite', 'Trâmite', 'Jurídico e Controladoria', true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO public.basesys_planos (sistema, codigo, nome, descricao, valor_mensal, valor_anual, destaque, ativo, ordem)
VALUES
  ('nexaerp', 'nexa_essencial', 'NexaERP Essencial', 'PDV, estoque e financeiro para varejo', 149.00, 1490.00, false, true, 1),
  ('nexaerp', 'nexa_profissional', 'NexaERP Profissional', 'Multi-loja, fiscal completo e relatórios', 299.00, 2990.00, true, true, 2),
  ('tramite', 'tramite_essencial', 'Trâmite Essencial', 'Prazos, processos (DataJud + DJEN), clientes e peças', 197.00, 1970.00, false, true, 1),
  ('tramite', 'tramite_escritorio', 'Trâmite Escritório', 'WhatsApp por setores, assistente IA e financeiro jurídico', 347.00, 3470.00, true, true, 2)
ON CONFLICT (codigo) DO NOTHING;
