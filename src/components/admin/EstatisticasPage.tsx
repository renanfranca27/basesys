import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
  CartesianGrid,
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
  ShieldCheckIcon,
  Cog6ToothIcon,
  CreditCardIcon,
  UserPlusIcon,
  CurrencyDollarIcon,
  UsersIcon,
  ArrowTrendingUpIcon,
  ExclamationTriangleIcon,
  CalendarIcon,
  ArrowPathIcon,
} from "@heroicons/react/24/outline";
import {
  basesysApi,
  type AdminUser,
} from "../../services/basesysApi";
import { subscribeCatalogoPlanosAtualizado } from "../../lib/planosSync";
import { getUser, type AdminPlataformaNivel } from "../../lib/nexaerpAdminAdapter";
import {
  computeClientSideAnalytics,
  formatCurrency,
  getAdminCapabilities,
  type AnalyticsDashboardData,
  type AnalyticsPeriodo,
  type AnalyticsSistema,
} from "../../lib/admin-data";
import type { AdminSecao } from "./AdminLayout";

const PERIODOS: Array<{ id: AnalyticsPeriodo; label: string }> = [
  { id: "mes_atual", label: "Mês atual" },
  { id: "30d", label: "30 dias" },
  { id: "6m", label: "6 meses" },
  { id: "12m", label: "12 meses" },
  { id: "todos", label: "Todo período" },
];

const crescimentoConfig = {
  acumulados: {
    label: "Total acumulado",
    color: "#3b82f6",
  },
  ativos: {
    label: "Assinantes ativos",
    color: "#0ea5e9",
  },
} satisfies ChartConfig;

const movMrrConfig = {
  novasAssinaturas: {
    label: "Novas assinaturas",
    color: "#22c55e",
  },
  cancelamentos: {
    label: "Cancelamentos",
    color: "#ef4444",
  },
} satisfies ChartConfig;

const planosConfig = {
  quantidade: {
    label: "Clientes",
  },
} satisfies ChartConfig;

const PLANOS_PALETTE = ["#A855F7", "#3B82F6", "#06B6D4", "#F59E0B", "#10B981", "#6366F1"];

interface EstatisticasProps {
  nivel?: AdminPlataformaNivel | null;
  onNavigate?: (
    secao: AdminSecao,
    opts?: { configSecao?: "geral" | "planos" | "integracoes"; licencasStatus?: string },
  ) => void;
}

const Estatisticas = ({ nivel, onNavigate }: EstatisticasProps) => {
  const [periodo, setPeriodo] = useState<AnalyticsPeriodo>("6m");
  const [sistema, setSistema] = useState<AnalyticsSistema>("todos");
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
      try {
        const res = await basesysApi.getAnalytics({ periodo, sistema });
        if (res && res.estatisticas) {
          setData(res as AnalyticsDashboardData);
          return;
        }
      } catch (err: any) {
        // Fallback seguro caso o servidor em memória ainda não tenha /analytics
        const msg = String(err?.message || "");
        if (!/404|não encontrada/i.test(msg)) {
          throw err;
        }
      }

      const [empRes, assRes, fatRes, audRes] = await Promise.allSettled([
        basesysApi.getEmpresasAcessos(),
        canViewFinanceiro ? basesysApi.getAssinaturas() : Promise.resolve({ assinaturas: [] }),
        canViewFinanceiro ? basesysApi.getFaturas() : Promise.resolve({ faturas: [] }),
        basesysApi.getAuditoria(),
      ]);

      const empresas =
        empRes.status === "fulfilled" && Array.isArray(empRes.value?.empresas)
          ? empRes.value.empresas
          : [];
      const assinaturas =
        assRes.status === "fulfilled" && Array.isArray(assRes.value?.assinaturas)
          ? assRes.value.assinaturas
          : [];
      const faturas =
        fatRes.status === "fulfilled" && Array.isArray(fatRes.value?.faturas)
          ? fatRes.value.faturas
          : [];
      const auditoria =
        audRes.status === "fulfilled" && Array.isArray(audRes.value?.auditoria)
          ? audRes.value.auditoria
          : [];

      if (empRes.status === "rejected") {
        setErrorMsg(empRes.reason?.message || "Erro ao carregar dados de estatísticas.");
      }

      setData(
        computeClientSideAnalytics({
          periodo,
          sistema,
          empresas,
          assinaturas,
          faturas,
          auditoria,
          canViewFinanceiro,
        }),
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Falha ao carregar estatísticas da BaseSys.");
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

  const est = data?.estatisticas;
  const totalCadastrados = est?.totalCadastrados ?? 0;
  const assinantesAtivos = est?.assinantesAtivos ?? 0;
  const mrr = est?.mrr ?? 0;
  const ticketMedio = est?.ticketMedio ?? 0;
  const solicitacoesPendentes = est?.solicitacoesPendentes ?? 0;
  const novasNoPeriodo = est?.novasNoPeriodo ?? 0;
  const cancelamentosNoPeriodo = est?.cancelamentosNoPeriodo ?? 0;

  const crescimentoData = est?.crescimentoAssinantes ?? [];
  const movMrrData = est?.movimentacaoMrr ?? [];
  const planosData = (est?.clientesPorPlano ?? []).map((p, idx) => ({
    ...p,
    fill: PLANOS_PALETTE[idx % PLANOS_PALETTE.length],
  }));

  const periodoLabel = PERIODOS.find((p) => p.id === periodo)?.label || "6 meses";

  const kpiCards = [
    {
      titulo: "MRR (Receita Mensal)",
      valor: formatCurrency(mrr),
      icon: CurrencyDollarIcon,
      gradient: "from-[#F59E0B] to-[#F97316]",
      subtitulo: `${assinantesAtivos} assinatura(s) ativa(s)`,
    },
    {
      titulo: "Assinantes Ativos",
      valor: String(assinantesAtivos),
      icon: UsersIcon,
      gradient: "from-[#D946EF] to-[#C026D3]",
      subtitulo: `de ${totalCadastrados} empresa(s) cadastrada(s)`,
    },
    {
      titulo: "Ticket Médio",
      valor: formatCurrency(ticketMedio),
      icon: ArrowTrendingUpIcon,
      gradient: "from-[#6366F1] to-[#4F46E5]",
      subtitulo: "Média mensal real por assinatura ativa",
    },
    {
      titulo: "Solicitações Pendentes",
      valor: String(solicitacoesPendentes),
      icon: ExclamationTriangleIcon,
      gradient: "from-[#0EA5E9] to-[#0284C7]",
      subtitulo: "Pendentes de confirmação / aprovação",
    },
  ];

  const acessoRapido = [
    {
      titulo: "Gerenciar Licenças",
      descricao: "Aprovar ou suspender empresas",
      icon: ShieldCheckIcon,
      onClick: () => onNavigate?.("licencas"),
    },
    {
      titulo: "Configurar Planos",
      descricao: "Alterar preços e recursos",
      icon: Cog6ToothIcon,
      onClick: () => onNavigate?.("gear", { configSecao: "planos" }),
    },
    {
      titulo: "Financeiro",
      descricao: "Ver inadimplência e receita",
      icon: CreditCardIcon,
      onClick: () => onNavigate?.("receitas"),
    },
    {
      titulo: "Aprovar Cadastros",
      descricao: "Ver fila de solicitações",
      icon: UserPlusIcon,
      onClick: () => onNavigate?.("licencas", { licencasStatus: "pendente" }),
    },
  ];

  return (
    <div className="min-h-screen bg-[#F6F8FB] p-5 sm:p-7">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Cabeçalho + filtros */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#1E3A8A]">Estatísticas</h1>
              {data?.homologacaoAtiva && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Dados de Homologação (Sandbox)
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500">
              Visão real de assinantes, planos e movimentação de MRR da BaseSys (Horário de Fortaleza).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filtro de Produto */}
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

            {/* Filtro de Período */}
            <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 shadow-sm">
              <CalendarIcon className="h-4 w-4 text-gray-400" />
              <select
                aria-label="Filtrar período das estatísticas"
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

        {/* Linha 2: Crescimento de Assinantes + Clientes por Plano */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm lg:col-span-2">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-base font-bold text-[#1E3A8A]">
                  Crescimento de Assinantes
                </CardTitle>
                <CardDescription className="text-xs text-gray-500">
                  Evolução acumulada e ativos com base nos cadastros reais da BaseSys
                </CardDescription>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">
                <CalendarIcon className="h-3.5 w-3.5" />
                {periodoLabel}
              </span>
            </CardHeader>
            <CardContent>
              <div className="mb-3 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-gray-900">{totalCadastrados}</span>
                <span className="text-xs text-gray-500">Total cadastrado</span>
              </div>
              {crescimentoData.length > 0 ? (
                <ChartContainer config={crescimentoConfig} className="h-[250px] w-full">
                  <AreaChart
                    accessibilityLayer
                    data={crescimentoData}
                    margin={{ left: 4, right: 12, top: 8 }}
                  >
                    <defs>
                      <linearGradient id="fillAcumulados" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      className="text-xs"
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                      width={32}
                      className="text-xs"
                    />
                    <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                    <Area
                      dataKey="acumulados"
                      type="monotone"
                      fill="url(#fillAcumulados)"
                      stroke="#3b82f6"
                      strokeWidth={2.5}
                    />
                    <Area
                      dataKey="ativos"
                      type="monotone"
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                    />
                  </AreaChart>
                </ChartContainer>
              ) : (
                <div className="flex h-[250px] items-center justify-center text-sm text-gray-400">
                  Sem registros históricos suficientes para o período selecionado.
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-bold text-[#1E3A8A]">
                Clientes por Plano
              </CardTitle>
              <CardDescription className="text-xs text-gray-500">
                Somente assinaturas recorrentes ativas · NexaERP e Trâmite separados
              </CardDescription>
            </CardHeader>
            <CardContent>
              {planosData.length > 0 ? (
                <>
                  <div className="relative">
                    <ChartContainer config={planosConfig} className="h-[200px] w-full">
                      <RadialBarChart
                        data={planosData}
                        innerRadius="38%"
                        outerRadius="98%"
                        barSize={10}
                        startAngle={90}
                        endAngle={-270}
                      >
                        <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                        <RadialBar
                          background={{ fill: "#f1f5f9" }}
                          dataKey="quantidade"
                          cornerRadius={6}
                        />
                      </RadialBarChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold text-gray-900">
                        {planosData.reduce((s, p) => s + p.quantidade, 0)}
                      </span>
                      <span className="text-[10px] font-medium text-gray-400">assinaturas</span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {planosData.map((plano) => (
                      <div key={plano.label} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: plano.fill }}
                          />
                          <span className="truncate font-medium text-gray-700">{plano.label}</span>
                        </div>
                        <span className="shrink-0 font-semibold text-gray-900">
                          {plano.percentual}% ({plano.quantidade})
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex h-[250px] items-center justify-center text-center text-xs text-gray-400">
                  Nenhuma assinatura ativa ou pendente registrada para este filtro.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Linha 3: Movimentação de MRR + Acesso Rápido */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm lg:col-span-2">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-base font-bold text-[#1E3A8A]">
                  Movimentação de MRR
                </CardTitle>
                <CardDescription className="text-xs text-gray-500">
                  Novas assinaturas ({novasNoPeriodo}) e cancelamentos ({cancelamentosNoPeriodo}) no período
                </CardDescription>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">
                <CalendarIcon className="h-3.5 w-3.5" />
                {periodoLabel}
              </span>
            </CardHeader>
            <CardContent>
              {movMrrData.length > 0 ? (
                <ChartContainer config={movMrrConfig} className="h-[250px] w-full">
                  <BarChart accessibilityLayer data={movMrrData} barGap={6}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      className="text-xs"
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                      width={32}
                      className="text-xs"
                    />
                    <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
                    <Bar
                      dataKey="novasAssinaturas"
                      fill="#22c55e"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="cancelamentos"
                      fill="#ef4444"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={18}
                    />
                  </BarChart>
                </ChartContainer>
              ) : (
                <div className="flex h-[250px] items-center justify-center text-sm text-gray-400">
                  Sem movimentações registradas no período.
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-gray-600">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
                  Novas assinaturas ({novasNoPeriodo})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#ef4444]" />
                  Cancelamentos ({cancelamentosNoPeriodo})
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-gray-100 bg-white shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-bold text-[#1E3A8A]">Acesso Rápido</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {acessoRapido.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.titulo}
                    type="button"
                    onClick={item.onClick}
                    className="flex w-full items-center gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3 text-left transition hover:border-blue-200 hover:bg-blue-50/60 cursor-pointer"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1592E6] text-white shadow-sm">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1592E6]">{item.titulo}</p>
                      <p className="truncate text-xs text-gray-500">{item.descricao}</p>
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default Estatisticas;
