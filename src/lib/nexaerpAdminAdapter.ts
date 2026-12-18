import { BASESYS_BACKEND_URL, basesysApi, getAdminToken, getNexaToken } from '../services/basesysApi';

export type AdminPlataformaNivel = 'superadmin' | 'admin' | 'suporte' | 'financeiro';

export interface PlatformAdminUser {
  id: string;
  nome: string;
  email: string;
  actorTipo?: 'admin_plataforma';
  nivel: AdminPlataformaNivel | null;
  ativo?: boolean;
  empresa_id?: null;
}

export function isPlatformAdmin(user?: any): user is PlatformAdminUser {
  return Boolean(user && (user.actorTipo === 'admin_plataforma' || user.nivel));
}

export function getUser(): PlatformAdminUser | null {
  try {
    const raw = window.localStorage.getItem('basesys_admin_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { ...parsed, nivel: parsed?.nivel ?? null } as PlatformAdminUser;
  } catch {
    return null;
  }
}

export type SegmentoCodigoV2 = 'lojas' | 'mercados' | 'bares' | 'saloes' | string;
export type StatusEmpresaCodigoV2 =
  | 'ativa'
  | 'suspensa'
  | 'bloqueada'
  | 'pendente_pagamento'
  | 'pendente_onboarding'
  | string;
export type StatusEmpresaUpdatePermitidoV2 = 'ativa' | 'suspensa' | 'bloqueada' | string;
export type StatusFaturaCodigoV2 = 'aberta' | 'paga' | 'vencida' | 'cancelada' | 'estornada' | string;
export type CicloCobrancaV2 = 'mensal' | 'anual' | string;
export type FilaEmailStatusV2 = 'pendente' | 'enviado' | 'falha' | 'cancelado' | string;

export interface VwEmpresaResumoV2 {
  id: string;
  empresa_id?: string;
  nome: string;
  nome_fantasia?: string | null;
  razao_social: string;
  cnpj: string;
  cpf?: string | null;
  email: string;
  telefone?: string | null;
  segmento_codigo: SegmentoCodigoV2;
  segmento_nome: string;
  status_codigo?: StatusEmpresaCodigoV2 | null;
  status_empresa_codigo: StatusEmpresaCodigoV2;
  status_nome?: string | null;
  plano_id?: string | null;
  plano_codigo?: string | null;
  plano_nome?: string | null;
  ciclo?: CicloCobrancaV2 | null;
  valor_mensal?: number | null;
  valor_assinatura?: number | null;
  assinatura_id?: string | null;
  assinatura_status?: string | null;
  vencimento?: string | null;
  proximo_vencimento?: string | null;
  total_usuarios?: number | null;
  criado_em?: string | null;
  created_at?: string | null;
  [key: string]: any;
}

export interface FaturaAdminV2 {
  id: string;
  empresa_id?: string;
  empresa_nome?: string | null;
  valor: number;
  valor_centavos?: number | null;
  status?: StatusFaturaCodigoV2 | null;
  status_codigo?: StatusFaturaCodigoV2 | null;
  vencimento?: string | null;
  data_vencimento?: string | null;
  pago_em?: string | null;
  forma_pagamento?: string | null;
  descricao?: string | null;
  criado_em?: string | null;
  created_at?: string | null;
  [key: string]: any;
}

export interface FaturaDetalheAdminV2 extends FaturaAdminV2 {
  [key: string]: any;
}

export interface PagamentoAdminV2 {
  id: string;
  fatura_id?: string | null;
  empresa_id?: string | null;
  empresa_nome?: string | null;
  valor: number;
  metodo?: string | null;
  status?: string | null;
  pago_em?: string | null;
  criado_em?: string | null;
  [key: string]: any;
}

export interface AdminStatsV2 {
  totalEmpresas?: number;
  empresasAtivas?: number;
  empresasPendentes?: number;
  empresasBloqueadas?: number;
  empresasSuspensas?: number;
  mrr?: number;
  receitaMensal?: number;
  receitaTotal?: number;
  faturasAbertas?: number;
  faturasVencidas?: number;
  [key: string]: any;
}

export interface AdminConfiguracoesV2 {
  nomePlataforma?: string;
  emailSuporte?: string;
  diasBloqueio?: number;
  taxaAtraso?: number;
  jurosMensais?: number;
  descontoAntecipacao?: number;
  gateway?: string;
  asaasSandbox?: boolean;
  asaasConfigurado?: boolean;
  [key: string]: any;
}

export type SaveAdminConfiguracoesRequestV2 = Partial<AdminConfiguracoesV2> & Record<string, any>;

export type UpdateEmpresaRequestV2 = {
  nome?: string;
  nome_fantasia?: string;
  email?: string;
  telefone?: string;
  cnpj?: string;
  segmento_codigo?: SegmentoCodigoV2;
  status_codigo?: StatusEmpresaUpdatePermitidoV2;
  plano_id?: string;
  ciclo?: CicloCobrancaV2;
  [key: string]: any;
};

export interface PlanoAdminV2 {
  id: string;
  codigo: string;
  nome: string;
  descricao?: string | null;
  valor_mensal: number;
  valor_anual?: number | null;
  ativo: boolean;
  modulos?: any[];
  plano_modulos?: any[];
  plano_modulo?: Array<{ modulo_id?: string; modulo?: { id?: string; nome?: string; slug?: string } }>;
  limites?: Record<string, any>;
  recursos?: string | string[] | Record<string, any> | null;
  [key: string]: any;
}

export interface AdminConfigFinanceiroV2 {
  multaAtraso: string;
  jurosMora: string;
  avisarDepois: string;
  descontoAntecipacao: string;
  avisarAntes: string;
  reenvioCobranca: string;
  diasBloqueio: string;
  [key: string]: any;
}

export interface ModuloCatalogoV2 {
  id: string;
  codigo: string;
  nome: string;
  descricao?: string | null;
  segmento_codigo?: string | null;
  ativo?: boolean;
  [key: string]: any;
}

export interface AssinaturaAdminV2 {
  id: string;
  empresa_id?: string;
  plano_id?: string | null;
  plano_nome?: string | null;
  status?: string | null;
  ciclo?: string | null;
  valor?: number | null;
  modulos?: any[];
  [key: string]: any;
}

export interface AssinaturasEmpresaAdminResponseV2 {
  assinaturas?: AssinaturaAdminV2[];
  assinatura?: AssinaturaAdminV2 | null;
  [key: string]: any;
}

export interface EmpresaDetalheV2 extends VwEmpresaResumoV2 {
  [key: string]: any;
}

export interface FilaEmailV2 {
  id: string;
  destinatario: string;
  assunto?: string | null;
  tipo?: string | null;
  status: FilaEmailStatusV2;
  tentativas?: number;
  erro?: string | null;
  criado_em?: string | null;
  [key: string]: any;
}

export interface PedidoAdminV2 {
  id: string;
  session_id?: string;
  empresa_id?: string | null;
  empresa_nome?: string | null;
  status?: string | null;
  valor?: number | null;
  criado_em?: string | null;
  [key: string]: any;
}

export type RegularizacaoAdminAcaoV2 = 'ativar' | 'bloquear' | 'reenviar_acesso' | 'trocar_senha' | string;

export interface UsuarioEmpresaAdminV2 {
  id: string;
  nome: string;
  email: string;
  papel?: string | null;
  ativo?: boolean;
  primeiro_acesso?: boolean;
  [key: string]: any;
}

async function basesysReq<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${BASESYS_BACKEND_URL}/api/basesys-admin${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.erro || data?.message || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

async function nexaReq<T>(path: string, init: RequestInit = {}): Promise<T> {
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
  const clean = path.startsWith('/api/') ? path.slice(4) : path;
  const res = await fetch(`${BASESYS_BACKEND_URL}/api/basesys-admin/nexaerp${clean}`, {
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

function qs(params?: Record<string, any>) {
  if (!params) return '';
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

export const api = {
  admin: {
    stats: () => nexaReq<AdminStatsV2>('/admin/stats'),
    listarUsuariosEmpresa: (empresaId: string) =>
      nexaReq<any[]>(`/admin/empresas/${encodeURIComponent(empresaId)}/usuarios`),
    reenviarAcessoUsuario: (usuarioId: string) =>
      nexaReq<any>(`/admin/usuarios/${encodeURIComponent(usuarioId)}/reenviar-acesso`, { method: 'POST' }),
    reprocessarAtivacaoEmpresa: (empresaId: string) =>
      nexaReq<any>(`/admin/empresas/${encodeURIComponent(empresaId)}/reprocessar-ativacao`, { method: 'POST' }),
    executarRotinaFinanceira: () =>
      nexaReq<any>('/admin/financeiro/executar-rotina', { method: 'POST' }),
    getConfiguracoes: async (): Promise<AdminConfiguracoesV2> => {
      const [central, nexa] = await Promise.allSettled([
        basesysReq<{ configuracoes: Record<string, any> }>('/configuracoes'),
        nexaReq<AdminConfiguracoesV2>('/admin/configuracoes'),
      ]);
      const base = nexa.status === 'fulfilled' && nexa.value ? nexa.value : ({} as AdminConfiguracoesV2);
      const cfg = central.status === 'fulfilled' ? central.value?.configuracoes || {} : {};
      return {
        ...base,
        ...(cfg.geral ? { geral: cfg.geral } : {}),
        ...(cfg.financeiro ? { financeiro: cfg.financeiro } : {}),
        ...(cfg.integracoes ? { integracoes: cfg.integracoes } : {}),
      } as AdminConfiguracoesV2;
    },
    salvarConfiguracoes: async (body: SaveAdminConfiguracoesRequestV2) => {
      await basesysReq('/configuracoes', {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      return nexaReq<{ success: boolean; message: string }>('/admin/configuracoes', {
        method: 'PUT',
        body: JSON.stringify(body),
      }).catch(() => ({ success: true, message: 'Configurações salvas na BaseSys.' }));
    },
    testarGateway: (body: Record<string, any>) =>
      basesysApi.validarAsaasCredenciais({
        ...(body.api_key || body.chave1 ? { api_key: String(body.api_key || body.chave1) } : {}),
        ...(typeof body.sandbox === 'boolean' ? { sandbox: body.sandbox } : {}),
      }),
  },
  empresas: {
    list: (params?: Record<string, any>) => nexaReq<any>(`/empresas${qs(params)}`),
    get: (id: string) => nexaReq<any>(`/empresas/${encodeURIComponent(id)}`),
    update: (id: string, body: UpdateEmpresaRequestV2) =>
      nexaReq<any>(`/empresas/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (id: string) => nexaReq<any>(`/empresas/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
  faturas: {
    listarTodasAdmin: (params?: Record<string, any>) => nexaReq<any>(`/faturas${qs(params)}`),
    obter: (id: string) => nexaReq<FaturaDetalheAdminV2>(`/faturas/${encodeURIComponent(id)}`),
    emitir: async (body: Record<string, any>) => {
      const central = await basesysReq<{ fatura: any }>('/faturas', {
        method: 'POST',
        body: JSON.stringify({
          sistema: body.sistema || 'nexaerp',
          cliente_externo_id: body.empresaId || body.empresa_id || null,
          cliente_nome: body.empresaNome || body.cliente_nome || 'Cliente',
          valor: Number(body.valor || 0),
          vencimento: body.dataVencimento || body.vencimento || new Date().toISOString().slice(0, 10),
          descricao: body.descricao || body.observacao || null,
        }),
      });
      if (body.empresaId || body.empresa_id) {
        await nexaReq<any>('/faturas', { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
      }
      return central.fatura;
    },
    cancelar: async (id: string, body?: string | Record<string, any>) => {
      await basesysReq(`/faturas/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelada' }),
      }).catch(() => null);
      return nexaReq<any>(`/faturas/${encodeURIComponent(id)}/cancelar`, {
        method: 'PATCH',
        body: body ? JSON.stringify(typeof body === 'string' ? { motivo: body } : body) : undefined,
      }).catch(() => ({ ok: true }));
    },
  },
  pagamentos: {
    list: (params?: Record<string, any>) => nexaReq<any>(`/pagamentos${qs(params)}`),
    reconciliar: (id?: string, body?: Record<string, any>) =>
      nexaReq<any>(id ? `/pagamentos/${encodeURIComponent(id)}/reconciliar` : '/pagamentos/reconciliar', {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      }),
    estornar: (id: string, body?: string | Record<string, any>) =>
      nexaReq<any>(`/pagamentos/${encodeURIComponent(id)}/estornar`, {
        method: 'POST',
        body: body ? JSON.stringify(typeof body === 'string' ? { motivo: body } : body) : undefined,
      }),
  },
  assinaturas: {
    listarPorEmpresaAdmin: (empresaId: string) =>
      nexaReq<any>(`/assinaturas/admin/empresa/${encodeURIComponent(empresaId)}`),
    adicionarModuloAdmin: (assinaturaId: string, body: Record<string, any>) =>
      nexaReq<any>(`/assinaturas/${encodeURIComponent(assinaturaId)}/modulos`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    cancelarAdmin: (assinaturaId: string, body?: string | Record<string, any>) =>
      nexaReq<any>(`/assinaturas/${encodeURIComponent(assinaturaId)}/cancelar`, {
        method: 'POST',
        body: body ? JSON.stringify(typeof body === 'string' ? { motivo: body } : body) : undefined,
      }),
  },
  planos: {
    listAdmin: () => nexaReq<PlanoAdminV2[]>('/planos/admin/todos'),
    create: async (body: Record<string, any>) => {
      await basesysReq('/planos', {
        method: 'POST',
        body: JSON.stringify({
          sistema: body.sistema || 'nexaerp',
          codigo: body.codigo,
          nome: body.nome,
          descricao: body.descricao || null,
          valor_mensal: Number(body.precoMensal ?? body.valor_mensal ?? 0),
          valor_anual: body.precoAnual != null ? Number(body.precoAnual) : null,
          destaque: Boolean(body.destaque),
          ativo: body.ativo !== false,
        }),
      });
      return nexaReq<PlanoAdminV2>('/planos', { method: 'POST', body: JSON.stringify(body) });
    },
    update: async (id: string, body: Record<string, any>) => {
      await basesysReq(`/planos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }).catch(() => null);
      return nexaReq<PlanoAdminV2>(`/planos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    delete: async (id: string) => {
      await basesysReq(`/planos/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
      return nexaReq<any>(`/planos/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    atualizarModulos: (id: string, body: Record<string, any>) =>
      nexaReq<any>(`/planos/${encodeURIComponent(id)}/modulos`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
  },
  modelos: {
    listarCatalogo: () => nexaReq<any[]>('/modelos/catalogo'),
  },
  mail: {
    listarFila: (params?: Record<string, any>) => nexaReq<any>(`/mail/queue${qs(params)}`),
    processarFila: () => nexaReq<any>('/mail/queue/process', { method: 'POST' }),
    reenviarJob: (jobId: string) =>
      nexaReq<any>(`/mail/queue/retry/${encodeURIComponent(jobId)}`, { method: 'POST' }),
    enviarCobranca: (empresaId: string) =>
      nexaReq<any>(`/mail/enviar-cobranca/${encodeURIComponent(empresaId)}`, { method: 'POST' }),
  },
  pedidos: {
    listarAdmin: (params?: Record<string, any>) => nexaReq<any>(`/pedidos/admin${qs(params)}`),
    listarTodosAdmin: (params?: Record<string, any>) => nexaReq<any>(`/pedidos/admin${qs(params)}`),
    cancelarAdmin: (sessionId: string) =>
      nexaReq<any>(`/pedidos/session/${encodeURIComponent(sessionId)}/cancelar`, { method: 'PATCH' }),
  },
  auth: {
    me: async (): Promise<PlatformAdminUser> => {
      const res = await basesysApi.me();
      return {
        id: res.admin.id,
        nome: res.admin.nome,
        email: res.admin.email,
        actorTipo: 'admin_plataforma',
        nivel: (res.admin.nivel ?? null) as AdminPlataformaNivel | null,
        ativo: res.admin.ativo ?? true,
        empresa_id: null,
      };
    },
    register: (body: Record<string, any>) =>
      nexaReq<any>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
    regularizarAcessoAdmin: (usuarioId: string, body: Record<string, any>) =>
      nexaReq<any>(`/auth/admin/usuarios/${encodeURIComponent(usuarioId)}/regularizar-acesso`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  },
};
