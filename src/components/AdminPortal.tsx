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
  const [precisaBootstrap, setPrecisaBootstrap] = useState(false);
  const [verificando, setVerificando] = useState(true);
  const [recoveryToken] = useState(() => extractRecoveryToken());

  const [secao, setSecao] = useState<AdminSecao>('licencas');
  const [notificacoes, setNotificacoes] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const estado = await basesysApi.authEstado().catch(() => ({ precisa_bootstrap: false }));
        setPrecisaBootstrap(Boolean(estado?.precisa_bootstrap));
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
        precisaBootstrap={precisaBootstrap}
        initialView={initialView}
        recoveryToken={recoveryToken}
        onAuthenticated={handleAuthenticated}
        onBootstrapDone={() => setPrecisaBootstrap(false)}
        onBackHome={onBackHome}
      />
    );
  }

  const nivel = (user.nivel ?? null) as AdminPlataformaNivel | null;

  return (
    <AdminLayout
      user={user}
      secao={secao}
      onSelectSecao={setSecao}
      notificacoes={notificacoes}
      onLogout={handleLogout}
      onBackHome={onBackHome}
    >
      {secao === 'licencas' && <LicencasPage nivel={nivel} onNotificacoes={setNotificacoes} />}
      {secao === 'estatisticas' && <Estatisticas onNavigate={setSecao} />}
      {secao === 'receitas' && <Receitas />}
      {secao === 'gear' && <ConfiguracoesSistema nivel={nivel} />}
    </AdminLayout>
  );
}
