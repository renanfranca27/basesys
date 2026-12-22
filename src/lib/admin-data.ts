import type {
  AdminPlataformaNivel,
  AdminConfiguracoesV2,
  CicloCobrancaV2,
  FaturaAdminV2,
  FaturaDetalheAdminV2,
  FilaEmailStatusV2,
  SaveAdminConfiguracoesRequestV2,
  SegmentoCodigoV2,
  StatusEmpresaCodigoV2,
  StatusEmpresaUpdatePermitidoV2,
  StatusFaturaCodigoV2,
  UpdateEmpresaRequestV2,
  VwEmpresaResumoV2,
} from './nexaerpAdminAdapter';

export interface AdminCapabilities {
  canCreateEmpresa: boolean;
  canManageEmpresas: boolean;
  canManagePlanos: boolean;
  canManageConfiguracoes: boolean;
  canManageAssinaturas: boolean;
  canReenviarAcesso: boolean;
  canRegularizarAcessoEmergencial: boolean;
  canOperateFinanceiro: boolean;
  canOperateFilaEmail: boolean;
}

/**
 * Espelha exatamente os @PlatformAdminOnly(...) dos controllers do Backend V2.
 */
export const getAdminCapabilities = (
  nivel?: AdminPlataformaNivel | null,
): AdminCapabilities => {
  const isSuper = nivel === 'superadmin';
  const isCoreAdmin = nivel === 'superadmin' || nivel === 'admin';
  const isSuporte = nivel === 'suporte';
  const isFinanceiro = nivel === 'financeiro';

  return {
    canCreateEmpresa: isSuper,
    canManageEmpresas: isCoreAdmin,
    canManagePlanos: isSuper,
    canManageConfiguracoes: isCoreAdmin,
    canManageAssinaturas: isSuper,
    canReenviarAcesso: isCoreAdmin || isSuporte,
    canRegularizarAcessoEmergencial: isSuper,
    canOperateFinanceiro: isCoreAdmin || isFinanceiro,
    canOperateFilaEmail: isCoreAdmin || isSuporte,
  };
};

export const mapAdminNivelLabel = (
  nivel?: AdminPlataformaNivel | null,
): string => {
  switch (nivel) {
    case 'superadmin':
      return 'Superadmin';
    case 'admin':
      return 'Admin';
    case 'suporte':
      return 'Suporte';
    case 'financeiro':
      return 'Financeiro';
    default:
      return 'Administrador';
  }
};

export const getInitialsFromName = (nome?: string | null): string => {
  const parts = String(nome || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const mapFilaEmailStatusLabel = (
  status?: FilaEmailStatusV2 | string | null,
): string => {
  switch ((status || '').toUpperCase()) {
    case 'PENDING':
      return 'Pendente';
    case 'PROCESSING':
      return 'Processando';
    case 'SENT':
      return 'Enviado';
    case 'FAILED':
      return 'Falhou';
    case 'DEAD_LETTER':
      return 'Dead Letter';
    default:
      return status || '—';
  }
};

export const mapPedidoStatusLabel = (status?: string | null): string => {
  switch ((status || '').toLowerCase()) {
    case 'pendente':
      return 'Pendente';
    case 'pago':
      return 'Pago';
    case 'cancelado':
      return 'Cancelado';
    case 'expirado':
      return 'Expirado';
    default:
      return status ? status.charAt(0).toUpperCase() + status.slice(1) : '—';
  }
};

export const mapStatusPagamentoById = (id?: number | null): string => {
  switch (id) {
    case 1:
      return 'Pendente';
    case 2:
      return 'Processando';
    case 3:
      return 'Aprovado';
    case 4:
      return 'Recusado';
    case 5:
      return 'Cancelado';
    case 6:
      return 'Expirado';
    case 7:
      return 'Estornado';
    default:
      return '—';
  }
};

export const mapFormaPagamentoById = (id?: number | null): string => {
  switch (id) {
    case 1:
      return 'PIX';
    case 2:
      return 'Cartão de Crédito';
    case 3:
      return 'Cartão de Débito';
    case 4:
      return 'Boleto';
    default:
      return '—';
  }
};

export const STATUS_FATURA_OPTIONS: Array<{ id: string; label: string }> = [
  { id: '', label: 'Status: Todos' },
  { id: '1', label: 'Aberta' },
  { id: '2', label: 'Paga' },
  { id: '3', label: 'Vencida' },
  { id: '4', label: 'Cancelada' },
  { id: '5', label: 'Estornada' },
];

export const ADMIN_DATA_UPDATED_EVENT = 'nexaerp-admin-data-updated';

const COMPANY_AVATAR_COLORS = [
  'bg-black',
  'bg-red-700',
  'bg-blue-600',
  'bg-purple-600',
  'bg-green-600',
  'bg-indigo-600',
] as const;

export type EmpresaAdmin = {
  id: string;
  nome: string;
  nomeFantasia?: string | null;
  cnpj: string;
  plano: string;
  planoId: string | null;
  planoCodigo: string | null;
  cicloCobranca: CicloCobrancaV2 | null;
  segmentoCodigo: SegmentoCodigoV2;
  segmentoNome: string;
  responsavel: string;
  responsavelCpf: string;
  responsavelEmail: string;
  email: string;
  status: StatusEmpresaCodigoV2;
  statusNome: string;
  statusDetalhado?: string | null;
  dataCobranca: string;
  proximaCobrancaIso: string | null;
  valor: string;
  valorMensalNum: number;
  valorContratadoNum: number;
  assinaturaAtualId: string | null;
  assinaturaVigente: boolean;
  assinaturaStatus: string | null;
  licencaCodigo: string | null;
  licencaExpiraEm: string | null;
  createdAt: string;
  cor: string;
  cep?: string;
  rua?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  telefone?: string;
};

export const parseCurrency = (value: string | undefined): number => {
  if (!value) return 0;
  const normalized = value
    .replace(/R\$\s*/i, '')
    .replace(/\./g, '')
    .replace(',', '.')
    .trim();
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const formatCurrency = (value: number): string =>
  (Number.isFinite(value) ? value : 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  });

export const FORTALEZA_TZ = 'America/Fortaleza';

export const formatDateFortaleza = (iso?: string | null): string => {
  if (!iso) return '—';
  const trimmed = String(iso).trim();
  if (!trimmed) return '—';
  const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/);
  const dt = dateOnlyMatch
    ? new Date(`${dateOnlyMatch[1]}T12:00:00-03:00`)
    : new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('pt-BR', { timeZone: FORTALEZA_TZ });
};

export const formatDateTimeFortaleza = (iso?: string | null): string => {
  if (!iso) return '—';
  const trimmed = String(iso).trim();
  if (!trimmed) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatDateFortaleza(trimmed);
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return '—';
  const data = dt.toLocaleDateString('pt-BR', { timeZone: FORTALEZA_TZ });
  const hora = dt.toLocaleTimeString('pt-BR', {
    timeZone: FORTALEZA_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${data} ${hora}`;
};

export const isHomologacaoRegistro = (item?: Record<string, any> | null): boolean => {
  if (!item) return false;
  if (item.homologacao === true) return true;
  if (String(item.ambiente || item.assinatura_ambiente || '').toLowerCase() === 'sandbox') return true;
  const texto = [
    item.nome,
    item.cliente_nome,
    item.empresaNome,
    item.descricao,
    item.razao_social,
    item.email,
  ]
    .filter(Boolean)
    .join(' ');
  return /homolog|\[homologa|sandbox/i.test(texto);
};

export type AnalyticsPeriodo = 'mes_atual' | '30d' | '6m' | '12m' | 'todos';
export type AnalyticsSistema = 'todos' | 'nexaerp' | 'tramite';

export interface AnalyticsDashboardData {
  periodo: AnalyticsPeriodo;
  sistema: AnalyticsSistema;
  fusoHorario: string;
  homologacaoAtiva: boolean;
  licencas: {
    totalEmpresas: number;
    licencasAtivas: number;
    licencasVigentes?: number;
    assinantesAtivos?: number;
    cancelamentoAgendado?: number;
    provisionamentoPendente?: number;
    solicitacoesPendentes: number;
    mrrEstimado: number;
    inadimplencia: number;
  };
  estatisticas: {
    mrr: number;
    assinantesAtivos: number;
    licencasVigentes?: number;
    cancelamentoAgendado?: number;
    provisionamentoPendente?: number;
    ticketMedio: number;
    solicitacoesPendentes: number;
    totalCadastrados: number;
    novasNoPeriodo: number;
    cancelamentosNoPeriodo: number;
    crescimentoAssinantes: Array<{
      mes: string;
      label: string;
      novos: number;
      acumulados: number;
      ativos: number;
    }>;
    clientesPorPlano: Array<{
      sistema: string;
      nome: string;
      label: string;
      quantidade: number;
      percentual: number;
    }>;
    movimentacaoMrr: Array<{
      mes: string;
      label: string;
      novasAssinaturas: number;
      cancelamentos: number;
      mrrNovo: number;
      mrrCancelado: number;
    }>;
  };
  receita: {
    receitaConfirmada: number;
    receitaConfirmadaCount: number;
    receitaDisponivel?: number;
    receitaDisponivelCount?: number;
    aguardandoLiquidacao?: number;
    aReceber: number;
    aReceberCount: number;
    inadimplenciaValor: number;
    inadimplenciaCount: number;
    estornadoValor: number;
    estornadoCount: number;
    chargebackValor?: number;
    chargebackCount?: number;
    canceladoValor: number;
    canceladoCount: number;
    projecaoTotal: number;
    custosRegistrados: number;
    lucroLiquido: number;
    margemLiquidaPct: number;
    taxaRecebimentoPct: number;
    evolucaoReceitaCustos: Array<{
      mes: string;
      label: string;
      receita: number;
      custos: number;
      estornos: number;
      aReceber: number;
      vencido: number;
    }>;
    ultimasMensalidades: Array<{
      id: string;
      empresaNome: string;
      sistema: string;
      planoNome: string;
      cicloCobranca: string | null;
      vencimento: string | null;
      pagoEm: string | null;
      confirmadoEm?: string | null;
      recebidoEm?: string | null;
      estornadoEm: string | null;
      valor: number;
      valorEstornado?: number;
      status: string;
      statusFinanceiro?: string;
      metodo: string | null;
      asaasSubscriptionId?: string | null;
      asaasPaymentId: string | null;
      ambiente: string;
      homologacao: boolean;
    }>;
  };
}

export const computeClientSideAnalytics = ({
  periodo = '6m',
  sistema = 'todos',
  empresas = [],
  assinaturas = [],
  faturas = [],
  auditoria = [],
  canViewFinanceiro = true,
}: {
  periodo?: AnalyticsPeriodo;
  sistema?: AnalyticsSistema;
  empresas?: any[];
  assinaturas?: any[];
  faturas?: any[];
  auditoria?: any[];
  canViewFinanceiro?: boolean;
}): AnalyticsDashboardData => {
  const now = new Date();
  let periodStart: Date | null = null;
  if (periodo === 'mes_atual') {
    periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  } else if (periodo === '30d') {
    periodStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (periodo === '6m') {
    periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  } else if (periodo === '12m') {
    periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  }

  const monthKey = (d?: string | null): string | null => {
    if (!d) return null;
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00-03:00`) : new Date(d);
    if (Number.isNaN(dt.getTime())) return null;
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const monthLabelLocal = (ym: string) => {
    const [y, m] = ym.split('-');
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, 15));
    return dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit', timeZone: FORTALEZA_TZ }).replace('.', '');
  };
  const inPeriod = (val?: string | null) => {
    if (!periodStart) return true;
    if (!val) return false;
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(val) ? new Date(`${val}T12:00:00-03:00`) : new Date(val);
    return !Number.isNaN(dt.getTime()) && dt >= periodStart;
  };

  // Detecta faturas estornadas mesmo em backend anterior à migration 011
  const estornadasViaAuditoria = new Map<string, string>();
  for (const ev of auditoria) {
    if (ev?.acao === 'fatura.estornada_webhook' && ev?.entidade_id) {
      estornadasViaAuditoria.set(String(ev.entidade_id), String(ev.criado_em || ''));
    }
  }

  const clientesFiltrados =
    sistema === 'todos'
      ? empresas
      : empresas.filter((c) =>
          Array.isArray(c.vinculos)
            ? c.vinculos.some((v: any) => String(v.sistema || '').toLowerCase() === sistema)
            : false,
        );

  const assFiltradas =
    sistema === 'todos'
      ? assinaturas
      : assinaturas.filter((a) => String(a.sistema || '').toLowerCase() === sistema);

  // Deduplica faturas por asaas_payment_id (ou id)
  const fatDedupMap = new Map<string, any>();
  for (const rawFat of faturas) {
    const sisFat = String(rawFat.sistema || '').toLowerCase();
    if (sistema !== 'todos' && sisFat !== sistema) continue;
    const key = String(rawFat.asaas_payment_id || rawFat.id || Math.random());
    if (!fatDedupMap.has(key)) {
      const estAudit = estornadasViaAuditoria.get(String(rawFat.id));
      const statusNorm =
        estAudit && String(rawFat.status || '').toLowerCase() !== 'pago'
          ? 'estornada'
          : String(rawFat.status || 'pendente').toLowerCase();
      fatDedupMap.set(key, {
        ...rawFat,
        status: statusNorm,
        estornado_em: rawFat.estornado_em || estAudit || null,
      });
    }
  }
  const fatFiltradas = Array.from(fatDedupMap.values());

  const valorMensalAss = (a: any) => {
    if (a.valor_mensal !== null && a.valor_mensal !== undefined) return Number(a.valor_mensal) || 0;
    if (a.ciclo_cobranca === 'anual' && a.valor_contratado !== null && a.valor_contratado !== undefined) {
      return Math.round((Number(a.valor_contratado) / 12) * 100) / 100;
    }
    return Number(a.plano_valor_mensal || a.valor || 0);
  };

  const assAtivas = assFiltradas.filter((a) => String(a.status || '').toLowerCase() === 'ativa');
  const assPendentes = assFiltradas.filter((a) => String(a.status || '').toLowerCase() === 'pendente');
  const assSuspensas = assFiltradas.filter((a) => String(a.status || '').toLowerCase() === 'suspensa');
  const assCanceladas = assFiltradas.filter((a) => String(a.status || '').toLowerCase() === 'cancelada');

  const mrr = canViewFinanceiro
    ? Math.round(assAtivas.reduce((s, a) => s + valorMensalAss(a), 0) * 100) / 100
    : 0;
  const assinantesAtivos = assAtivas.length;
  const ticketMedio = canViewFinanceiro && assinantesAtivos > 0 ? Math.round((mrr / assinantesAtivos) * 100) / 100 : 0;

  const monthsSet = new Set<string>();
  const totalMonths = periodo === 'mes_atual' ? 1 : periodo === '30d' ? 2 : periodo === '12m' ? 12 : 6;
  for (let i = totalMonths - 1; i >= 0; i -= 1) {
    const k = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString());
    if (k) monthsSet.add(k);
  }
  if (periodo === 'todos') {
    clientesFiltrados.forEach((c) => { const k = monthKey(c.criado_em); if (k) monthsSet.add(k); });
    assFiltradas.forEach((a) => { const k = monthKey(a.data_compra || a.criado_em); if (k) monthsSet.add(k); });
    fatFiltradas.forEach((f) => { const k = monthKey(f.vencimento || f.criado_em); if (k) monthsSet.add(k); });
  }
  const sortedMonths = Array.from(monthsSet).sort();

  const crescimentoAssinantes = sortedMonths.map((ym) => {
    const endOfMonth = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0, 23, 59, 59, 999));
    return {
      mes: ym,
      label: monthLabelLocal(ym),
      novos: clientesFiltrados.filter((c) => monthKey(c.criado_em) === ym).length,
      acumulados: clientesFiltrados.filter((c) => c.criado_em && new Date(c.criado_em) <= endOfMonth).length,
      ativos: assAtivas.filter((a) => new Date(a.data_compra || a.criado_em) <= endOfMonth).length,
    };
  });

  const planoMap = new Map<string, { sistema: string; nome: string; label: string; quantidade: number }>();
  for (const a of assAtivas) {
    const sis = String(a.sistema || 'nexaerp').toLowerCase();
    const nome = String(a.plano_nome || a.plano_codigo || 'Sem plano');
    const key = `${sis}::${nome}`;
    const cur = planoMap.get(key) || {
      sistema: sis,
      nome,
      label: `${sis === 'tramite' ? 'Trâmite' : 'NexaERP'} · ${nome}`,
      quantidade: 0,
    };
    cur.quantidade += 1;
    planoMap.set(key, cur);
  }
  const totalPlanoQtd = Array.from(planoMap.values()).reduce((s, p) => s + p.quantidade, 0);
  const clientesPorPlano = Array.from(planoMap.values())
    .sort((a, b) => b.quantidade - a.quantidade || a.label.localeCompare(b.label))
    .map((p) => ({
      ...p,
      percentual: totalPlanoQtd > 0 ? Math.round((p.quantidade / totalPlanoQtd) * 100) : 0,
    }));

  const movimentacaoMrr = sortedMonths.map((ym) => {
    const novas = assFiltradas.filter((a) => monthKey(a.data_compra || a.criado_em) === ym);
    const canc = assCanceladas.filter((a) => monthKey(a.cancelado_em || a.atualizado_em || a.criado_em) === ym);
    return {
      mes: ym,
      label: monthLabelLocal(ym),
      novasAssinaturas: novas.length,
      cancelamentos: canc.length,
      mrrNovo: canViewFinanceiro ? Math.round(novas.reduce((s, a) => s + valorMensalAss(a), 0) * 100) / 100 : 0,
      mrrCancelado: canViewFinanceiro ? Math.round(canc.reduce((s, a) => s + valorMensalAss(a), 0) * 100) / 100 : 0,
    };
  });

  const faturasNoPeriodo = fatFiltradas.filter((f) => inPeriod(f.pago_em || f.estornado_em || f.vencimento || f.criado_em));
  const sumSt = (list: any[], st: string) =>
    Math.round(list.filter((f) => f.status === st).reduce((s, f) => s + (Number(f.valor) || 0), 0) * 100) / 100;

  const valorLiquidoPago = (f: any) => Math.max(0, (Number(f.valor) || 0) - (Number(f.valor_estornado) || 0));
  const faturasConfirmadasOuRecebidas = canViewFinanceiro
    ? faturasNoPeriodo.filter((f) => f.status === 'pago' || f.status === 'estornada_parcial')
    : [];
  const receitaConfirmada = Math.round(faturasConfirmadasOuRecebidas.reduce((s, f) => s + valorLiquidoPago(f), 0) * 100) / 100;
  const receitaConfirmadaCount = faturasConfirmadasOuRecebidas.length;
  const faturasRecebidas = faturasConfirmadasOuRecebidas.filter(
    (f) => f.status_financeiro === 'recebida' || f.status_financeiro === 'chargeback_revertido' || Boolean(f.recebido_em) || (!f.status_financeiro && f.status === 'pago'),
  );
  const receitaDisponivel = Math.round(faturasRecebidas.reduce((s, f) => s + valorLiquidoPago(f), 0) * 100) / 100;
  const receitaDisponivelCount = faturasRecebidas.length;
  const aguardandoLiquidacao = Math.max(0, Math.round((receitaConfirmada - receitaDisponivel) * 100) / 100);
  const aReceber = canViewFinanceiro ? sumSt(faturasNoPeriodo, 'pendente') : 0;
  const aReceberCount = canViewFinanceiro ? faturasNoPeriodo.filter((f) => f.status === 'pendente').length : 0;
  const inadimplenciaValor = canViewFinanceiro ? sumSt(faturasNoPeriodo, 'vencida') : 0;
  const inadimplenciaCount = canViewFinanceiro ? faturasNoPeriodo.filter((f) => f.status === 'vencida').length : 0;
  const estornadoIntegral = canViewFinanceiro ? sumSt(faturasNoPeriodo, 'estornada') : 0;
  const estornadoParcial = canViewFinanceiro
    ? Math.round(faturasNoPeriodo.filter((f) => f.status === 'estornada_parcial').reduce((s, f) => s + (Number(f.valor_estornado) || 0), 0) * 100) / 100
    : 0;
  const estornadoValor = Math.round((estornadoIntegral + estornadoParcial) * 100) / 100;
  const estornadoCount = canViewFinanceiro
    ? faturasNoPeriodo.filter((f) => f.status === 'estornada' || f.status === 'estornada_parcial').length
    : 0;
  const chargebackValor = canViewFinanceiro ? sumSt(faturasNoPeriodo, 'chargeback') : 0;
  const chargebackCount = canViewFinanceiro ? faturasNoPeriodo.filter((f) => f.status === 'chargeback').length : 0;
  const canceladoValor = canViewFinanceiro ? sumSt(faturasNoPeriodo, 'cancelada') : 0;
  const canceladoCount = canViewFinanceiro ? faturasNoPeriodo.filter((f) => f.status === 'cancelada').length : 0;
  const projecaoTotal = Math.round((receitaConfirmada + aReceber + inadimplenciaValor) * 100) / 100;
  const custosRegistrados = Math.round((estornadoValor + chargebackValor) * 100) / 100;
  const lucroLiquido = Math.round((receitaConfirmada - custosRegistrados) * 100) / 100;
  const margemLiquidaPct = receitaConfirmada > 0 ? Math.round((lucroLiquido / receitaConfirmada) * 100) : 0;
  const taxaRecebimentoPct = projecaoTotal > 0 ? Math.round((receitaConfirmada / projecaoTotal) * 100) : 0;

  const evolucaoReceitaCustos = sortedMonths.map((ym) => {
    const doMes = fatFiltradas.filter((f) => monthKey(f.pago_em || f.estornado_em || f.vencimento || f.criado_em) === ym);
    const est = sumSt(doMes, 'estornada');
    return {
      mes: ym,
      label: monthLabelLocal(ym),
      receita: sumSt(doMes, 'pago'),
      custos: est,
      estornos: est,
      aReceber: sumSt(doMes, 'pendente'),
      vencido: sumSt(doMes, 'vencida'),
    };
  });

  const ultimasMensalidades = canViewFinanceiro
    ? faturasNoPeriodo.slice(0, 50).map((f) => ({
        id: String(f.id),
        empresaNome: String(f.cliente_nome || 'Cliente'),
        sistema: String(f.sistema || 'nexaerp'),
        planoNome: String(f.plano_nome || f.descricao || 'Plano'),
        cicloCobranca: f.ciclo_cobranca || null,
        vencimento: f.vencimento || null,
        pagoEm: f.pago_em || null,
        confirmadoEm: f.confirmado_em || null,
        recebidoEm: f.recebido_em || null,
        estornadoEm: f.estornado_em || null,
        valor: Number(f.valor || 0),
        valorEstornado: Number(f.valor_estornado || 0),
        status: String(f.status || 'pendente'),
        statusFinanceiro: String(f.status_financeiro || f.status || 'criada'),
        metodo: f.metodo || null,
        asaasSubscriptionId: f.asaas_subscription_id || null,
        asaasPaymentId: f.asaas_payment_id || null,
        ambiente: String(f.ambiente || f.assinatura_ambiente || (isHomologacaoRegistro(f) ? 'sandbox' : 'producao')),
        homologacao: isHomologacaoRegistro(f),
      }))
    : [];

  return {
    periodo,
    sistema,
    fusoHorario: FORTALEZA_TZ,
    homologacaoAtiva:
      fatFiltradas.some((f) => isHomologacaoRegistro(f)) ||
      assFiltradas.some((a) => isHomologacaoRegistro(a)) ||
      clientesFiltrados.some((c) => isHomologacaoRegistro(c)),
    licencas: {
      totalEmpresas: clientesFiltrados.length,
      licencasAtivas: assinantesAtivos,
      solicitacoesPendentes: assPendentes.length,
      mrrEstimado: mrr,
      inadimplencia: canViewFinanceiro ? inadimplenciaCount + assSuspensas.length : 0,
    },
    estatisticas: {
      mrr,
      assinantesAtivos,
      ticketMedio,
      solicitacoesPendentes: assPendentes.length,
      totalCadastrados: clientesFiltrados.length,
      novasNoPeriodo: assFiltradas.filter((a) => inPeriod(a.data_compra || a.criado_em)).length,
      cancelamentosNoPeriodo: assCanceladas.filter((a) => inPeriod(a.cancelado_em || a.atualizado_em || a.criado_em)).length,
      crescimentoAssinantes,
      clientesPorPlano,
      movimentacaoMrr,
    },
    receita: {
      receitaConfirmada,
      receitaConfirmadaCount,
      receitaDisponivel,
      receitaDisponivelCount,
      aguardandoLiquidacao,
      aReceber,
      aReceberCount,
      inadimplenciaValor,
      inadimplenciaCount,
      estornadoValor,
      estornadoCount,
      chargebackValor,
      chargebackCount,
      canceladoValor,
      canceladoCount,
      projecaoTotal,
      custosRegistrados,
      lucroLiquido,
      margemLiquidaPct,
      taxaRecebimentoPct,
      evolucaoReceitaCustos,
      ultimasMensalidades,
    },
  };
};

export const formatDateBR = (iso?: string | null): string => formatDateFortaleza(iso);

export const mapStatusEmpresaLabel = (status?: string | null): string => {
  switch ((status || '').toLowerCase()) {
    case 'ativa':
      return 'Ativa';
    case 'pendente':
      return 'Pendente';
    case 'suspensa':
      return 'Suspensa';
    case 'bloqueada':
      return 'Bloqueada';
    case 'inativa':
      return 'Inativa';
    default:
      return status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Desconhecido';
  }
};

export const mapStatusFaturaLabel = (codigo?: string | null): string => {
  switch ((codigo || '').toLowerCase() as StatusFaturaCodigoV2) {
    case 'paga':
      return 'Pago';
    case 'vencida':
      return 'Vencida';
    case 'aberta':
      return 'Em Aberto';
    case 'cancelada':
      return 'Cancelada';
    case 'estornada':
      return 'Estornada';
    default:
      return codigo ? codigo.charAt(0).toUpperCase() + codigo.slice(1) : 'Em Aberto';
  }
};

export const mapVwEmpresaResumoToAdmin = (
  e: VwEmpresaResumoV2,
  index = 0,
): EmpresaAdmin => {
  const valorMensalNum = Number(e.valor_mensal ?? 0);
  const valorContratadoNum = Number(e.valor_contratado ?? 0);

  return {
    id: e.id,
    nome: e.razao_social,
    nomeFantasia: e.nome_fantasia ?? null,
    cnpj: e.cnpj,
    plano: e.plano_nome || e.plano_codigo || 'Sem plano',
    planoId: e.plano_id ?? null,
    planoCodigo: e.plano_codigo ?? null,
    cicloCobranca: e.ciclo_cobranca ?? null,
    segmentoCodigo: e.segmento_codigo,
    segmentoNome: e.segmento_nome || e.segmento_codigo,
    responsavel: e.responsavel_nome || '',
    responsavelCpf: e.responsavel_cpf || '',
    responsavelEmail: e.responsavel_email || e.email || '',
    email: e.email,
    status: e.status_empresa_codigo,
    statusNome: e.status_empresa_nome || mapStatusEmpresaLabel(e.status_empresa_codigo),
    statusDetalhado: e.status_detalhado ?? null,
    dataCobranca: formatDateBR(e.proxima_cobranca),
    proximaCobrancaIso: e.proxima_cobranca ?? null,
    valor: formatCurrency(valorMensalNum),
    valorMensalNum,
    valorContratadoNum,
    assinaturaAtualId: e.assinatura_atual_id ?? null,
    assinaturaVigente: Boolean(e.assinatura_vigente),
    assinaturaStatus: e.assinatura_status_codigo ?? null,
    licencaCodigo: e.licenca_codigo ?? null,
    licencaExpiraEm: e.licenca_expira_em ?? null,
    createdAt: e.created_at || '',
    cor: COMPANY_AVATAR_COLORS[index % COMPANY_AVATAR_COLORS.length],
    cep: e.cep ?? '',
    rua: e.rua ?? '',
    numero: e.endereco_numero ?? '',
    complemento: e.complemento ?? '',
    bairro: e.bairro ?? '',
    cidade: e.cidade_nome ?? '',
    uf: e.uf_sigla ?? 'PB',
    telefone: e.telefone_numero ?? '',
  };
};

const ALLOWED_MANUAL_STATUS = new Set<StatusEmpresaUpdatePermitidoV2>([
  'suspensa',
  'bloqueada',
  'inativa',
]);

export interface EmpresaEditFormInput {
  nome: string;
  nomeFantasia?: string;
  cnpj: string;
  cep: string;
  rua: string;
  numero: string;
  complemento?: string;
  bairro: string;
  cidade: string;
  uf: string;
  responsavel: string;
  responsavelCpf?: string;
  responsavelEmail?: string;
  email: string;
  telefone: string;
  status: StatusEmpresaCodigoV2;
  statusDetalhado?: string;
}

/**
 * Monta payload compatível exclusivamente com UpdateEmpresaDto (PATCH /api/empresas/:id):
 * nunca envia segmento, plano_id, cicloCobranca, senha ou status: 'ativa'.
 */
export const buildEmpresaUpdatePayloadV2 = (
  form: EmpresaEditFormInput,
  originalStatus?: StatusEmpresaCodigoV2,
): UpdateEmpresaRequestV2 => {
  const payload: UpdateEmpresaRequestV2 = {
    razaoSocial: form.nome.trim(),
    ...(form.nomeFantasia !== undefined ? { nomeFantasia: form.nomeFantasia.trim() } : {}),
    cnpj: form.cnpj.trim(),
    cep: form.cep.trim(),
    rua: form.rua.trim(),
    numero: form.numero.trim(),
    ...(form.complemento !== undefined ? { complemento: form.complemento.trim() } : {}),
    bairro: form.bairro.trim(),
    cidade: form.cidade.trim(),
    uf: form.uf.trim().toUpperCase(),
    responsavelNome: form.responsavel.trim(),
    ...(form.responsavelCpf?.trim() ? { responsavelCpf: form.responsavelCpf.trim() } : {}),
    ...(form.responsavelEmail?.trim()
      ? { responsavelEmail: form.responsavelEmail.trim() }
      : {}),
    email: form.email.trim(),
    telefone: form.telefone.trim(),
    ...(form.statusDetalhado?.trim()
      ? { statusDetalhado: form.statusDetalhado.trim() }
      : {}),
  };

  if (
    ALLOWED_MANUAL_STATUS.has(form.status as StatusEmpresaUpdatePermitidoV2) &&
    form.status !== originalStatus
  ) {
    payload.status = form.status as StatusEmpresaUpdatePermitidoV2;
  }

  return payload;
};

/**
 * Garante payload estritamente livre de segredos e sem 'destaque'
 * antes de chamar PUT /api/admin/configuracoes.
 */
export const sanitizeAdminConfigPayloadV2 = (
  raw: Pick<
    AdminConfiguracoesV2,
    'geral' | 'financeiro' | 'ativarLembretes' | 'segmentos'
  > & {
    gateway_pagamento: { ativo?: 'asaas'; sandbox: boolean; walletId?: string };
  },
): SaveAdminConfiguracoesRequestV2 => {
  return {
    geral: {
      email: String(raw.geral?.email || '').trim(),
      manutencaoGlobal: Boolean(raw.geral?.manutencaoGlobal),
      whatsappNotif: Boolean(raw.geral?.whatsappNotif),
    },
    financeiro: {
      multaAtraso: String(raw.financeiro?.multaAtraso ?? '2,00'),
      jurosMora: String(raw.financeiro?.jurosMora ?? '1,00'),
      avisarDepois: String(raw.financeiro?.avisarDepois ?? '1'),
      descontoAntecipacao: String(raw.financeiro?.descontoAntecipacao ?? '2,00'),
      avisarAntes: String(raw.financeiro?.avisarAntes ?? '5'),
      reenvioCobranca: String(raw.financeiro?.reenvioCobranca ?? '5'),
      diasBloqueio: String(raw.financeiro?.diasBloqueio ?? '5'),
    },
    ativarLembretes: Boolean(raw.ativarLembretes),
    segmentos: {
      lojas: {
        disponivel: Boolean(raw.segmentos?.lojas?.disponivel ?? true),
        manutencao: Boolean(raw.segmentos?.lojas?.manutencao ?? false),
      },
      mercados: {
        disponivel: Boolean(raw.segmentos?.mercados?.disponivel ?? true),
        manutencao: Boolean(raw.segmentos?.mercados?.manutencao ?? false),
      },
      bares: {
        disponivel: Boolean(raw.segmentos?.bares?.disponivel ?? true),
        manutencao: Boolean(raw.segmentos?.bares?.manutencao ?? false),
      },
      saloes: {
        disponivel: Boolean(raw.segmentos?.saloes?.disponivel ?? true),
        manutencao: Boolean(raw.segmentos?.saloes?.manutencao ?? false),
      },
    },
    gateway_pagamento: {
      ativo: 'asaas',
      sandbox: Boolean(raw.gateway_pagamento?.sandbox),
      ...(raw.gateway_pagamento?.walletId !== undefined
        ? { walletId: String(raw.gateway_pagamento.walletId || '').trim() }
        : {}),
    },
  };
};

const formatMonthLabel = (ym: string): string => {
  const [year, month] = ym.split('-');
  if (!year || !month) return ym;
  const dt = new Date(Number(year), Number(month) - 1, 1);
  if (Number.isNaN(dt.getTime())) return ym;
  const label = dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
  return label.replace('.', '');
};

export interface GrowthSeriesPoint {
  mes: string;
  assinantes: number;
  ativas: number;
}

export const buildMonthlyGrowthSeries = (
  empresas: Array<{ createdAt?: string | null; status: StatusEmpresaCodigoV2 }>,
): GrowthSeriesPoint[] => {
  const buckets = new Map<string, { total: number; ativas: number }>();

  for (const emp of empresas) {
    if (!emp.createdAt) continue;
    const dt = new Date(emp.createdAt);
    if (Number.isNaN(dt.getTime())) continue;
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const curr = buckets.get(ym) || { total: 0, ativas: 0 };
    curr.total += 1;
    if (emp.status === 'ativa') curr.ativas += 1;
    buckets.set(ym, curr);
  }

  const sortedKeys = Array.from(buckets.keys()).sort().slice(-6);
  let cumulative = 0;
  let cumulativeAtivas = 0;

  return sortedKeys.map((ym) => {
    const bucket = buckets.get(ym)!;
    cumulative += bucket.total;
    cumulativeAtivas += bucket.ativas;
    return {
      mes: formatMonthLabel(ym),
      assinantes: cumulative,
      ativas: cumulativeAtivas,
    };
  });
};

export interface RevenueSeriesPoint {
  mes: string;
  recebido: number;
  aberto: number;
  vencido: number;
  total: number;
}

/**
 * Soma os valores efetivamente pagos a partir dos registros reais de `pagamento`
 * vinculados à fatura (`status_pagamento_id === 3`, Aprovado). Retorna `null`
 * quando não houver pagamentos aprovados, evitando valores fictícios.
 */
export const computeValorEfetivamentePagoFatura = (
  fatura?: FaturaDetalheAdminV2 | null,
): number | null => {
  const pagamentos = fatura?.pagamento;
  if (!Array.isArray(pagamentos) || pagamentos.length === 0) return null;

  let soma = 0;
  let temAprovado = false;
  for (const pg of pagamentos) {
    if (pg?.status_pagamento_id !== 3) continue;
    if (pg.valor_pago == null) continue;
    const val = Number(pg.valor_pago);
    if (!Number.isFinite(val)) continue;
    soma += val;
    temAprovado = true;
  }

  return temAprovado ? Math.round(soma * 100) / 100 : null;
};

export const buildMonthlyRevenueSeries = (
  faturas: FaturaAdminV2[],
): RevenueSeriesPoint[] => {
  const buckets = new Map<string, { recebido: number; aberto: number; vencido: number }>();

  for (const fat of faturas) {
    const ref = fat.data_vencimento || fat.data_emissao || fat.created_at;
    if (!ref) continue;
    const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(ref) ? `${ref}T12:00:00` : ref);
    if (Number.isNaN(dt.getTime())) continue;

    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const curr = buckets.get(ym) || { recebido: 0, aberto: 0, vencido: 0 };
    const status = (fat.status_fatura?.codigo || '').toLowerCase();
    const valorTotal = Number(fat.valor_total || 0);

    if (status === 'paga') {
      curr.recebido += valorTotal;
    } else if (status === 'vencida') {
      curr.vencido += valorTotal;
    } else if (status === 'aberta') {
      curr.aberto += valorTotal;
    }

    buckets.set(ym, curr);
  }

  return Array.from(buckets.keys())
    .sort()
    .slice(-6)
    .map((ym) => {
      const b = buckets.get(ym)!;
      return {
        mes: formatMonthLabel(ym),
        recebido: Math.round(b.recebido * 100) / 100,
        aberto: Math.round(b.aberto * 100) / 100,
        vencido: Math.round(b.vencido * 100) / 100,
        total: Math.round((b.recebido + b.aberto + b.vencido) * 100) / 100,
      };
    });
};

export interface FaturasResumoFinanceiro {
  receitaPaga: number;
  aReceber: number;
  vencido: number;
  canceladoEstornado: number;
  totalFaturas: number;
  taxaRecebimento: number;
}

export const summarizeFaturasFinanceiro = (
  faturas: FaturaAdminV2[],
): FaturasResumoFinanceiro => {
  let receitaPaga = 0;
  let aReceber = 0;
  let vencido = 0;
  let canceladoEstornado = 0;

  for (const fat of faturas) {
    const status = (fat.status_fatura?.codigo || '').toLowerCase();
    const total = Number(fat.valor_total || 0);

    if (status === 'paga') {
      receitaPaga += total;
    } else if (status === 'aberta') {
      aReceber += total;
    } else if (status === 'vencida') {
      vencido += total;
    } else if (status === 'cancelada' || status === 'estornada') {
      canceladoEstornado += total;
    }
  }

  const baseCobranca = receitaPaga + aReceber + vencido;
  const taxaRecebimento =
    baseCobranca > 0 ? Math.round((receitaPaga / baseCobranca) * 100) : 0;

  return {
    receitaPaga: Math.round(receitaPaga * 100) / 100,
    aReceber: Math.round(aReceber * 100) / 100,
    vencido: Math.round(vencido * 100) / 100,
    canceladoEstornado: Math.round(canceladoEstornado * 100) / 100,
    totalFaturas: faturas.length,
    taxaRecebimento,
  };
};

export const dispatchAdminDataUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ADMIN_DATA_UPDATED_EVENT));
  }
};
