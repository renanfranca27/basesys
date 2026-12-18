// Cliente HTTP para o Backend Central da BaseSys (Admin Central, Clientes, Sistemas, Planos, Assinaturas, Faturas e Proxies Seguros)

const rawBackend =
  (import.meta.env.VITE_BASESYS_BACKEND_URL as string | undefined) ||
  (import.meta.env.PROD ? 'https://basesys-api.shardweb.app' : 'http://127.0.0.1:3002');
export const BASESYS_BACKEND_URL = rawBackend.replace(/\/+$/, '');

const rawLegacyApi =
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://nexaerp.shardweb.app';
export const BASESYS_API_URL = rawLegacyApi.replace(/\/+$/, '');

const TOKEN_KEY = 'basesys_admin_token';
const NEXA_TOKEN_KEY = 'basesys_nexa_token';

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

export function getNexaToken(): string | null {
  try {
    return window.localStorage.getItem(NEXA_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setNexaToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(NEXA_TOKEN_KEY, token);
    else window.localStorage.removeItem(NEXA_TOKEN_KEY);
  } catch {
    /* ignore storage restrictions */
  }
}

async function reqBackend<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const nexaToken = getNexaToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (nexaToken && !headers.has('X-Nexa-Token')) {
    headers.set('X-Nexa-Token', nexaToken);
  }

  const res = await fetch(`${BASESYS_BACKEND_URL}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (Array.isArray(data?.message) ? data.message.join(', ') : data?.message) ||
      data?.erro ||
      data?.error ||
      `Erro HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

async function reqLegacy<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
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

export interface AdminCapabilities {
  canCreateEmpresa: boolean;
  canManageEmpresas: boolean;
  canManagePlanos: boolean;
  canManageConfiguracoes: boolean;
  canManageAssinaturas: boolean;
  canManageSistemas: boolean;
  canManageAdmins: boolean;
  canReenviarAcesso: boolean;
  canRegularizarAcessoEmergencial: boolean;
  canOperateFinanceiro: boolean;
  canOperateFilaEmail: boolean;
  canViewAuditoria: boolean;
}

export interface AdminUser {
  id: string;
  nome: string;
  email: string;
  nivel: 'superadmin' | 'admin' | 'financeiro' | 'suporte' | string;
  ativo?: boolean;
  criado_em?: string;
}

export interface ClienteVinculo {
  id: string;
  cliente_id: string;
  sistema: string;
  externo_id: string;
  externo_nome?: string | null;
  status?: string;
  criado_em?: string;
}

export interface ClienteCentral {
  id: string;
  nome: string;
  razao_social?: string | null;
  documento?: string | null;
  email?: string | null;
  telefone?: string | null;
  observacoes?: string | null;
  ativo: boolean;
  vinculos?: ClienteVinculo[];
  criado_em?: string;
}

export interface SistemaItem {
  id: string;
  codigo: string;
  nome: string;
  descricao?: string | null;
  api_base_url?: string | null;
  ativo: boolean;
  configuracoes?: Record<string, any>;
}

export interface PlanoCentral {
  id: string;
  sistema: string;
  codigo: string;
  nome: string;
  descricao?: string | null;
  valor_mensal: number;
  valor_anual?: number | null;
  periodicidade?: string;
  funcionalidades?: string[];
  limites?: Record<string, any>;
  modulos?: string[];
  ativo: boolean;
}

export interface AssinaturaCentral {
  id: string;
  cliente_id?: string | null;
  sistema: string;
  plano_id?: string | null;
  plano_nome?: string | null;
  cliente_nome: string;
  cliente_email?: string | null;
  cliente_externo_id?: string | null;
  status: 'ativa' | 'suspensa' | 'cancelada' | 'trial' | string;
  valor?: number;
  periodicidade?: string;
  proximo_vencimento?: string | null;
  criado_em?: string;
}

export interface FaturaCentral {
  id: string;
  assinatura_id?: string | null;
  sistema: string;
  cliente_nome: string;
  valor: number;
  status: string;
  vencimento?: string | null;
  metodo?: string | null;
  pago_em?: string | null;
  descricao?: string | null;
  gateway_id?: string | null;
  criado_em?: string;
}

export interface AuditoriaItem {
  id: string;
  admin_email?: string | null;
  admin_nivel?: string | null;
  acao: string;
  entidade: string;
  entidade_id?: string | null;
  sistema_codigo?: string | null;
  detalhes?: Record<string, any>;
  criado_em: string;
}

export interface IntegracaoLogItem {
  id: string;
  sistema_codigo: string;
  operacao: string;
  endpoint?: string | null;
  idempotency_key?: string | null;
  status_http?: number | null;
  sucesso: boolean;
  erro?: string | null;
  duracao_ms?: number | null;
  criado_em: string;
}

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

export interface EmpresaNexa {
  id: string;
  nome: string;
  nome_fantasia?: string | null;
  cnpj?: string | null;
  email?: string | null;
  telefone?: string | null;
  segmento_codigo?: string | null;
  status_codigo?: string | null;
  status?: string | null;
  plano_nome?: string | null;
  criado_em?: string;
}

export const tramiteApi = {
  saude: () =>
    reqBackend<{ ok: boolean; sistema: string; total: number; ativos: number }>(
      '/api/basesys-admin/tramite/saude',
    ),
  listarEscritorios: () =>
    reqBackend<{ escritorios: EscritorioTramite[] }>('/api/basesys-admin/tramite/escritorios'),
  criarEscritorio: (body: {
    escritorio: string;
    responsavel: string;
    email: string;
    oab?: string;
    senha?: string;
  }) =>
    reqBackend<{
      escritorio: EscritorioTramite;
      usuario: { id: number; nome: string; email: string };
      senha_provisoria?: string;
    }>('/api/basesys-admin/tramite/escritorios', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `tramite-create-${Date.now()}` },
    }),
  atualizarEscritorio: (id: number, body: { ativo?: boolean; nome?: string }) =>
    reqBackend<{ escritorio: EscritorioTramite }>(`/api/basesys-admin/tramite/escritorios/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `tramite-patch-${id}-${Date.now()}` },
    }),
};

export const nexaerpProxyApi = {
  async login(email: string, senha: string) {
    const res = await reqBackend<{ access_token?: string; token?: string; user?: any }>(
      '/api/basesys-admin/nexaerp/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, senha }),
      },
    );
    const tok = res.access_token || res.token;
    if (tok) setNexaToken(tok);
    return res;
  },
  getStats: () => reqBackend<Record<string, any>>('/api/basesys-admin/nexaerp/admin/stats'),
  getEmpresas: (params?: { segmento?: string; busca?: string }) => {
    const q = new URLSearchParams();
    if (params?.segmento && params.segmento !== 'todos') q.set('segmento', params.segmento);
    if (params?.busca) q.set('busca', params.busca);
    const qs = q.toString();
    return reqBackend<{ empresas?: EmpresaNexa[]; data?: EmpresaNexa[] } | EmpresaNexa[]>(
      `/api/basesys-admin/nexaerp/empresas${qs ? `?${qs}` : ''}`,
    );
  },
  updateEmpresa: (id: string, body: Record<string, any>) =>
    reqBackend<EmpresaNexa>(`/api/basesys-admin/nexaerp/empresas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteEmpresa: (id: string) =>
    reqBackend(`/api/basesys-admin/nexaerp/empresas/${id}`, { method: 'DELETE' }),
  reprocessarAtivacao: (id: string) =>
    reqBackend(`/api/basesys-admin/nexaerp/empresas/${id}/reprocessar-ativacao`, { method: 'POST' }),
  reenviarAcesso: (id: string) =>
    reqBackend(`/api/basesys-admin/nexaerp/empresas/${id}/reenviar-acesso`, { method: 'POST' }),
  getFaturas: (params?: { status?: string }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== 'todas') q.set('status', params.status);
    const qs = q.toString();
    return reqBackend<{ faturas?: any[]; data?: any[] } | any[]>(
      `/api/basesys-admin/nexaerp/faturas${qs ? `?${qs}` : ''}`,
    );
  },
  getPedidos: () => reqBackend<any>('/api/basesys-admin/nexaerp/pedidos'),
  getMailFila: () => reqBackend<any>('/api/basesys-admin/nexaerp/mail/fila'),
  testarGateway: (body: { gateway?: string; apiKey?: string; chave1?: string; sandbox?: boolean }) =>
    reqBackend<{ ok?: boolean; valid?: boolean; message?: string }>(
      '/api/basesys-admin/nexaerp/admin/gateway/validar',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),
};

export const basesysApi = {
  // Autenticação Central BaseSys
  authEstado: () => reqBackend<{ precisa_bootstrap: boolean }>('/api/basesys-admin/auth/estado'),
  bootstrap: (body: { nome: string; email: string; senha: string }) =>
    reqBackend<{ ok: boolean; admin: AdminUser }>('/api/basesys-admin/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  async login(email: string, senha: string) {
    const res = await reqBackend<{
      access_token: string;
      admin: AdminUser;
      capabilities: AdminCapabilities;
    }>('/api/basesys-admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, senha }),
    });
    if (res.access_token) setAdminToken(res.access_token);
    return res;
  },
  me: () => reqBackend<{ admin: AdminUser; capabilities: AdminCapabilities }>('/api/basesys-admin/me'),
  esqueciSenha: (email: string, redirect_to?: string) =>
    reqBackend<{ ok: boolean }>('/api/basesys-admin/auth/esqueci-senha', {
      method: 'POST',
      body: JSON.stringify({ email, redirect_to }),
    }),
  redefinirSenha: (access_token: string, nova_senha: string) =>
    reqBackend<{ ok: boolean }>('/api/basesys-admin/auth/redefinir-senha', {
      method: 'POST',
      body: JSON.stringify({ access_token, nova_senha }),
    }),
  logout() {
    setAdminToken(null);
    setNexaToken(null);
  },

  // Dashboard Global
  getDashboard: () =>
    reqBackend<{
      sistemas: SistemaItem[];
      planos_ativos: number;
      assinaturas_ativas: number;
      faturas_pagas: number;
      receita_total: number;
    }>('/api/basesys-admin/dashboard'),

  // Clientes Centrais & Vínculos & Empresas e Acessos
  getEmpresasAcessos: (params?: { produto?: string; status?: string; busca?: string }) => {
    const q = new URLSearchParams();
    if (params?.produto && params.produto !== 'todos') q.set('produto', params.produto);
    if (params?.status && params.status !== 'todos') q.set('status', params.status);
    if (params?.busca) q.set('busca', params.busca);
    const qs = q.toString();
    return reqBackend<{ empresas: ClienteCentral[]; total: number }>(
      `/api/basesys-admin/empresas-acessos${qs ? `?${qs}` : ''}`,
    );
  },
  getClienteDetalhes: (id: string) =>
    reqBackend<{
      cliente: ClienteCentral;
      vinculos: ClienteVinculo[];
      assinaturas: AssinaturaCentral[];
      auditoria: AuditoriaItem[];
    }>(`/api/basesys-admin/clientes/${encodeURIComponent(id)}/detalhes`),
  atualizarStatusVinculo: (clienteId: string, vinculoId: string, status: 'ativo' | 'suspenso') =>
    reqBackend<{ vinculo: ClienteVinculo }>(
      `/api/basesys-admin/clientes/${encodeURIComponent(clienteId)}/vinculos/${encodeURIComponent(vinculoId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
        headers: { 'x-idempotency-key': `vinc-${vinculoId}-${status}-${Date.now()}` },
      },
    ),
  getClientes: () => reqBackend<{ clientes: ClienteCentral[] }>('/api/basesys-admin/clientes'),
  createCliente: (body: {
    nome: string;
    razao_social?: string;
    documento?: string;
    email?: string;
    telefone?: string;
    observacoes?: string;
  }) =>
    reqBackend<{ cliente: ClienteCentral }>('/api/basesys-admin/clientes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCliente: (id: string, body: Partial<ClienteCentral>) =>
    reqBackend<{ cliente: ClienteCentral }>(`/api/basesys-admin/clientes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteVinculo: (clienteId: string, vinculoId: string) =>
    reqBackend<{ ok: boolean }>(
      `/api/basesys-admin/clientes/${encodeURIComponent(clienteId)}/vinculos/${encodeURIComponent(vinculoId)}`,
      { method: 'DELETE' },
    ),
  createVinculo: (
    clienteId: string,
    body: {
      sistema_codigo: string;
      produto_entidade_id: string;
      produto_entidade_nome?: string;
      status?: string;
      metadados?: Record<string, any>;
    },
  ) =>
    reqBackend<{ vinculo: ClienteVinculo }>(`/api/basesys-admin/clientes/${clienteId}/vinculos`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Sistemas
  getSistemas: () => reqBackend<{ sistemas: SistemaItem[] }>('/api/basesys-admin/sistemas'),
  createSistema: (body: {
    codigo: string;
    nome: string;
    descricao?: string;
    api_base_url?: string;
    configuracoes?: Record<string, any>;
  }) =>
    reqBackend<{ sistema: SistemaItem }>('/api/basesys-admin/sistemas', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Planos
  getPlanos: (sistema?: string) => {
    const qs = sistema && sistema !== 'todos' ? `?sistema=${encodeURIComponent(sistema)}` : '';
    return reqBackend<{ planos: PlanoCentral[] }>(`/api/basesys-admin/planos${qs}`);
  },
  createPlano: (body: Partial<PlanoCentral> & { codigo: string; nome: string }) =>
    reqBackend<{ plano: PlanoCentral }>('/api/basesys-admin/planos', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updatePlano: (id: string, body: Partial<PlanoCentral>) =>
    reqBackend<{ plano: PlanoCentral }>(`/api/basesys-admin/planos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deletePlano: (id: string) =>
    reqBackend<{ ok: boolean }>(`/api/basesys-admin/planos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Assinaturas
  getAssinaturas: (sistema?: string) => {
    const qs = sistema && sistema !== 'todos' ? `?sistema=${encodeURIComponent(sistema)}` : '';
    return reqBackend<{ assinaturas: AssinaturaCentral[] }>(`/api/basesys-admin/assinaturas${qs}`);
  },
  createAssinatura: (body: Partial<AssinaturaCentral> & { cliente_nome: string; sistema: string }) =>
    reqBackend<{ assinatura: AssinaturaCentral }>('/api/basesys-admin/assinaturas', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAssinatura: (id: string, body: Partial<AssinaturaCentral>) =>
    reqBackend<{ assinatura: AssinaturaCentral }>(`/api/basesys-admin/assinaturas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Faturas Centrais
  getFaturas: () => reqBackend<{ faturas: FaturaCentral[] }>('/api/basesys-admin/faturas'),
  createFatura: (body: {
    assinatura_id?: string;
    sistema_codigo?: string;
    cliente_nome: string;
    valor: number;
    vencimento?: string;
    forma_pagamento?: string;
    descricao?: string;
  }) =>
    reqBackend<{ fatura: FaturaCentral }>('/api/basesys-admin/faturas', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateFatura: (id: string, body: { status?: string; forma_pagamento?: string }) =>
    reqBackend<{ fatura: FaturaCentral }>(`/api/basesys-admin/faturas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  conciliarFatura: (id: string, body?: { metodo?: string; asaas_payment_id?: string }) =>
    reqBackend<{ fatura: FaturaCentral }>(`/api/basesys-admin/faturas/${encodeURIComponent(id)}/conciliar`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  // Admins & Permissões
  getAdmins: () => reqBackend<{ admins: AdminUser[] }>('/api/basesys-admin/admins'),
  createAdmin: (body: { nome: string; email: string; senha: string; nivel: string }) =>
    reqBackend<{ admin: AdminUser }>('/api/basesys-admin/admins', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Configurações & Auditoria & Logs
  getConfiguracoes: () =>
    reqBackend<{ configuracoes: Record<string, any> }>('/api/basesys-admin/configuracoes'),
  saveConfiguracoes: (body: Record<string, any>) =>
    reqBackend<{ ok: boolean }>('/api/basesys-admin/configuracoes', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getAuditoria: () => reqBackend<{ auditoria: AuditoriaItem[] }>('/api/basesys-admin/auditoria'),
  getIntegracaoLogs: () => reqBackend<{ logs: IntegracaoLogItem[] }>('/api/basesys-admin/integracoes/logs'),

  // Credenciais Asaas (exclusivo SuperAdmin; backend nunca retorna segredos)
  getAsaasCredenciais: () =>
    reqBackend<{
      gateway: string;
      ambiente: 'sandbox' | 'producao';
      api_url: string;
      api_key_configurada: boolean;
      api_key_mascarada: string | null;
      webhook_token_configurado: boolean;
      webhook_token_mascarado: string | null;
      origem: string;
      atualizado_em: string | null;
      atualizado_por_email: string | null;
      chave_mestra_configurada: boolean;
    }>('/api/basesys-admin/integracoes/asaas'),
  saveAsaasCredenciais: (body: {
    ambiente: 'sandbox' | 'producao';
    api_key?: string;
    webhook_token?: string;
  }) =>
    reqBackend<any>('/api/basesys-admin/integracoes/asaas', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  validarAsaasCredenciais: (body: { api_key?: string; sandbox?: boolean }) =>
    reqBackend<{ ok: boolean; resultado: { valido: boolean; ambiente?: string; erro?: string; conta?: { saldo?: number } } }>(
      '/api/basesys-admin/integracoes/asaas/validar',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  // Checkout Público (Asaas: Pix e Cartão via endpoint público legado)
  getPlanosPublicos: () => reqLegacy<{ planos?: any[]; data?: any[] } | any[]>('/api/planos'),
  iniciarPix: (body: Record<string, any>) =>
    reqLegacy<{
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
    reqLegacy<{ status?: string; pago?: boolean }>(`/api/pagamentos/pix/status/${encodeURIComponent(paymentId)}`),
  processarCartao: (body: Record<string, any>) =>
    reqLegacy<{ status?: string; approved?: boolean; message?: string }>('/api/pagamentos/cartao/processar', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    }),
};
