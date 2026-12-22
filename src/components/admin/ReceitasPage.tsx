import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "../ui/chart";
import {
  CheckCircleIcon,
  ClockIcon,
  ExclamationCircleIcon,
  CreditCardIcon,
  CalendarIcon,
  ArrowPathIcon,
} from "@heroicons/react/24/outline";
import { basesysApi, type AdminUser } from "../../services/basesysApi";
import { subscribeCatalogoPlanosAtualizado } from "../../lib/planosSync";
import { getUser, type AdminPlataformaNivel } from "../../lib/nexaerpAdminAdapter";
import {
  computeClientSideAnalytics,
  formatCurrency,
  formatDateFortaleza,
  getAdminCapabilities,
  type AnalyticsDashboardData,
  type AnalyticsPeriodo,
  type AnalyticsSistema,
} from "../../lib/admin-data";

const PERIODOS: Array<{ id: AnalyticsPeriodo; label: string }> = [
  { id: "mes_atual", label: "Mês atual" },
  { id: "30d", label: "30 dias" },
  { id: "6m", label: "6 meses" },
  { id: "12m", label: "12 meses" },
  { id: "todos", label: "Todo período" },
];

const STATUS_FILTROS: Array<{ id: string; label: string }> = [
  { id: "todos", label: "Todos" },
  { id: "pago", label: "Pago / Confirmado" },
  { id: "pendente", label: "Pendente" },
  { id: "vencida", label: "Vencido" },
  { id: "cancelada", label: "Cancelado" },
  { id: "estornada", label: "Estornado" },
  { id: "chargeback", label: "Chargeback" },
];

const StatusBadge = ({ status, statusFinanceiro }: { status?: string | null; statusFinanceiro?: string | null }) => {
  const sf = String(statusFinanceiro || "").toLowerCase();
  const norm = String(status || "pendente").toLowerCase();
  const cfg: Record<string, { label: string; cls: string }> = {
    recebida: { label: "Recebido", cls: "bg-emerald-100 text-emerald-700" },
    confirmada: { label: "Confirmado", cls: "bg-teal-100 text-teal-700" },
    pago: { label: "Pago", cls: "bg-emerald-100 text-emerald-700" },
    paga: { label: "Pago", cls: "bg-emerald-100 text-emerald-700" },
    criada: { label: "Pendente", cls: "bg-amber-100 text-amber-700" },
    pendente: { label: "Pendente", cls: "bg-amber-100 text-amber-700" },
    aberta: { label: "Pendente", cls: "bg-amber-100 text-amber-700" },
    vencida: { label: "Vencido", cls: "bg-red-100 text-red-700" },
    cancelada: { label: "Cancelado", cls: "bg-gray-100 text-gray-600" },
    estornada: { label: "Estornado", cls: "bg-purple-100 text-purple-700" },
    estornada_parcial: { label: "Estorno Parcial", cls: "bg-fuchsia-100 text-fuchsia-700" },
    chargeback: { label: "Chargeback", cls: "bg-rose-100 text-rose-700" },
    chargeback_solicitado: { label: "Chargeback", cls: "bg-rose-100 text-rose-700" },
    chargeback_disputa: { label: "CB Disputa", cls: "bg-rose-100 text-rose-700" },
    chargeback_revertido: { label: "CB Revertido", cls: "bg-emerald-100 text-emerald-700" },
  };
  const info = cfg[sf] || cfg[norm] || { label: norm, cls: "bg-gray-100 text-gray-700" };
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${info.cls}`}>
      {info.label}
    </span>
  );
};

const ProgressBar = ({ value, color }: { value: number; color: string }) => (
  <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
    <div
      className="h-full rounded-full transition-all"
      style={{ width: `${Math.min(100, Math.max(0, value))}%`, backgroundColor: color }}
    />
  </div>
);

const evolucaoConfig = {
  receita: {
    label: "Receita confirmada",
    color: "#4C1D95",
  },
  custos: {
    label: "Custos / Estornos",
    color: "#EF4444",
  },
} satisfies ChartConfig;

const AVATAR_COLORS = ["#1E2039", "#4F46E5", "#059669", "#D97706", "#DC2626", "#0284C7"];

const Receita = ({ nivel }: { nivel?: AdminPlataformaNivel | null }) => {
  const [periodo, setPeriodo] = useState<AnalyticsPeriodo>("6m");
  const [sistema, setSistema] = useState<AnalyticsSistema>("todos");
  const [statusFiltro, setStatusFiltro] = useState<string>("todos");
  const [data, setData] = useState<AnalyticsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const user = (getUser() as unknown as AdminUser) || null;
  const effectiveNivel = (nivel ?? (user as any)?.nivel ?? null) as AdminPlataformaNivel | null;
  const caps = getAdminCapabilities(effectiveNivel);
  const canViewFinanceiro = caps.canOperateFinanceiro;

  const carregarDados = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      if (!canViewFinanceiro) {
        setData(null);
        return;
      }
      try {
        const res = await basesysApi.getAnalytics({ periodo, sistema });
        if (res && res.receita) {
          setData(res as AnalyticsDashboardData);
          return;
        }
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (!/404|não encontrada/i.test(msg)) {
          throw err;
        }
      }

      const [empRes, assRes, fatRes, audRes] = await Promise.allSettled([
        basesysApi.getEmpresasAcessos(),
        basesysApi.getAssinaturas(),
        basesysApi.getFaturas(),
        basesysApi.getAuditoria(),
      ]);

      if (fatRes.status === "rejected") {
        setErrorMsg(fatRes.reason?.message || "Erro ao carregar faturas financeiras.");
      }

      setData(
        computeClientSideAnalytics({
          periodo,
          sistema,
          empresas: empRes.status === "fulfilled" && Array.isArray(empRes.value?.empresas) ? empRes.value.empresas : [],
          assinaturas: assRes.status === "fulfilled" && Array.isArray(assRes.value?.assinaturas) ? assRes.value.assinaturas : [],
          faturas: fatRes.status === "fulfilled" && Array.isArray(fatRes.value?.faturas) ? fatRes.value.faturas : [],
          auditoria: audRes.status === "fulfilled" && Array.isArray(audRes.value?.auditoria) ? audRes.value.auditoria : [],
          canViewFinanceiro: true,
        }),
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Falha ao carregar dados financeiros.");
    } finally {
      setLoading(false);
    }
  }, [periodo, sistema, canViewFinanceiro]);

  useEffect(() => {
    void carregarDados();
    return subscribeCatalogoPlanosAtualizado(() => {
      void carregarDados();
    }, { revalidateOnFocus: false });
  }, [carregarDados]);

  const rec = data?.receita;
  const est = data?.estatisticas;
  const receitaConfirmada = rec?.receitaConfirmada ?? 0;
  const receitaDisponivel = rec?.receitaDisponivel ?? receitaConfirmada;
  const aguardandoLiquidacao = rec?.aguardandoLiquidacao ?? 0;
  const aReceber = rec?.aReceber ?? 0;
  const inadimplenciaValor = rec?.inadimplenciaValor ?? 0;
  const projecaoTotal = rec?.projecaoTotal ?? 0;
  const custosRegistrados = rec?.custosRegistrados ?? 0;
  const chargebackCount = rec?.chargebackCount ?? 0;
  const lucroLiquido = rec?.lucroLiquido ?? 0;
  const margemLiquidaPct = rec?.margemLiquidaPct ?? 0;
  const taxaRecebimentoPct = rec?.taxaRecebimentoPct ?? 0;
  const mrr = est?.mrr ?? 0;
  const estornadoCount = rec?.estornadoCount ?? 0;

  const evolucaoData = rec?.evolucaoReceitaCustos ?? [];
  const todasMensalidades = rec?.ultimasMensalidades ?? [];
  const mensalidadesVisiveis =
    statusFiltro === "todos"
      ? todasMensalidades
      : statusFiltro === "estornada"
        ? todasMensalidades.filter((m) => ["estornada", "estornada_parcial"].includes(String(m.status || "").toLowerCase()))
        : todasMensalidades.filter((m) => String(m.status || "").toLowerCase() === statusFiltro);

  const periodoLabel = PERIODOS.find((p) => p.id === periodo)?.label || "6 meses";

  const kpiCards = [
    {
      titulo: "Receita Confirmada",
      valor: formatCurrency(receitaConfirmada),
      icon: CheckCircleIcon,
      gradient: "from-[#F59E0B] to-[#F97316]",
      subtitulo:
        aguardandoLiquidacao > 0
          ? `Disponível: ${formatCurrency(receitaDisponivel)} · Liquidando: ${formatCurrency(aguardandoLiquidacao)}`
          : `${rec?.receitaConfirmadaCount ?? 0} pgto(s) · Disponível: ${formatCurrency(receitaDisponivel)}`,
    },
    {
      titulo: "A Receber",
      valor: formatCurrency(aReceber),
      icon: ClockIcon,
      gradient: "from-[#D946EF] to-[#C026D3]",
      subtitulo: `${rec?.aReceberCount ?? 0} cobrança(s) pendente(s)`,
    },
    {
      titulo: "Inadimplência",
      valor: formatCurrency(inadimplenciaValor),
      icon: ExclamationCircleIcon,
      gradient: "from-[#6366F1] to-[#4F46E5]",
      subtitulo: `${rec?.inadimplenciaCount ?? 0} fatura(s) vencida(s)`,
    },
    {
      titulo: "Projeção Total",
      valor: formatCurrency(projecaoTotal),
      icon: CreditCardIcon,
      gradient: "from-[#0EA5E9] to-[#0284C7]",
      subtitulo: "Receita confirmada + a receber + vencidas",
    },
  ];

  const baseSaude = Math.max(projecaoTotal, receitaConfirmada, mrr, 1);
  const saudeFinanceira = [
    {
      titulo: "MRR",
      destaque: `${est?.assinantesAtivos ?? 0} ativa(s)`,
      descricao: "Receita mensal recorrente",
      valor: formatCurrency(mrr),
      progresso: mrr > 0 ? Math.min(100, Math.round((mrr / baseSaude) * 100)) : 0,
      cor: "#1E3A8A",
    },
    {
      titulo: "Entradas (Disponível)",
      destaque: `${taxaRecebimentoPct}% liquidado`,
      descricao: aguardandoLiquidacao > 0 ? `Aguardando liquidação: ${formatCurrency(aguardandoLiquidacao)}` : "Recebido na conta Asaas",
      valor: formatCurrency(receitaDisponivel),
      progresso: receitaConfirmada > 0 ? Math.min(100, Math.round((receitaDisponivel / receitaConfirmada) * 100)) : taxaRecebimentoPct,
      cor: "#65A30D",
    },
    {
      titulo: "Custos",
      destaque: `${estornadoCount} estorno(s) · ${chargebackCount} CB`,
      descricao: "Estornos/chargebacks reais (sem estimados)",
      valor: formatCurrency(custosRegistrados),
      progresso: receitaConfirmada > 0 ? Math.min(100, Math.round((custosRegistrados / receitaConfirmada) * 100)) : 0,
      cor: "#DC2626",
    },
    {
      titulo: "Lucro Líquido",
      destaque: `Margem: ${margemLiquidaPct}%`,
      descricao: "Entradas confirmadas menos custos",
      valor: formatCurrency(lucroLiquido),
      progresso: Math.max(0, margemLiquidaPct),
      cor: "#0EA5E9",
    },
  ];

  if (!canViewFinanceiro) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] p-6 sm:p-8">
        <div className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
          Acesso restrito: seu nível de permissão não permite visualizar indicadores financeiros.
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB] p-5 sm:p-7">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Cabeçalho + filtros */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#1E3A8A]">Receita</h1>
              {data?.homologacaoAtiva && (
                <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Dados de Homologação (Sandbox)
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500">
              Acompanhamento de mensalidades e fluxo de caixa real da BaseSys conciliado com o Asaas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
              {(
                [
                  { id: "todos", label: "Todos" },
                  { id: "nexaerp", label: "NexaERP" },
                  { id: "tramite", label: "Trâmite" },
                ] as const
              ).map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => setSistema(prod.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    sistema === prod.id
                      ? "bg-[#1E2039] text-white"
                      : "text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {prod.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 shadow-sm">
              <CalendarIcon className="h-4 w-4 text-gray-400" />
              <select
                aria-label="Filtrar período financeiro"
                value={periodo}
                onChange={(e) => setPeriodo(e.target.value as AnalyticsPeriodo)}
                className="bg-transparent text-xs font-medium text-gray-700 focus:outline-none cursor-pointer"
              >
                {PERIODOS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void carregarDados()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
            >
              <ArrowPathIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {/* 4 KPI Cards Coloridos */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.titulo}
                className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${card.gradient} p-5 text-white shadow-md transition-shadow hover:shadow-lg`}
              >
                <div className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
                  <Icon className="h-5 w-5" />
                </div>
                <p className="pr-10 text-xs font-medium text-white/90">{card.titulo}</p>
                <p className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">{card.valor}</p>
                <p className="mt-3 text-[11px] font-medium text-white/85">{card.subtitulo}</p>
              </div>
            );
          })}
        </div>

        {/* Evolução Receita x Custos + Saúde Financeira */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm lg:col-span-2">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-base font-bold text-[#1E3A8A]">
                  Evolução de Receita e Custos
                </CardTitle>
                <CardDescription className="text-xs text-gray-500">
                  Pagamentos confirmados e estornos reais agrupados por competência
                </CardDescription>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">
                <CalendarIcon className="h-3.5 w-3.5" />
                {periodoLabel}
              </span>
            </CardHeader>
            <CardContent>
              {evolucaoData.length > 0 ? (
                <ChartContainer config={evolucaoConfig} className="h-[260px] w-full">
                  <AreaChart
                    accessibilityLayer
                    data={evolucaoData}
                    margin={{ left: 8, right: 12, top: 12 }}
                  >
                    <defs>
                      <linearGradient id="fillReceita" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4C1D95" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="#4C1D95" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} className="text-xs" />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={76}
                      className="text-xs"
                      tickFormatter={(value) => formatCurrency(Number(value))}
                    />
                    <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                    <Area
                      dataKey="custos"
                      type="monotone"
                      fill="none"
                      stroke="#EF4444"
                      strokeWidth={2}
                      strokeOpacity={0.8}
                    />
                    <Area
                      dataKey="receita"
                      type="monotone"
                      fill="url(#fillReceita)"
                      stroke="#4C1D95"
                      strokeWidth={2.5}
                    />
                  </AreaChart>
                </ChartContainer>
              ) : (
                <div className="flex h-[260px] items-center justify-center text-sm text-gray-400">
                  Nenhuma fatura registrada para gerar evolução no período.
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-gray-600">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#4C1D95]" />
                  Receita Confirmada ({formatCurrency(receitaConfirmada)})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                  Custos / Estornos ({formatCurrency(custosRegistrados)})
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-bold text-[#1E3A8A]">Saúde Financeira</CardTitle>
              <CardDescription className="text-xs text-gray-500">
                Faturas canceladas no período: {formatCurrency(rec?.canceladoValor ?? 0)} ({rec?.canceladoCount ?? 0})
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {saudeFinanceira.map((item) => (
                <div key={item.titulo}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-gray-800">{item.titulo}</span>
                    <span className="text-xs font-medium text-emerald-600">{item.destaque}</span>
                  </div>
                  <ProgressBar value={item.progresso} color={item.cor} />
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-gray-400">{item.descricao}</span>
                    <span className="text-xs font-bold text-gray-900">{item.valor}</span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Últimas Mensalidades */}
        <Card className="rounded-2xl border-gray-100 bg-white shadow-sm overflow-hidden">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
            <div>
              <CardTitle className="text-base font-bold text-[#1E3A8A]">Últimas Mensalidades</CardTitle>
              <CardDescription className="text-xs text-gray-500">
                Cobranças deduplicadas com distinção entre Pago, Pendente, Vencido, Cancelado e Estornado
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_FILTROS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFiltro(f.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                    statusFiltro === f.id
                      ? "bg-[#1E2039] text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="border-y border-gray-100 bg-gray-50/70 text-left text-xs font-semibold text-gray-500">
                  <th className="px-6 py-3">Empresa</th>
                  <th className="px-6 py-3">Plano</th>
                  <th className="px-6 py-3">Vencimento</th>
                  <th className="px-6 py-3">Valor</th>
                  <th className="px-6 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {mensalidadesVisiveis.map((item, idx) => (
                  <tr key={item.id} className={idx % 2 === 1 ? "bg-[#F8FAFC]" : "bg-white"}>
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: AVATAR_COLORS[idx % AVATAR_COLORS.length] }}
                        >
                          {item.empresaNome.charAt(0).toUpperCase() || "C"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-gray-800">{item.empresaNome}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                item.sistema === "tramite"
                                  ? "bg-purple-50 text-purple-700"
                                  : "bg-blue-50 text-blue-700"
                              }`}
                            >
                              {item.sistema === "tramite" ? "Trâmite" : "NexaERP"}
                            </span>
                            {item.homologacao && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Homologação
                              </span>
                            )}
                          </div>
                          {(item.asaasSubscriptionId || item.asaasPaymentId) && (
                            <p className="text-[11px] text-gray-400">
                              {item.asaasSubscriptionId ? `${item.asaasSubscriptionId} · ` : ""}
                              {item.asaasPaymentId || ""}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-3.5 text-gray-600">
                      <p className="font-medium text-gray-800">{item.planoNome}</p>
                      {item.cicloCobranca && (
                        <p className="text-[11px] capitalize text-gray-400">{item.cicloCobranca}</p>
                      )}
                    </td>
                    <td className="px-6 py-3.5 text-gray-600">
                      {formatDateFortaleza(item.vencimento)}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-gray-900">
                      {formatCurrency(item.valor)}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge status={item.status} statusFinanceiro={item.statusFinanceiro} />
                    </td>
                  </tr>
                ))}
                {mensalidadesVisiveis.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-sm text-gray-400">
                      Nenhuma mensalidade encontrada para o filtro selecionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Receita;
