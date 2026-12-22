import { useEffect, useState } from 'react';
import { basesysApi, getAdminToken, type AdminUser } from '../services/basesysApi';
import type { AdminPlataformaNivel } from '../lib/nexaerpAdminAdapter';
import AdminLayout, { type AdminSecao } from './admin/AdminLayout';
import AdminAuthPages, { type AuthView } from './admin/AdminAuthPages';
import LicencasPage from './admin/LicencasPage';
import Estatisticas from './admin/EstatisticasPage';
import Receitas from './admin/ReceitasPage';
import ConfiguracoesSistema from './admin/ConfiguracoesPage';

function extractRecoveryToken(): string {
  try {
    const hash = window.location.hash || '';
    const idx = hash.indexOf('access_token=');
    if (idx >= 0) {
      const params = new URLSearchParams(hash.slice(idx));
      if (params.get('type') === 'recovery') {
        return params.get('access_token') || '';
      }
    }
    const q = new URLSearchParams(window.location.search);
    if (q.get('type') === 'recovery') {
      return q.get('access_token') || '';
    }
  } catch {
    /* ignore */
  }
  return '';
}

export function AdminPortal({ onBackHome }: { onBackHome: () => void }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [recoveryToken] = useState(() => extractRecoveryToken());

  const [secao, setSecao] = useState<AdminSecao>('licencas');
  const [configInitialSecao, setConfigInitialSecao] = useState<'geral' | 'planos' | 'integracoes' | undefined>(undefined);
  const [licencasInitialStatus, setLicencasInitialStatus] = useState<string | undefined>(undefined);
  const [notificacoes, setNotificacoes] = useState(0);

  const handleNavigate = (
    destino: AdminSecao,
    opts?: { configSecao?: 'geral' | 'planos' | 'integracoes'; licencasStatus?: string },
  ) => {
    setConfigInitialSecao(opts?.configSecao);
    setLicencasInitialStatus(opts?.licencasStatus);
    setSecao(destino);
  };

  useEffect(() => {
    (async () => {
      try {
        if (!recoveryToken && getAdminToken()) {
          const me = await basesysApi.me();
          setUser(me.admin);
          try {
            window.localStorage.setItem(
              'basesys_admin_user',
              JSON.stringify({ ...me.admin, actorTipo: 'admin_plataforma' }),
            );
          } catch {
            /* ignore */
          }
        }
      } catch {
        basesysApi.logout();
        try {
          window.localStorage.removeItem('basesys_admin_user');
        } catch {
          /* ignore */
        }
      } finally {
        setVerificando(false);
      }
    })();
  }, [recoveryToken]);

  function handleAuthenticated(admin: AdminUser) {
    setUser(admin);
    try {
      window.localStorage.setItem(
        'basesys_admin_user',
        JSON.stringify({ ...admin, actorTipo: 'admin_plataforma' }),
      );
    } catch {
      /* ignore */
    }
  }

  function handleLogout() {
    basesysApi.logout();
    try {
      window.localStorage.removeItem('basesys_admin_user');
    } catch {
      /* ignore */
    }
    setUser(null);
  }

  if (verificando) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-500">
        Validando acesso administrativo...
      </div>
    );
  }

  if (!user) {
    const initialView: AuthView = recoveryToken ? 'redefinir' : 'login';
    return (
      <AdminAuthPages
        initialView={initialView}
        recoveryToken={recoveryToken}
        onAuthenticated={handleAuthenticated}
        onBackHome={onBackHome}
      />
    );
  }

  const nivel = (user.nivel ?? null) as AdminPlataformaNivel | null;

  return (
    <AdminLayout
      user={user}
      secao={secao}
      onSelectSecao={(s) => handleNavigate(s)}
      notificacoes={notificacoes}
      onLogout={handleLogout}
      onBackHome={onBackHome}
    >
      {secao === 'licencas' && (
        <LicencasPage
          nivel={nivel}
          initialStatusFilter={licencasInitialStatus}
          onNotificacoes={setNotificacoes}
        />
      )}
      {secao === 'estatisticas' && (
        <Estatisticas
          nivel={nivel}
          onNavigate={(s, opts) => handleNavigate(s, opts)}
        />
      )}
      {secao === 'receitas' && <Receitas nivel={nivel} />}
      {secao === 'gear' && (
        <ConfiguracoesSistema nivel={nivel} initialSecao={configInitialSecao} />
      )}
    </AdminLayout>
  );
}
