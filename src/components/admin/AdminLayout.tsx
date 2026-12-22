import { useEffect, useState, type ReactNode } from 'react';
import {
  ShieldCheckIcon,
  BanknotesIcon,
  PresentationChartLineIcon,
  Cog6ToothIcon,
  ArrowRightStartOnRectangleIcon,
  MagnifyingGlassIcon,
  BellIcon,
  ChevronDownIcon,
  Bars3Icon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { getInitialsFromName, mapAdminNivelLabel } from '../../lib/admin-data';
import type { AdminUser } from '../../services/basesysApi';

export type AdminSecao = 'licencas' | 'estatisticas' | 'receitas' | 'gear';

const navigation: { id: AdminSecao; name: string; icon: any }[] = [
  { id: 'licencas', name: 'Licenças', icon: ShieldCheckIcon },
  { id: 'estatisticas', name: 'Estatísticas', icon: PresentationChartLineIcon },
  { id: 'receitas', name: 'Receita', icon: BanknotesIcon },
];

const configuration: { id: AdminSecao | 'sair'; name: string; icon: any }[] = [
  { id: 'gear', name: 'Configurações', icon: Cog6ToothIcon },
  { id: 'sair', name: 'Sair', icon: ArrowRightStartOnRectangleIcon },
];

function classNames(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}

interface AdminLayoutProps {
  children?: ReactNode;
  notificacoes?: number;
  secao: AdminSecao;
  onSelectSecao: (secao: AdminSecao) => void;
  user: AdminUser;
  onLogout: () => void;
  onBackHome: () => void;
}

export default function AdminLayout({
  children,
  notificacoes = 0,
  secao,
  onSelectSecao,
  user,
  onLogout,
  onBackHome,
}: AdminLayoutProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMenuOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsMenuOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="flex min-h-screen bg-[#F6F8FB] text-gray-900">
      {/* Sidebar — Identidade visual BaseSys (Referência aprovada) */}
      <aside
        className={classNames(
          'fixed inset-y-0 left-0 z-40 flex w-60 max-w-[80vw] shrink-0 flex-col overflow-y-auto bg-[#1E2039] px-4 text-white transition-transform duration-300 ease-in-out',
          'lg:sticky lg:top-0 lg:h-screen lg:max-w-none lg:translate-x-0',
          isMenuOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex flex-col items-center justify-center pt-7 pb-6 relative">
          <button
            type="button"
            onClick={onBackHome}
            className="flex flex-col items-center gap-1.5 text-center focus:outline-none group cursor-pointer"
          >
            <img
              src="/assets/aistudio/logooficial_8bf58cab.png"
              className="h-11 w-11 object-contain transition-transform group-hover:scale-105"
              alt="Logo BaseSys"
            />
            <span className="text-xl font-bold tracking-tight text-white">Basesys</span>
            <span className="text-[10px] font-medium tracking-wider uppercase text-slate-400">
              Administração Central
            </span>
          </button>
          <button
            type="button"
            className="absolute right-0 top-4 rounded-lg p-1 text-white/80 hover:bg-white/10 lg:hidden"
            onClick={() => setIsMenuOpen(false)}
            aria-label="Fechar menu"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 px-2 shrink-0 text-xs font-semibold text-slate-300/90">
          Área Administrativa
        </p>

        <nav className="mt-3 flex flex-1 flex-col">
          <ul className="space-y-1">
            {navigation.map((item) => {
              const isCurrent = secao === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSecao(item.id);
                      setIsMenuOpen(false);
                    }}
                    className={classNames(
                      isCurrent
                        ? 'bg-white/10 text-white font-semibold'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white font-medium',
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors cursor-pointer',
                    )}
                  >
                    <item.icon
                      className={classNames(
                        'h-5 w-5 shrink-0',
                        isCurrent ? 'text-[#F97316]' : 'text-slate-300',
                      )}
                    />
                    <span className="truncate">{item.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-auto pb-5">
            <div className="my-4 border-t border-white/10" />

            {configuration.map((item) => {
              const isCurrent = secao === item.id;
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    if (item.id === 'sair') {
                      onLogout();
                    } else {
                      onSelectSecao(item.id);
                      setIsMenuOpen(false);
                    }
                  }}
                  className={classNames(
                    isCurrent
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white font-medium',
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors mb-1 cursor-pointer',
                  )}
                >
                  <item.icon
                    className={classNames(
                      'h-5 w-5 shrink-0',
                      isCurrent ? 'text-[#F97316]' : 'text-slate-300',
                    )}
                  />
                  <span className="truncate">{item.name}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </aside>

      {/* Overlay mobile */}
      {isMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 transition-opacity lg:hidden"
          onClick={() => setIsMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Coluna principal */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex shrink-0 flex-col gap-2 border-b border-gray-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex w-full items-center gap-3 sm:w-auto">
            <button
              type="button"
              className="rounded-lg border border-gray-200 p-2 text-gray-700 lg:hidden"
              onClick={() => setIsMenuOpen(true)}
              aria-label="Abrir menu"
              aria-expanded={isMenuOpen}
            >
              <Bars3Icon className="h-5 w-5" />
            </button>

            <div className="flex w-full items-center rounded-lg border border-gray-200 bg-white px-3 py-2 sm:w-80">
              <MagnifyingGlassIcon className="mr-2 h-4 w-4 shrink-0 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar empresas, planos, cobranças..."
                className="w-full min-w-0 bg-transparent text-sm text-gray-700 placeholder:text-gray-400 outline-none"
              />
            </div>
          </div>

          <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end sm:gap-5">
            <div className="relative shrink-0">
              <BellIcon className="h-5 w-5 text-gray-700" />
              {notificacoes > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-slate-900">
                  {notificacoes}
                </span>
              )}
            </div>

            <div className="flex min-w-0 items-center gap-3">
              <div className="hidden min-w-0 text-right text-gray-900 sm:block">
                <div className="flex items-center justify-end gap-1.5">
                  <p className="truncate text-sm font-semibold">{user?.nome || 'Administrador'}</p>
                  <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700">
                    {mapAdminNivelLabel((user?.nivel ?? null) as any)}
                  </span>
                </div>
                <p className="truncate text-xs text-gray-400">{user?.email || ''}</p>
              </div>

              <div
                aria-label="Avatar do administrador"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1E2039] text-xs font-bold text-white"
              >
                {getInitialsFromName(user?.nome)}
              </div>
              <ChevronDownIcon className="h-4 w-4 shrink-0 text-gray-500" />
            </div>
          </div>
        </header>

        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#F6F8FB]">{children}</main>
      </div>
    </div>
  );
}
