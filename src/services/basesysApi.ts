// Cliente HTTP para o Backend Central da BaseSys (Admin, Empresas, Planos, Faturas e Pagamentos Asaas)

const rawBase = (import.meta.env.VITE_API_URL as string | undefined) || 'https://nexaerp.shardweb.app';
export const BASESYS_API_URL = rawBase.replace(/\/+$/, '');

const TOKEN_KEY = 'basesys_admin_token';

export function getAdminToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore storage restrictions */
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${BASESYS_API_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (Array.isArray(data?.message) ? data.message.join(', ') : data?.message) ||
      data?.error ||
      `Erro HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export interface AdminUser {
  id: string;
  nome: string;
  email: string;
  role?: string;
  admin_plataforma_nivel?: string | null;
}

export interface EmpresaItem {
  id: string;
  nome: string;
  nome_fantasia?: string | null;
  cnpj?: string | null;
  email?: string | null;
  telefone?: string | null;
  segmento_codigo?: string | null;
  sistema?: 'nexaerp' | 'tramite' | string | null;
  status_codigo?: string | null;
  status?: string | null;
  plano_nome?: string | null;
  criado_em?: string;
}

export interface FaturaItem {
  id: string;
  empresa_id: string;
  empresa_nome?: string | null;
  valor: number;
  status: string;
  vencimento?: string | null;
  forma_pagamento?: string | null;
  pago_em?: string | null;
  descricao?: string | null;
}

export interface PlanoItem {
  id: string;
  codigo: string;
  nome: string;
  valor_mensal: number;
  valor_anual?: number | null;
  ativo: boolean;
  sistema?: string | null;
  segmento?: string | null;
  descricao?: string | null;
}

export const TRAMITE_API_URL = (
  (import.meta.env.VITE_TRAMITE_API_URL as string | undefined) || 'http://127.0.0.1:3000'
).replace(/\/+$/, '');
const TRAMITE_BASESYS_KEY =
  (import.meta.env.VITE_TRAMITE_BASESYS_KEY as string | undefined) || '';

export interface EscritorioTramite {
  id: number;
  nome: string;
  ativo: boolean;
  criado_em: string;
  total_usuarios: number;
  total_processos: number;
  dono_nome: string | null;
  dono_email: string | null;
}

async function reqTramite<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (TRAMITE_BASESYS_KEY && !headers.has('X-BaseSys-Key')) {
    headers.set('X-BaseSys-Key', TRAMITE_BASESYS_KEY);
  }
  const res = await fetch(`${TRAMITE_API_URL}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.erro || data?.message || `Erro HTTP ${res.status} na API do Trâmite`);
  }
  return data as T;
}

export const tramiteApi = {
  saude: () => reqTramite<{ ok: boolean; sistema: string; total: number; ativos: number }>('/api/basesys/saude'),
  listarEscritorios: () => reqTramite<{ escritorios: EscritorioTramite[] }>('/api/basesys/escritorios'),
  criarEscritorio: (body: {
    escritorio: string;
    responsavel: string;
    email: string;
    oab?: string;
    senha?: string;
  }) =>
    reqTramite<{
      escritorio: EscritorioTramite;
      usuario: { id: number; nome: string; email: string };
      senha_provisoria?: string;
    }>('/api/basesys/escritorios', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  atualizarEscritorio: (id: number, body: { ativo?: boolean; nome?: string }) =>
    reqTramite<{ escritorio: EscritorioTramite }>(`/api/basesys/escritorios/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
};

export const basesysApi = {
  // Autenticação
  async login(email: string, senha: string) {
    const res = await req<{ access_token?: string; token?: string; user?: AdminUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, senha }),
    });
    const tok = res.access_token || res.token;
    if (tok) setAdminToken(tok);
    return res;
  },
  me: () => req<{ user?: AdminUser } & AdminUser>('/api/auth/me'),
  async logout() {
    await req('/api/auth/logout', { method: 'POST' }).catch(() => null);
    setAdminToken(null);
  },

  // Admin Stats & Config
  getStats: () => req<Record<string, any>>('/api/admin/stats'),
  getConfiguracoes: () => req<Record<string, any>>('/api/admin/configuracoes'),
  saveConfiguracoes: (body: Record<string, any>) =>
    req<Record<string, any>>('/api/admin/configuracoes', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  testarGateway: (body: { gateway?: string; apiKey?: string; chave1?: string; sandbox?: boolean }) =>
    req<{ ok?: boolean; valid?: boolean; message?: string }>('/api/admin/gateway/validar', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Empresas
  getEmpresas: (params?: { segmento?: string; busca?: string }) => {
    const q = new URLSearchParams();
    if (params?.segmento && params.segmento !== 'todos') q.set('segmento', params.segmento);
    if (params?.busca) q.set('busca', params.busca);
    const qs = q.toString();
    return req<{ empresas?: EmpresaItem[]; data?: EmpresaItem[] } | EmpresaItem[]>(
      `/api/empresas${qs ? `?${qs}` : ''}`,
    );
  },
  updateEmpresa: (id: string, body: Record<string, any>) =>
    req<EmpresaItem>(`/api/empresas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteEmpresa: (id: string) => req(`/api/empresas/${id}`, { method: 'DELETE' }),

  // Faturas
  getFaturas: (params?: { status?: string }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== 'todas') q.set('status', params.status);
    const qs = q.toString();
    return req<{ faturas?: FaturaItem[]; data?: FaturaItem[] } | FaturaItem[]>(
      `/api/faturas${qs ? `?${qs}` : ''}`,
    );
  },
  createFatura: (body: { empresa_id: string; valor: number; vencimento: string; descricao?: string }) =>
    req('/api/faturas', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  cancelFatura: (id: string) => req(`/api/faturas/${id}/cancelar`, { method: 'PATCH' }),

  // Planos
  getPlanosPublicos: () => req<{ planos?: PlanoItem[]; data?: PlanoItem[] } | PlanoItem[]>('/api/planos'),
  getPlanosAdmin: () => req<{ planos?: PlanoItem[]; data?: PlanoItem[] } | PlanoItem[]>('/api/planos/admin/todos'),

  // Pagamentos (Asaas: Pix e Cartão)
  iniciarPix: (body: Record<string, any>) =>
    req<{
      paymentId?: string;
      id?: string;
      qrCode?: string;
      qr_code?: string;
      encodedImage?: string;
      pixCopiaECola?: string;
      payload?: string;
      expirationDate?: string;
      status?: string;
    }>('/api/pagamentos/pix/gerar', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `pix-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    }),
  consultarStatusPix: (paymentId: string) =>
    req<{ status?: string; pago?: boolean }>(`/api/pagamentos/pix/status/${encodeURIComponent(paymentId)}`),
  processarCartao: (body: Record<string, any>) =>
    req<{ status?: string; approved?: boolean; message?: string }>('/api/pagamentos/cartao/processar', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    }),
};
