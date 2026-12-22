import { BASESYS_BACKEND_URL, basesysApi, getAdminToken } from '../services/basesysApi';
import { notificarCatalogoPlanosAtualizado } from './planosSync';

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
  sistema?: 'nexaerp' | 'tramite' | string;
  codigo: string;
  nome: string;
  descricao?: string | null;
  valor_mensal: number;
  valor_anual?: number | null;
  ordem?: number;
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
  const res = await fetch(`${BASESYS_BACKEND_URL}/api/basesys-admin${path}`, {
    ...init,
    cache: 'no-store',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.erro || data?.message || `Erro HTTP ${res.status}`);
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

async function nexaV2Req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const clean = path.startsWith('/api/') ? path.slice(4) : path;
  const res = await fetch(`${BASESYS_BACKEND_URL}/api/basesys-admin/nexaerp-v2${clean}`, {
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

function mapPlanoCentralToV2(p: any): PlanoAdminV2 {
  const slugs: string[] = Array.isArray(p?.modulos_slugs) ? p.modulos_slugs : [];
  return {
    id: p.id,
    sistema: p.sistema || 'nexaerp',
    codigo: p.codigo,
    nome: p.nome,
    descricao: p.descricao ?? null,
    valor_mensal: Number(p.valor_mensal ?? 0),
    preco_mensal: Number(p.valor_mensal ?? 0),
    valor_anual: p.valor_anual !== null && p.valor_anual !== undefined ? Number(p.valor_anual) : null,
    preco_anual: p.valor_anual !== null && p.valor_anual !== undefined ? Number(p.valor_anual) : null,
    max_usuarios: p.max_usuarios ?? null,
    destaque: Boolean(p.destaque),
    ativo: p.ativo !== false,
    ordem: p.ordem ?? 0,
    recursos: p.recursos ?? null,
    limites: p.limites && typeof p.limites === 'object' && !Array.isArray(p.limites) ? p.limites : {},
    modulos: slugs,
    plano_modulo: slugs.map((slug) => ({ modulo_id: slug, modulo: { id: slug, nome: slug, slug } })),
  };
}

function mapFaturaStatusCentralToV2(statusRaw?: string | null): { id: number; codigo: StatusFaturaCodigoV2; nome: string } {
  const s = String(statusRaw || '').trim().toLowerCase();
  if (s === 'pago' || s === 'paga') return { id: 2, codigo: 'paga', nome: 'Paga' };
  if (s === 'vencida' || s === 'vencido') return { id: 3, codigo: 'vencida', nome: 'Vencida' };
  if (s === 'cancelada' || s === 'cancelado') return { id: 4, codigo: 'cancelada', nome: 'Cancelada' };
  if (s === 'estornada' || s === 'estornado') return { id: 5, codigo: 'estornada', nome: 'Estornada' };
  return { id: 1, codigo: 'aberta', nome: 'Em Aberto' };
}

function mapMetodoCentralToV2(metodoRaw?: string | null): { id: number; nome: string } {
  const m = String(metodoRaw || '').trim().toLowerCase();
  if (m === 'cartao' || m === 'credit_card') return { id: 2, nome: 'Cartão de Crédito' };
  if (m === 'boleto') return { id: 4, nome: 'Boleto' };
  return { id: 1, nome: 'PIX' };
}

export function mapFaturaCentralToV2(f: any): FaturaAdminV2 {
  const st = mapFaturaStatusCentralToV2(f?.status);
  const nomeEmpresa = String(f?.cliente_nome || f?.empresa_nome || f?.cliente_externo_id || 'Cliente BaseSys');
  const valorNum = Number(f?.valor ?? f?.valor_total ?? 0);
  const vencIso = f?.vencimento ? String(f.vencimento).slice(0, 10) : (f?.data_vencimento ? String(f.data_vencimento).slice(0, 10) : null);
  const numero = f?.numero_fatura || `BS-${String(f?.id || '').slice(0, 8).toUpperCase()}`;
  const planoNome = f?.plano_nome || f?.descricao || 'Assinatura';
  return {
    ...f,
    id: String(f?.id || ''),
    empresa_id: String(f?.cliente_externo_id || f?.empresa_id || f?.id || ''),
    empresa_nome: nomeEmpresa,
    empresa: {
      id: String(f?.cliente_externo_id || f?.empresa_id || ''),
      razao_social: nomeEmpresa,
      cnpj: f?.cliente_documento || '—',
      email: f?.cliente_email || '',
    },
    numero_fatura: numero,
    assinatura: {
      id: f?.assinatura_id || null,
      ciclo_cobranca: f?.ciclo_cobranca || null,
      plano: { nome: planoNome },
    },
    valor: valorNum,
    valor_total: valorNum,
    status: st.codigo,
    status_codigo: st.codigo,
    status_fatura_id: st.id,
    status_fatura: st,
    vencimento: vencIso,
    data_vencimento: vencIso,
    pago_em: f?.pago_em || null,
    forma_pagamento: mapMetodoCentralToV2(f?.metodo).nome,
    criado_em: f?.criado_em || null,
    created_at: f?.criado_em || null,
  };
}

export function mapPagamentoCentralToV2(f: any): PagamentoAdminV2 {
  const stRaw = String(f?.status || '').trim().toLowerCase();
  const isRefund = stRaw === 'cancelada' || stRaw === 'estornada';
  const pgStatus = isRefund
    ? { id: 7, codigo: 'estornado', nome: 'Estornado' }
    : { id: 3, codigo: 'aprovado', nome: 'Aprovado' };
  const forma = mapMetodoCentralToV2(f?.metodo);
  const nomeEmpresa = String(f?.cliente_nome || f?.empresa_nome || f?.cliente_externo_id || 'Cliente BaseSys');
  const valorNum = Number(f?.valor ?? f?.valor_pago ?? 0);
  const numero = f?.numero_fatura || `BS-${String(f?.id || '').slice(0, 8).toUpperCase()}`;
  return {
    ...f,
    id: String(f?.id || ''),
    fatura_id: String(f?.id || ''),
    empresa_id: String(f?.cliente_externo_id || f?.empresa_id || ''),
    empresa_nome: nomeEmpresa,
    empresa: {
      id: String(f?.cliente_externo_id || f?.empresa_id || ''),
      razao_social: nomeEmpresa,
      cnpj: f?.cliente_documento || '—',
    },
    fatura: {
      id: String(f?.id || ''),
      numero_fatura: numero,
    },
    forma_pagamento_id: forma.id,
    forma_pagamento: forma,
    payment_id: f?.asaas_payment_id || numero,
    valor: valorNum,
    valor_pago: valorNum,
    metodo: forma.nome,
    status: pgStatus.codigo,
    status_pagamento_id: pgStatus.id,
    status_pagamento: pgStatus,
    pago_em: f?.pago_em || null,
    criado_em: f?.pago_em || f?.criado_em || null,
  };
}

function makeIdemKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const api = {
  admin: {
    stats: () => basesysApi.getStatsCentral() as Promise<AdminStatsV2>,
    listarUsuariosEmpresa: async (empresaId: string) => {
      const res = await nexaV2Req<{ empresa_id?: string; usuarios?: any[] } | any[]>(
        `/empresas/${encodeURIComponent(empresaId)}/usuarios`,
      );
      if (Array.isArray(res)) return res;
      return Array.isArray(res?.usuarios) ? res.usuarios : [];
    },
    reenviarAcessoUsuario: (usuarioId: string, empresaId?: string) =>
      nexaV2Req<any>(`/usuarios/${encodeURIComponent(usuarioId)}/reenviar-acesso`, {
        method: 'POST',
        body: JSON.stringify(empresaId ? { empresaId } : {}),
        headers: { 'x-idempotency-key': makeIdemKey('bs-reenv') },
      }),
    reprocessarAtivacaoEmpresa: (empresaId: string) =>
      basesysApi.aplicarStatusEmpresaNexa(
        empresaId,
        { status: 'ativa', motivo: 'Reprocessamento de ativação pelo painel BaseSys', origemDecisao: 'basesys_admin' },
        makeIdemKey('bs-reat'),
      ),
    executarRotinaFinanceira: () =>
      basesysReq<any>('/financeiro/executar-rotina', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    getConfiguracoes: async (): Promise<AdminConfiguracoesV2> => {
      const central = await basesysReq<{ configuracoes: Record<string, any> }>('/configuracoes');
      const cfg = central?.configuracoes || {};
      return {
        ...(cfg.geral ? { geral: cfg.geral } : {}),
        ...(cfg.financeiro ? { financeiro: cfg.financeiro } : {}),
        ...(typeof cfg.ativarLembretes === 'boolean' ? { ativarLembretes: cfg.ativarLembretes } : {}),
        ...(cfg.integracoes ? { integracoes: cfg.integracoes } : {}),
        ...(cfg.segmentos ? { segmentos: cfg.segmentos } : {}),
        ...(cfg.gateway_pagamento ? { gateway_pagamento: cfg.gateway_pagamento } : {}),
      } as AdminConfiguracoesV2;
    },
    salvarConfiguracoes: async (body: SaveAdminConfiguracoesRequestV2) => {
      await basesysReq('/configuracoes', {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      return { success: true, message: 'Configurações salvas na BaseSys.' };
    },
    testarGateway: (body: Record<string, any>) =>
      basesysApi.validarAsaasCredenciais({
        ...(body.api_key || body.chave1 ? { api_key: String(body.api_key || body.chave1) } : {}),
        ...(typeof body.sandbox === 'boolean' ? { sandbox: body.sandbox } : {}),
      }),
  },
  empresas: {
    list: (params?: Record<string, any>) => nexaV2Req<any>(`/empresas${qs(params)}`),
    get: (id: string) => nexaV2Req<any>(`/empresas/${encodeURIComponent(id)}`),
    update: async (id: string, body: UpdateEmpresaRequestV2) => {
      const { status, status_codigo, statusDetalhado, motivo, ...cadastro } = body || {};
      const statusNovo = status ?? status_codigo;
      let lastRes: any = null;
      if (Object.keys(cadastro).length > 0) {
        lastRes = await nexaV2Req<any>(`/empresas/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(cadastro),
          headers: { 'x-idempotency-key': makeIdemKey('bs-cad') },
        });
      }
      if (statusNovo) {
        lastRes = await basesysApi.aplicarStatusEmpresaNexa(
          id,
          {
            status: String(statusNovo),
            motivo: String(motivo || statusDetalhado || `Alteração para ${statusNovo} via BaseSys`),
            origemDecisao: 'basesys_admin',
          },
          makeIdemKey('bs-st'),
        );
      }
      return lastRes;
    },
    delete: (id: string) =>
      basesysApi.aplicarStatusEmpresaNexa(
        id,
        { status: 'cancelada', motivo: 'Desativação administrativa via BaseSys Central', origemDecisao: 'basesys_admin' },
        makeIdemKey('bs-canc'),
      ),
  },
  faturas: {
    listarTodasAdmin: async (params?: Record<string, any>) => {
      const res = await basesysReq<{ faturas: any[] }>('/faturas');
      let rows = (Array.isArray(res?.faturas) ? res.faturas : []).map(mapFaturaCentralToV2);
      if (params?.statusFaturaId !== undefined && params?.statusFaturaId !== '') {
        const targetId = Number(params.statusFaturaId);
        if (Number.isFinite(targetId) && targetId > 0) {
          rows = rows.filter((f) => Number(f.status_fatura_id) === targetId);
        }
      }
      if (params?.status) {
        const s = String(params.status).trim().toLowerCase();
        rows = rows.filter((f) => {
          const c = String(f.status_fatura?.codigo || f.status || '').toLowerCase();
          return c === s || (s === 'pago' && c === 'paga') || (s === 'pendente' && c === 'aberta');
        });
      }
      const total = rows.length;
      const limit = Math.max(1, Number(params?.limit || total || 20));
      const page = Math.max(1, Number(params?.page || 1));
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * limit;
      const paged = rows.slice(offset, offset + limit);
      return { data: paged, faturas: paged, total, page: safePage, totalPages };
    },
    obter: async (id: string) => {
      const res = await basesysReq<{ faturas: any[] }>('/faturas');
      const found = (res?.faturas || []).find((f) => String(f.id) === String(id));
      if (!found) throw new Error('Fatura não encontrada na BaseSys.');
      return mapFaturaCentralToV2(found) as FaturaDetalheAdminV2;
    },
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
      return mapFaturaCentralToV2(central.fatura);
    },
    cancelar: async (id: string, _body?: string | Record<string, any>) =>
      basesysReq<any>(`/faturas/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelada' }),
      }),
  },
  pagamentos: {
    list: async (params?: Record<string, any>) => {
      const res = await basesysReq<{ faturas: any[] }>('/faturas');
      let rows = (Array.isArray(res?.faturas) ? res.faturas : [])
        .filter((f) => {
          const st = String(f.status || '').toLowerCase();
          return st === 'pago' || st === 'paga' || Boolean(f.pago_em);
        })
        .map(mapPagamentoCentralToV2);
      if (params?.status && String(params.status).toLowerCase() !== 'todos') {
        const s = String(params.status).toLowerCase();
        rows = rows.filter((p) => String(p.status_pagamento?.codigo || p.status || '').toLowerCase() === s);
      }
      const total = rows.length;
      const limit = Math.max(1, Number(params?.limit || total || 20));
      const page = Math.max(1, Number(params?.page || 1));
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * limit;
      return { data: rows.slice(offset, offset + limit), total, page: safePage, totalPages };
    },
    reconciliar: (id?: string, body?: Record<string, any>) =>
      id
        ? basesysReq<any>(`/faturas/${encodeURIComponent(id)}/conciliar`, {
            method: 'POST',
            body: JSON.stringify(body || {}),
          })
        : Promise.resolve({ ok: true, message: 'Selecione uma fatura para conciliação autenticada na BaseSys.' }),
    estornar: (id: string, body?: string | Record<string, any>) =>
      basesysReq<any>(`/faturas/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cancelada',
          ...(body ? { motivo: typeof body === 'string' ? body : body.motivo } : {}),
        }),
      }),
  },
  assinaturas: {
    listarPorEmpresaAdmin: async (empresaId: string) => {
      const res = await basesysReq<{ assinaturas: any[] }>(
        `/assinaturas?sistema=nexaerp&cliente_externo_id=${encodeURIComponent(empresaId)}`,
      );
      return { assinaturas: res?.assinaturas || [] };
    },
    adicionarModuloAdmin: async (assinaturaId: string, body: Record<string, any>) => {
      const slug = String(body.moduloSlug || body.slug || body.moduloId || '').trim().toLowerCase();
      if (!slug) throw new Error('Informe o slug do módulo para projetar na assinatura.');
      if (body.empresaId) {
        const res = await basesysApi.aplicarEntitlementsEmpresaNexa(
          String(body.empresaId),
          { modulosSlugs: [slug] },
          makeIdemKey('bs-mod'),
        );
        return { ...res, modulo: { nome: slug, slug } };
      }
      const res = await basesysApi.updateAssinatura(
        assinaturaId,
        { modulos_slugs: [slug] },
        makeIdemKey('bs-mod'),
      );
      return { ...res, modulo: { nome: slug, slug } };
    },
    cancelarAdmin: async (assinaturaId: string, body?: string | Record<string, any>) => {
      const motivo =
        typeof body === 'string' ? body : body?.motivo || 'Cancelamento administrativo pelo painel BaseSys';
      return basesysApi.updateAssinatura(
        assinaturaId,
        { status: 'cancelada', motivo },
        makeIdemKey('bs-ass-canc'),
      );
    },
  },
  planos: {
    listAdmin: async (sistema: 'nexaerp' | 'tramite' = 'nexaerp'): Promise<PlanoAdminV2[]> => {
      const res = await basesysReq<{ planos: any[] }>(`/planos?sistema=${encodeURIComponent(sistema)}`);
      return (res?.planos || []).map(mapPlanoCentralToV2);
    },
    create: async (body: Record<string, any>) => {
      const sistema = String(body.sistema || 'nexaerp').trim().toLowerCase();
      const rawNameSlug = String(body.nome || 'plano')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const slugCode = body.codigo || `${sistema}_${rawNameSlug || 'plano'}`;
      const valorAnual =
        body.precoAnual !== undefined
          ? body.precoAnual !== null && body.precoAnual !== ''
            ? Number(body.precoAnual)
            : null
          : body.valor_anual !== undefined && body.valor_anual !== null && body.valor_anual !== ''
            ? Number(body.valor_anual)
            : null;
      const res = await basesysReq<{ plano: any; catalogo_versao?: number }>('/planos', {
        method: 'POST',
        body: JSON.stringify({
          sistema,
          codigo: slugCode,
          nome: body.nome,
          descricao: body.descricao || null,
          valor_mensal: Number(body.precoMensal ?? body.valor_mensal ?? 0),
          valor_anual: valorAnual,
          ...(body.recalcular_anual !== undefined ? { recalcular_anual: Boolean(body.recalcular_anual) } : {}),
          destaque: Boolean(body.destaque),
          ativo: body.ativo !== false,
          ordem: body.ordem !== undefined && body.ordem !== null && body.ordem !== '' ? Number(body.ordem) : 0,
          max_usuarios: body.maxUsuarios ?? body.max_usuarios ?? null,
          limites: body.limites && typeof body.limites === 'object' ? body.limites : {},
          recursos: body.recursos ?? null,
          modulos_slugs: Array.isArray(body.moduloIds)
            ? body.moduloIds
            : Array.isArray(body.modulos_slugs)
              ? body.modulos_slugs
              : [],
        }),
      });
      notificarCatalogoPlanosAtualizado(res.plano?.sistema || sistema, res.catalogo_versao);
      return mapPlanoCentralToV2(res.plano);
    },
    update: async (id: string, body: Record<string, any>) => {
      const payload: Record<string, any> = {};
      if (body.nome !== undefined) payload.nome = body.nome;
      if (body.descricao !== undefined) payload.descricao = body.descricao;
      if (body.precoMensal !== undefined || body.valor_mensal !== undefined) {
        payload.valor_mensal = Number(body.precoMensal ?? body.valor_mensal);
      }
      if (body.precoAnual !== undefined || body.valor_anual !== undefined) {
        const rawAnual = body.precoAnual !== undefined ? body.precoAnual : body.valor_anual;
        payload.valor_anual = rawAnual !== null && rawAnual !== '' ? Number(rawAnual) : null;
      }
      if (body.recalcular_anual !== undefined) {
        payload.recalcular_anual = Boolean(body.recalcular_anual);
      }
      if (body.ordem !== undefined) {
        payload.ordem = body.ordem !== null && body.ordem !== '' ? Number(body.ordem) : 0;
      }
      if (body.destaque !== undefined) payload.destaque = Boolean(body.destaque);
      if (body.ativo !== undefined) payload.ativo = Boolean(body.ativo);
      if (body.maxUsuarios !== undefined) payload.max_usuarios = body.maxUsuarios;
      if (body.limites !== undefined) payload.limites = body.limites;
      if (body.recursos !== undefined) payload.recursos = body.recursos;
      if (body.modulos_slugs !== undefined || body.moduloIds !== undefined) {
        payload.modulos_slugs = Array.isArray(body.modulos_slugs)
          ? body.modulos_slugs
          : Array.isArray(body.moduloIds)
            ? body.moduloIds
            : [];
      }
      const res = await basesysReq<{ plano: any; catalogo_versao?: number }>(`/planos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      notificarCatalogoPlanosAtualizado(res.plano?.sistema, res.catalogo_versao);
      return mapPlanoCentralToV2(res.plano);
    },
    delete: async (id: string) => {
      const res = await basesysReq<any>(`/planos/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notificarCatalogoPlanosAtualizado(res?.plano?.sistema, res?.catalogo_versao);
      return res;
    },
    atualizarModulos: async (id: string, body: Record<string, any>) => {
      const res = await basesysReq<any>(`/planos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          modulos_slugs: Array.isArray(body.moduloIds) ? body.moduloIds : Array.isArray(body.modulos_slugs) ? body.modulos_slugs : [],
        }),
      });
      notificarCatalogoPlanosAtualizado(res?.plano?.sistema, res?.catalogo_versao);
      return res;
    },
  },
  modelos: {
    listarCatalogo: async (sistema: 'nexaerp' | 'tramite' = 'nexaerp') => {
      if (sistema === 'tramite') {
        const res = await basesysReq<{ modulos: any[] }>('/tramite-v2/modulos');
        return res?.modulos || [];
      }
      const res = await basesysApi.getModulosCatalogo();
      return res?.modulos || [];
    },
  },
  mail: {
    listarFila: (params?: Record<string, any>) => nexaV2Req<any>(`/mail/queue${qs(params)}`),
    processarFila: () =>
      nexaV2Req<any>('/mail/queue/process', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'x-idempotency-key': makeIdemKey('bs-mail-p') },
      }),
    reenviarJob: (jobId: string, empresaId?: string) =>
      nexaV2Req<any>(`/mail/queue/retry/${encodeURIComponent(jobId)}`, {
        method: 'POST',
        body: JSON.stringify(empresaId ? { empresaId } : {}),
        headers: { 'x-idempotency-key': makeIdemKey('bs-mail-r') },
      }),
    enviarCobranca: (empresaId: string) =>
      nexaV2Req<any>(`/empresas/${encodeURIComponent(empresaId)}/notificar-cobranca`, {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'x-idempotency-key': makeIdemKey('bs-cob') },
      }),
  },
  pedidos: {
    listarAdmin: (params?: Record<string, any>) => nexaV2Req<any>(`/pedidos${qs(params)}`),
    listarTodosAdmin: (params?: Record<string, any>) => nexaV2Req<any>(`/pedidos${qs(params)}`),
    cancelarAdmin: (sessionId: string) =>
      nexaV2Req<any>(`/pedidos/${encodeURIComponent(sessionId)}/cancelar`, {
        method: 'PATCH',
        body: JSON.stringify({}),
        headers: { 'x-idempotency-key': makeIdemKey('bs-ped-canc') },
      }),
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
      basesysApi.provisionarEmpresaNexa(body, makeIdemKey('bs-prov')),
    regularizarAcessoAdmin: (usuarioId: string, body: Record<string, any>, empresaId?: string) =>
      nexaV2Req<any>(`/usuarios/${encodeURIComponent(usuarioId)}/regularizar-acesso`, {
        method: 'POST',
        body: JSON.stringify({ ...body, ...(empresaId ? { empresaId } : {}) }),
        headers: { 'x-idempotency-key': makeIdemKey('bs-regul') },
      }),
  },
};
