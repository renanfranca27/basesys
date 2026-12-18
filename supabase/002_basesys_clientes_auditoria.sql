-- Migration 002: Cadastro central de clientes, vínculos multi-sistema, auditoria e rastreabilidade de integrações

CREATE TABLE IF NOT EXISTS public.basesys_clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  razao_social text,
  documento text UNIQUE,
  email text NOT NULL UNIQUE,
  telefone text,
  observacoes text,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.basesys_cliente_vinculos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.basesys_clientes(id) ON DELETE CASCADE,
  sistema text NOT NULL REFERENCES public.basesys_sistemas(codigo) ON DELETE RESTRICT,
  externo_id text NOT NULL,
  externo_nome text,
  status text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso', 'cancelado')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sistema, externo_id)
);

CREATE INDEX IF NOT EXISTS idx_basesys_vinculos_cliente
  ON public.basesys_cliente_vinculos (cliente_id);

CREATE TABLE IF NOT EXISTS public.basesys_auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.basesys_admins(id) ON DELETE SET NULL,
  admin_email text,
  acao text NOT NULL,
  sistema text,
  entidade text NOT NULL,
  entidade_id text,
  detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_basesys_auditoria_criado
  ON public.basesys_auditoria (criado_em DESC);

CREATE TABLE IF NOT EXISTS public.basesys_integracao_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema text NOT NULL,
  operacao text NOT NULL,
  idempotency_key text,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'confirmada', 'falha')),
  http_status integer,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  resposta jsonb NOT NULL DEFAULT '{}'::jsonb,
  erro text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_basesys_integracao_idem
  ON public.basesys_integracao_logs (sistema, operacao, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.basesys_clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_cliente_vinculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.basesys_integracao_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins_gerenciam_clientes" ON public.basesys_clientes;
CREATE POLICY "admins_gerenciam_clientes" ON public.basesys_clientes
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_gerenciam_vinculos" ON public.basesys_cliente_vinculos;
CREATE POLICY "admins_gerenciam_vinculos" ON public.basesys_cliente_vinculos
  FOR ALL TO authenticated
  USING (public.eh_admin_basesys())
  WITH CHECK (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_leem_auditoria" ON public.basesys_auditoria;
CREATE POLICY "admins_leem_auditoria" ON public.basesys_auditoria
  FOR SELECT TO authenticated
  USING (public.eh_admin_basesys());

DROP POLICY IF EXISTS "admins_leem_integracao_logs" ON public.basesys_integracao_logs;
CREATE POLICY "admins_leem_integracao_logs" ON public.basesys_integracao_logs
  FOR SELECT TO authenticated
  USING (public.eh_admin_basesys());

-- Atualiza basesys_sistemas com campos comerciais e extensibilidade
ALTER TABLE public.basesys_sistemas
  ADD COLUMN IF NOT EXISTS descricao text,
  ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.basesys_sistemas
SET descricao = 'ERP completo para lojas, mercados, bares e salões.'
WHERE codigo = 'nexaerp' AND descricao IS NULL;

UPDATE public.basesys_sistemas
SET descricao = 'Sistema jurídico para escritórios de advocacia.'
WHERE codigo = 'tramite' AND descricao IS NULL;
