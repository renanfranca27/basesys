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
    cache: 'no-store',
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
  sync_estado?: string | null;
  sync_erro?: string | null;
  ultima_sincronizacao_em?: string | null;
  criado_em?: string;
  plano_codigo?: string | null;
  plano_nome?: string | null;
  ciclo_cobranca?: string | null;
  assinatura_status?: string | null;
  assinatura_id?: string | null;
  asaas_subscription_id?: string | null;
  asaas_status?: string | null;
  forma_pagamento?: string | null;
  valor_mensal?: number | null;
  valor_contratado?: number | null;
  data_compra?: string | null;
  pagamento_confirmado_em?: string | null;
  ultima_renovacao_em?: string | null;
  total_renovacoes?: number | null;
  periodo_atual_inicio?: string | null;
  periodo_atual_fim?: string | null;
  proximo_vencimento?: string | null;
  data_expiracao?: string | null;
  cancelado_em?: string | null;
  ambiente?: string | null;
  max_usuarios?: number | null;
  modulos_slugs?: string[] | null;
  estado_licenca?: string | null;
  licenca_vigente?: boolean;
  recorrencia_cancelada?: boolean;
  provisionamento_pendente?: boolean;
  expiracao_vigente_ymd?: string | null;
}

export interface AssinaturaDiretaResumo {
  id: string;
  sistema: string;
  plano_nome?: string | null;
  plano_codigo?: string | null;
  ciclo_cobranca?: string | null;
  status: string;
  asaas_subscription_id?: string | null;
  asaas_status?: string | null;
  valor_mensal?: number | null;
  valor_contratado?: number | null;
  data_compra?: string | null;
  pagamento_confirmado_em?: string | null;
  proximo_vencimento?: string | null;
  data_expiracao?: string | null;
  estado_licenca?: string | null;
  licenca_vigente?: boolean;
  recorrencia_cancelada?: boolean;
  provisionamento_pendente?: boolean;
  expiracao_vigente_ymd?: string | null;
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
  assinatura_direta?: AssinaturaDiretaResumo | null;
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
  max_usuarios?: number | null;
  recursos?: string | string[] | null;
  funcionalidades?: string[];
  limites?: Record<string, any>;
  modulos_slugs?: string[];
  modulos?: string[];
  destaque?: boolean;
  ativo: boolean;
  ordem?: number;
}

export interface AssinaturaCentral {
  id: string;
  cliente_id?: string | null;
  sistema: string;
  plano_id?: string | null;
  plano_codigo?: string | null;
  plano_nome?: string | null;
  cliente_nome: string;
  cliente_email?: string | null;
  cliente_externo_id?: string | null;
  status: 'ativa' | 'pendente' | 'suspensa' | 'cancelada' | 'trial' | string;
  ciclo_cobranca?: 'mensal' | 'anual' | string;
  valor?: number;
  valor_mensal?: number | null;
  valor_contratado?: number | null;
  modulos_slugs?: string[] | null;
  limites?: Record<string, any>;
  sync_estado?: string | null;
  sync_erro?: string | null;
  periodicidade?: string;
  data_compra?: string | null;
  pagamento_confirmado_em?: string | null;
  proximo_vencimento?: string | null;
  data_expiracao?: string | null;
  cancelado_em?: string | null;
  ambiente?: string | null;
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
  confirmado_em?: string | null;
  recebido_em?: string | null;
  estornado_em?: string | null;
  valor_estornado?: number | null;
  status_financeiro?: string | null;
  asaas_subscription_id?: string | null;
  asaas_payment_id?: string | null;
  ambiente?: string | null;
  assinatura_ambiente?: string | null;
  plano_nome?: string | null;
  ciclo_cobranca?: string | null;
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
  listarModulos: () =>
    reqBackend<{ modulos: Array<{ id: string; slug: string; nome: string; grupo?: string; ativo: boolean }> }>(
      '/api/basesys-admin/tramite-v2/modulos',
    ),
  listarEscritorios: () =>
    reqBackend<{ escritorios: EscritorioTramite[] }>('/api/basesys-admin/tramite-v2/escritorios'),
  getEscritorio: (id: number | string) =>
    reqBackend<{ escritorio: EscritorioTramite; vinculo: ClienteVinculo | null; assinatura: AssinaturaCentral | null }>(
      `/api/basesys-admin/tramite-v2/escritorios/${id}`,
    ),
  listarUsuarios: (id: number | string) =>
    reqBackend<{ usuarios: Array<{ id: number; nome: string; email: string; papel: string; ativo: boolean }> }>(
      `/api/basesys-admin/tramite-v2/escritorios/${id}/usuarios`,
    ),
  provisionarEscritorio: (
    body: {
      clienteId?: string;
      escritorio: string;
      responsavel: string;
      email: string;
      oab?: string;
      senha?: string;
      planoId?: string;
      planoCodigo?: string;
      cicloCobranca?: 'mensal' | 'anual';
      maxUsuarios?: number | null;
      modulosAtivos?: string[] | null;
      documento?: string;
      telefone?: string;
    },
    idempotencyKey?: string,
  ) =>
    reqBackend<{
      ok: boolean;
      idempotente: boolean;
      idempotency_key: string;
      cliente: ClienteCentral;
      vinculo: ClienteVinculo;
      assinatura: AssinaturaCentral;
      escritorio: EscritorioTramite;
      usuario: { id: number; nome: string; email: string };
      senha_provisoria?: string;
    }>('/api/basesys-admin/tramite/escritorios/provisionar', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
    }),
  reprocessarProvisionamento: (body: {
    idempotency_key: string;
    clienteId: string;
    planoId?: string;
    planoCodigo?: string;
    escritorio?: string;
    responsavel?: string;
    email?: string;
    cicloCobranca?: 'mensal' | 'anual';
  }) =>
    reqBackend<{ ok: boolean; idempotente: boolean; vinculo: ClienteVinculo; assinatura: AssinaturaCentral; escritorio: EscritorioTramite }>(
      '/api/basesys-admin/tramite/escritorios/reprocessar-provisionamento',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),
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
  atualizarEscritorio: (id: number | string, body: { nome?: string }) =>
    reqBackend<{ escritorio: EscritorioTramite }>(`/api/basesys-admin/tramite-v2/escritorios/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: { 'x-idempotency-key': `tramite-patch-${id}-${Date.now()}` },
    }),
  atualizarStatusEscritorio: (
    id: number | string,
    body: { status: 'ativa' | 'suspensa' | 'bloqueada' | 'cancelada'; motivo?: string },
  ) =>
    reqBackend<{ ok: boolean; escritorio: EscritorioTramite; idempotency_key: string }>(
      `/api/basesys-admin/tramite-v2/escritorios/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
        headers: { 'x-idempotency-key': `tramite-status-${id}-${Date.now()}` },
      },
    ),
  atualizarEntitlementsEscritorio: (
    id: number | string,
    body: {
      planoId?: string;
      planoCodigo?: string;
      cicloCobranca?: 'mensal' | 'anual';
      maxUsuarios?: number | null;
      modulosAtivos?: string[] | null;
      licencaExpiraEm?: string | null;
    },
  ) =>
    reqBackend<{ ok: boolean; escritorio: EscritorioTramite; idempotency_key: string }>(
      `/api/basesys-admin/tramite-v2/escritorios/${id}/entitlements`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
        headers: { 'x-idempotency-key': `tramite-ent-${id}-${Date.now()}` },
      },
    ),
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
      periodos?: Array<{
        id: string;
        assinatura_id: string;
        numero_periodo: number;
        ciclo_cobranca: string;
        data_inicio: string;
        data_fim: string;
        status: string;
      }>;
      faturas?: FaturaCentral[];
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
  deleteCliente: (id: string, idempotencyKey?: string) =>
    reqBackend<{
      ok: boolean;
      idempotente?: boolean;
      desativado_logicamente: boolean;
      cliente: ClienteCentral;
      vinculos_preservados: number;
      assinaturas_preservadas?: number;
      faturas_preservadas?: number;
      sincronizacao?: { completa: boolean; pendentes: number; resultados: any[] };
      reprocessavel?: boolean;
      message?: string;
    }>(`/api/basesys-admin/clientes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : undefined,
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
  updateAssinatura: (
    id: string,
    body: Partial<AssinaturaCentral> & {
      motivo?: string;
      modo_cancelamento?: 'fim_do_periodo' | 'imediato';
      revogar_imediato?: boolean;
      data_expiracao_licenca?: string;
      plano_id_reativacao?: string;
    },
    idempotencyKey?: string,
  ) =>
    reqBackend<{ assinatura: AssinaturaCentral; modo_cancelamento?: string; acesso_mantido_ate?: string; nexa?: any }>(`/api/basesys-admin/assinaturas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
    }),
  cancelarAssinaturaImediato: (id: string, motivo: string, idempotencyKey?: string) =>
    reqBackend<{ ok: boolean; modo_cancelamento: 'imediato'; assinatura: AssinaturaCentral; sync_estado?: string }>(
      `/api/basesys-admin/assinaturas/${encodeURIComponent(id)}/cancelar-imediato`,
      {
        method: 'POST',
        body: JSON.stringify({ motivo }),
        headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
      },
    ),
  reprocessarSyncAssinatura: (id: string, idempotencyKey?: string) =>
    reqBackend<{ ok: boolean; assinatura: AssinaturaCentral; idempotente?: boolean }>(
      `/api/basesys-admin/assinaturas/${encodeURIComponent(id)}/reprocessar-sync`,
      {
        method: 'POST',
        body: JSON.stringify({}),
        headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
      },
    ),
  reprocessarSyncVinculo: (clienteId: string, vinculoId: string, status?: 'ativo' | 'suspenso') =>
    reqBackend<{ ok: boolean; vinculo: ClienteVinculo; cached?: boolean }>(
      `/api/basesys-admin/clientes/${encodeURIComponent(clienteId)}/vinculos/${encodeURIComponent(vinculoId)}/reprocessar`,
      {
        method: 'POST',
        body: JSON.stringify(status ? { status } : {}),
      },
    ),

  // Integração Oficial NexaERP V2 (Etapa B.1 — /api/basesys-admin/nexaerp-v2/*)
  getStatsCentral: () => reqBackend<Record<string, any>>('/api/basesys-admin/stats'),
  getAnalytics: (params?: { periodo?: string; sistema?: string }) => {
    const q = new URLSearchParams();
    if (params?.periodo) q.set('periodo', params.periodo);
    if (params?.sistema) q.set('sistema', params.sistema);
    const qs = q.toString();
    return reqBackend<any>(`/api/basesys-admin/analytics${qs ? `?${qs}` : ''}`);
  },
  getModulosCatalogo: () =>
    reqBackend<{ modulos: Array<{ id: string; slug: string; codigo: string; nome: string; descricao?: string; ativo?: boolean }> }>(
      '/api/basesys-admin/modulos-catalogo',
    ),
  provisionarEmpresaNexa: (body: Record<string, any>, idempotencyKey?: string) =>
    reqBackend<{
      ok: boolean;
      idempotente?: boolean;
      idempotency_key: string;
      cliente: ClienteCentral;
      vinculo: ClienteVinculo;
      assinatura: AssinaturaCentral;
      empresa_id: string;
      usuario_id?: string | null;
      nexa?: any;
    }>('/api/basesys-admin/nexaerp/empresas/provisionar', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
    }),
  reprocessarProvisionamentoNexa: (idempotency_key: string) =>
    reqBackend<any>('/api/basesys-admin/nexaerp/empresas/reprocessar-provisionamento', {
      method: 'POST',
      body: JSON.stringify({ idempotency_key }),
    }),
  aplicarStatusEmpresaNexa: (
    empresaId: string,
    body: { status: string; motivo: string; origemDecisao?: string; proximaCobranca?: string; planoIdReativacao?: string },
    idempotencyKey?: string,
  ) =>
    reqBackend<any>(`/api/basesys-admin/nexaerp-v2/empresas/${encodeURIComponent(empresaId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
    }),
  aplicarEntitlementsEmpresaNexa: (
    empresaId: string,
    body: {
      planoId?: string;
      planoCodigo?: string;
      cicloCobranca?: string;
      valorMensal?: number;
      valorContratado?: number;
      modulosSlugs?: string[];
      proximaCobranca?: string;
      dataExpiracaoLicenca?: string;
    },
    idempotencyKey?: string,
  ) =>
    reqBackend<any>(`/api/basesys-admin/nexaerp-v2/empresas/${encodeURIComponent(empresaId)}/entitlements`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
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

  // Checkout Público (BaseSys como fonte única de verdade para planos)
  getPlanosPublicos: (sistema: 'nexaerp' | 'tramite' = 'nexaerp') =>
    basesysPublicApi.listarPlanosPublicos(sistema),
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

// ── API Pública de Cadastro e Checkout do Trâmite (sem token administrativo) ──
async function reqPublic<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASESYS_BACKEND_URL}${path}`, {
    ...init,
    cache: 'no-store',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (Array.isArray(data?.erros) ? data.erros.join('\n') : null) ||
      (Array.isArray(data?.message) ? data.message.join(', ') : data?.message) ||
      data?.erro ||
      data?.error ||
      `Erro HTTP ${res.status}`;
    const err = Object.assign(new Error(msg), {
      status: res.status,
      codigo: data?.codigo || null,
      valor_atual: data?.valor_atual ?? null,
      catalogo_versao: data?.catalogo_versao ?? null,
    });
    throw err;
  }
  return data as T;
}

export interface PlanoPublicoItem {
  id: string;
  sistema?: string;
  codigo: string;
  nome: string;
  descricao: string | null;
  valor_mensal: number | string;
  preco_mensal?: number;
  valor_anual: number | string | null;
  preco_anual?: number | null;
  destaque: boolean;
  max_usuarios: number | null;
  recursos: string | null;
  limites?: Record<string, any>;
  modulos_slugs: string[];
  modulos_inclusos?: string[];
  modulos_detalhes?: Array<{ id: string; slug: string; nome: string }>;
  ciclos_disponiveis?: Array<'mensal' | 'anual'>;
  ordem: number;
}

export interface CadastroNexaPayload {
  razao_social: string;
  cnpj: string;
  telefone: string;
  cep: string;
  rua: string;
  numero: string;
  complemento?: string;
  bairro: string;
  uf: string;
  cidade: string;
  responsavel_nome: string;
  responsavel_cpf: string;
  responsavel_email: string;
  segmento_codigo: 'lojas' | 'mercados' | 'bares' | 'saloes';
  plano_id: string;
  ciclo_cobranca: 'mensal' | 'anual';
  valor_esperado?: number;
}

export interface CadastroNexaResponse {
  checkout_id: string;
  checkout_token: string;
  status: string;
  expira_em: string;
  fatura_id: string;
  assinatura_id: string;
  valor: number;
  ciclo_cobranca: 'mensal' | 'anual';
  segmento_codigo: string;
  plano: {
    id: string;
    nome: string;
    descricao: string | null;
    recursos: string | null;
    max_usuarios: number | null;
    limites?: Record<string, any>;
  };
  empresa: {
    razao_social: string;
    email: string;
  };
}

export interface CheckoutNexaStatusResponse {
  checkout_id: string;
  sistema: 'nexaerp';
  status: 'aguardando_pagamento' | 'pagamento_pendente' | 'pago' | 'expirado' | 'cancelado' | string;
  fatura_status: string;
  metodo_pagamento: 'pix' | 'cartao' | null;
  valor: number;
  ciclo_cobranca: 'mensal' | 'anual';
  expira_em: string;
  pago_em: string | null;
  segmento_codigo?: string | null;
  empresa: {
    razao_social: string;
    email: string;
  };
  plano: {
    id: string;
    nome: string;
    descricao: string | null;
    recursos: string | null;
    max_usuarios: number | null;
    limites?: Record<string, any>;
  };
  pix: {
    copia_e_cola: string;
    qr_code_base64: string | null;
    expira_em: string | null;
  } | null;
  empresa_criada?: boolean;
  nexaerp_url?: string;
}

export interface CadastroTramitePayload {
  razao_social: string;
  cnpj: string;
  telefone: string;
  cep: string;
  rua: string;
  numero: string;
  complemento?: string;
  bairro: string;
  uf: string;
  cidade: string;
  responsavel_nome: string;
  responsavel_cpf: string;
  responsavel_email: string;
  plano_id: string;
  ciclo_cobranca: 'mensal' | 'anual';
  valor_esperado?: number;
}

export interface CadastroTramiteResponse {
  checkout_id: string;
  checkout_token: string;
  status: string;
  expira_em: string;
  fatura_id: string;
  assinatura_id: string;
  valor: number;
  ciclo_cobranca: 'mensal' | 'anual';
  plano: {
    id: string;
    nome: string;
    descricao: string | null;
    recursos: string | null;
    max_usuarios: number | null;
  };
  empresa: {
    razao_social: string;
    email: string;
  };
}

export interface CheckoutTramiteStatusResponse {
  checkout_id: string;
  status: 'aguardando_pagamento' | 'pagamento_pendente' | 'pago' | 'expirado' | 'cancelado' | string;
  fatura_status: string;
  metodo_pagamento: 'pix' | 'cartao' | null;
  valor: number;
  ciclo_cobranca: 'mensal' | 'anual';
  expira_em: string;
  pago_em: string | null;
  empresa: {
    razao_social: string;
    email: string;
  };
  plano: {
    id: string;
    nome: string;
    descricao: string | null;
    recursos: string | null;
    max_usuarios: number | null;
  };
  pix: {
    copia_e_cola: string;
    qr_code_base64: string | null;
    expira_em: string | null;
  } | null;
  escritorio_criado?: boolean;
  email_acesso_status?: 'pendente' | 'enviado' | 'falha' | null;
  tramite_url?: string;
  autorizacao_liberada: boolean;
  autorizacao_consumida?: boolean;
  autorizacao_expira_em: string | null;
  url_provisionamento: string | null;
}

export interface PagarCheckoutTramiteResponse {
  ok: boolean;
  idempotente?: boolean;
  metodo: 'pix' | 'cartao';
  status: string;
  gateway_status?: string;
  subscription_id?: string | null;
  payment_id: string;
  pix?: {
    copia_e_cola: string;
    qr_code_base64: string | null;
    expira_em: string | null;
  };
}

export const basesysPublicApi = {
  listarPlanosPublicos: (sistema = 'tramite') =>
    reqPublic<{
      sistema: string;
      catalogo_versao?: number;
      catalogo_versao_global?: number;
      atualizado_em?: string | null;
      planos: PlanoPublicoItem[];
    }>(`/api/basesys-public/planos?sistema=${encodeURIComponent(sistema)}`),

  obterPlanoPublico: (idOrCodigo: string, sistema?: 'nexaerp' | 'tramite') => {
    const qs = sistema ? `?sistema=${encodeURIComponent(sistema)}` : '';
    return reqPublic<{
      sistema: string;
      catalogo_versao?: number;
      atualizado_em?: string | null;
      plano: PlanoPublicoItem;
    }>(`/api/basesys-public/planos/${encodeURIComponent(idOrCodigo)}${qs}`);
  },

  criarCadastroTramite: (payload: CadastroTramitePayload) =>
    reqPublic<CadastroTramiteResponse>('/api/basesys-public/cadastros/tramite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  consultarCheckoutTramite: (checkoutId: string, checkoutToken: string) =>
    reqPublic<CheckoutTramiteStatusResponse>(
      `/api/basesys-public/tramite/checkouts/${encodeURIComponent(checkoutId)}`,
      {
        headers: { 'X-Checkout-Token': checkoutToken },
      },
    ),

  pagarCheckoutTramite: (
    checkoutId: string,
    checkoutToken: string,
    idempotencyKey: string,
    payload:
      | { metodo: 'pix' }
      | {
          metodo: 'cartao';
          cartao: {
            holderName: string;
            number: string;
            expiryMonth: string;
            expiryYear: string;
            ccv: string;
          };
        },
  ) =>
    reqPublic<PagarCheckoutTramiteResponse>(
      `/api/basesys-public/tramite/checkouts/${encodeURIComponent(checkoutId)}/pagar`,
      {
        method: 'POST',
        headers: {
          'X-Checkout-Token': checkoutToken,
          'X-Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      },
    ),

  criarCadastroNexa: (payload: CadastroNexaPayload) =>
    reqPublic<CadastroNexaResponse>('/api/basesys-public/cadastros/nexaerp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  consultarCheckoutNexa: (checkoutId: string, checkoutToken: string) =>
    reqPublic<CheckoutNexaStatusResponse>(
      `/api/basesys-public/nexaerp/checkouts/${encodeURIComponent(checkoutId)}`,
      {
        headers: { 'X-Checkout-Token': checkoutToken },
      },
    ),

  pagarCheckoutNexa: (
    checkoutId: string,
    checkoutToken: string,
    idempotencyKey: string,
    payload:
      | { metodo: 'pix' }
      | {
          metodo: 'cartao';
          cartao: {
            holderName: string;
            number: string;
            expiryMonth: string;
            expiryYear: string;
            ccv: string;
          };
        },
  ) =>
    reqPublic<PagarCheckoutTramiteResponse>(
      `/api/basesys-public/nexaerp/checkouts/${encodeURIComponent(checkoutId)}/pagar`,
      {
        method: 'POST',
        headers: {
          'X-Checkout-Token': checkoutToken,
          'X-Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      },
    ),
};
