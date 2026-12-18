import { useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeftIcon,
  CheckIcon,
  EnvelopeIcon,
  LockClosedIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import { basesysApi, type AdminUser } from '../../services/basesysApi';

export type AuthView = 'login' | 'esqueci' | 'email_enviado' | 'redefinir' | 'senha_alterada';

interface AdminAuthPagesProps {
  precisaBootstrap: boolean;
  initialView?: AuthView;
  recoveryToken?: string;
  onAuthenticated: (admin: AdminUser) => void;
  onBootstrapDone: () => void;
  onBackHome: () => void;
}

function SplitAuthShell({
  children,
  onBackHome,
}: {
  children: ReactNode;
  onBackHome: () => void;
}) {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-white px-4 py-10">
      {/* Metade superior azul royal e metade inferior branca */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-[#1B3B9E]" />

      <button
        type="button"
        onClick={onBackHome}
        className="absolute left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition hover:bg-white/20"
      >
        <ArrowLeftIcon className="h-3.5 w-3.5" /> Voltar para a BaseSys
      </button>

      <div className="relative z-10 w-full max-w-[420px] rounded-2xl bg-white px-8 py-9 shadow-[0_20px_55px_rgba(15,23,42,0.14)] ring-1 ring-slate-100">
        {children}
      </div>
    </div>
  );
}

function BaseSysLogoHeader() {
  return (
    <div className="mb-5 flex items-center justify-center gap-2.5">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1B3B9E] p-1.5 shadow-sm">
        <img
          src="/assets/aistudio/logooficial_8bf58cab.png"
          alt="BaseSys"
          className="h-full w-full object-contain"
        />
      </div>
      <span className="text-2xl font-bold tracking-tight text-[#0F172A]">
        Base<span className="text-[#1B3B9E]">Sys</span>
      </span>
    </div>
  );
}

function SuccessBadge() {
  return (
    <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#22C55E] text-[#22C55E]">
      <CheckIcon className="h-6 w-6 stroke-[2.2]" />
    </div>
  );
}

export default function AdminAuthPages({
  precisaBootstrap,
  initialView = 'login',
  recoveryToken = '',
  onAuthenticated,
  onBootstrapDone,
  onBackHome,
}: AdminAuthPagesProps) {
  const [view, setView] = useState<AuthView>(initialView);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [manterConectado, setManterConectado] = useState(true);

  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      if (precisaBootstrap) {
        await basesysApi.bootstrap({ nome, email, senha });
        onBootstrapDone();
      }
      const res = await basesysApi.login(email, senha);
      onAuthenticated(res.admin);
    } catch (err: any) {
      setErro(err?.message || 'Falha na autenticação.');
    } finally {
      setCarregando(false);
    }
  }

  async function handleEsqueci(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const redirectTo = `${window.location.origin}/#/admin`;
      await basesysApi.esqueciSenha(email, redirectTo);
      setView('email_enviado');
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível enviar as instruções.');
    } finally {
      setCarregando(false);
    }
  }

  async function handleRedefinir(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (novaSenha.length < 8) {
      setErro('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (novaSenha !== confirmarSenha) {
      setErro('As senhas informadas não conferem.');
      return;
    }
    setCarregando(true);
    try {
      await basesysApi.redefinirSenha(recoveryToken, novaSenha);
      setNovaSenha('');
      setConfirmarSenha('');
      setView('senha_alterada');
    } catch (err: any) {
      setErro(err?.message || 'Link de recuperação inválido ou expirado.');
    } finally {
      setCarregando(false);
    }
  }

  if (view === 'esqueci') {
    return (
      <SplitAuthShell onBackHome={onBackHome}>
        <BaseSysLogoHeader />
        <h1 className="text-center text-2xl font-bold tracking-tight text-[#0F172A]">
          Esqueci Minha Senha
        </h1>
        <p className="mx-auto mt-2 max-w-[280px] text-center text-xs leading-relaxed text-[#64748B]">
          Digite seu e-mail cadastrado para receber instruções de recuperação de senha.
        </p>

        <form onSubmit={handleEsqueci} className="mt-7 space-y-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#334155]">E-mail</label>
            <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Digite seu e-mail"
                className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
              />
              <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
                <EnvelopeIcon className="h-4 w-4" />
              </span>
            </div>
          </div>

          {erro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
              {erro}
            </div>
          )}

          <button
            type="submit"
            disabled={carregando}
            className="w-full rounded-lg bg-[#1B3B9E] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#163185] disabled:opacity-60"
          >
            {carregando ? 'Enviando...' : 'Enviar Instruções'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[#64748B]">
          Lembrou da sua senha?{' '}
          <button
            type="button"
            onClick={() => {
              setErro(null);
              setView('login');
            }}
            className="font-medium text-[#2563EB] hover:underline"
          >
            Faça login
          </button>
        </p>
      </SplitAuthShell>
    );
  }

  if (view === 'email_enviado') {
    return (
      <SplitAuthShell onBackHome={onBackHome}>
        <SuccessBadge />
        <h1 className="text-center text-xl font-bold leading-snug text-[#0F172A]">
          E-mail enviado com Sucesso!
        </h1>
        <p className="mx-auto mt-2 max-w-[260px] text-center text-xs leading-relaxed text-[#64748B]">
          Verifique as instruções enviadas para sua caixa de e-mail.
        </p>

        <button
          type="button"
          onClick={() => {
            setErro(null);
            setView('login');
          }}
          className="mt-6 w-full rounded-lg bg-[#1B3B9E] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#163185]"
        >
          Ir para o Login
        </button>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center text-[11px] text-[#64748B]">
          Problemas para acessar?{' '}
          <a href="mailto:suporte@basesys.com.br" className="font-medium text-[#2563EB] hover:underline">
            Contate o suporte
          </a>
        </div>
      </SplitAuthShell>
    );
  }

  if (view === 'redefinir') {
    return (
      <SplitAuthShell onBackHome={onBackHome}>
        <BaseSysLogoHeader />
        <h1 className="text-center text-2xl font-bold tracking-tight text-[#0F172A]">
          Redefinir Senha
        </h1>

        <form onSubmit={handleRedefinir} className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#334155]">Nova Senha</label>
            <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
              <input
                type="password"
                required
                minLength={8}
                value={novaSenha}
                onChange={(e) => setNovaSenha(e.target.value)}
                placeholder="Digite sua nova senha"
                className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
              />
              <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
                <LockClosedIcon className="h-4 w-4" />
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#334155]">
              Confirmar Nova Senha
            </label>
            <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
              <input
                type="password"
                required
                minLength={8}
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                placeholder="Confirme sua nova senha"
                className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
              />
              <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
                <LockClosedIcon className="h-4 w-4" />
              </span>
            </div>
          </div>

          {erro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
              {erro}
            </div>
          )}

          <button
            type="submit"
            disabled={carregando}
            className="mt-2 w-full rounded-lg bg-[#1B3B9E] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#163185] disabled:opacity-60"
          >
            {carregando ? 'Redefinindo...' : 'Redefinir Senha'}
          </button>
        </form>
      </SplitAuthShell>
    );
  }

  if (view === 'senha_alterada') {
    return (
      <SplitAuthShell onBackHome={onBackHome}>
        <SuccessBadge />
        <h1 className="text-center text-xl font-bold leading-snug text-[#0F172A]">
          Senha Alterada com Sucesso!
        </h1>
        <p className="mx-auto mt-2 max-w-[270px] text-center text-xs leading-relaxed text-[#64748B]">
          Sua senha foi redefinida. Agora você pode acessar o sistema com sua nova credencial.
        </p>

        <button
          type="button"
          onClick={() => {
            setErro(null);
            setView('login');
          }}
          className="mt-6 w-full rounded-lg bg-[#1B3B9E] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#163185]"
        >
          Ir para o Login
        </button>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center text-[11px] text-[#64748B]">
          Problemas para acessar?{' '}
          <a href="mailto:suporte@basesys.com.br" className="font-medium text-[#2563EB] hover:underline">
            Contate o suporte
          </a>
        </div>
      </SplitAuthShell>
    );
  }

  return (
    <SplitAuthShell onBackHome={onBackHome}>
      <BaseSysLogoHeader />
      <h1 className="text-center text-2xl font-bold tracking-tight text-[#0F172A]">
        {precisaBootstrap ? 'Configurar SuperAdmin' : 'Entrar'}
      </h1>
      <p className="mt-1.5 text-center text-xs text-[#64748B]">
        {precisaBootstrap
          ? 'Crie o primeiro administrador da plataforma BaseSys'
          : 'Acesse o painel de gestão da BaseSys'}
      </p>

      <form onSubmit={handleLogin} className="mt-6 space-y-4">
        {precisaBootstrap && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#334155]">Nome completo</label>
            <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
              <input
                type="text"
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Administrador Global"
                className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
              />
              <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
                <UserIcon className="h-4 w-4" />
              </span>
            </div>
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#334155]">E-mail</label>
          <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Digite seu e-mail"
              className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
            />
            <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
              <EnvelopeIcon className="h-4 w-4" />
            </span>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#334155]">Senha</label>
          <div className="flex overflow-hidden rounded-lg bg-[#F1F5F9] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-[#1B3B9E]">
            <input
              type="password"
              required
              minLength={6}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Digite sua senha"
              className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none"
            />
            <span className="flex w-11 shrink-0 items-center justify-center bg-[#1B3B9E] text-white">
              <LockClosedIcon className="h-4 w-4" />
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-0.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[#64748B]">
            <input
              type="checkbox"
              checked={manterConectado}
              onChange={(e) => setManterConectado(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#1B3B9E] focus:ring-[#1B3B9E]"
            />
            Manter conectado
          </label>
          <button
            type="button"
            onClick={() => {
              setErro(null);
              setView('esqueci');
            }}
            className="font-medium text-[#2563EB] hover:underline"
          >
            Esqueceu?
          </button>
        </div>

        {erro && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {erro}
          </div>
        )}

        <button
          type="submit"
          disabled={carregando}
          className="w-full rounded-lg bg-[#1B3B9E] py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#163185] disabled:opacity-60"
        >
          {carregando
            ? 'Entrando...'
            : precisaBootstrap
              ? 'Criar SuperAdmin e Entrar'
              : 'Entrar no Sistema'}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-[#64748B]">
        Acesso administrativo exclusivo da plataforma{' '}
        <span className="font-semibold text-[#1B3B9E]">BaseSys</span>
      </p>
    </SplitAuthShell>
  );
}
