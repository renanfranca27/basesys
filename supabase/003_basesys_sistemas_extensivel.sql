-- Migration 003: Remove restrições fixas ('nexaerp', 'tramite') para permitir catálogo extensível de sistemas
-- OBS: Aplicar no banco remoto da BaseSys antes de cadastrar novos sistemas além de 'nexaerp' e 'tramite'.

ALTER TABLE public.basesys_sistemas
  DROP CONSTRAINT IF EXISTS basesys_sistemas_codigo_check;

ALTER TABLE public.basesys_sistemas
  DROP CONSTRAINT IF EXISTS basesys_sistemas_codigo_formato_check;

ALTER TABLE public.basesys_sistemas
  ADD CONSTRAINT basesys_sistemas_codigo_formato_check
  CHECK (codigo ~ '^[a-z0-9][a-z0-9_-]{1,31}$');

ALTER TABLE public.basesys_planos
  DROP CONSTRAINT IF EXISTS basesys_planos_sistema_check;

ALTER TABLE public.basesys_assinaturas
  DROP CONSTRAINT IF EXISTS basesys_assinaturas_sistema_check;

ALTER TABLE public.basesys_faturas
  DROP CONSTRAINT IF EXISTS basesys_faturas_sistema_check;
