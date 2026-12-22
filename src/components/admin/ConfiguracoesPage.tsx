import React, { useState, useEffect, useCallback } from "react";
import { basesysApi } from "../../services/basesysApi";
import { calcularValorAnual } from "../../lib/planosSync";
import {
  api,
  type AdminConfigFinanceiroV2,
  type ModuloCatalogoV2,
  type PlanoAdminV2,
  type SegmentoCodigoV2,
} from "../../lib/nexaerpAdminAdapter";
import { getUser, isPlatformAdmin, type AdminPlataformaNivel } from "../../lib/nexaerpAdminAdapter";
import {
  formatCurrency,
  getAdminCapabilities,
  mapAdminNivelLabel,
  sanitizeAdminConfigPayloadV2,
} from "../../lib/admin-data";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import {
  GlobeAltIcon,
  Square3Stack3DIcon,
  CreditCardIcon,
  CurrencyDollarIcon,
  PuzzlePieceIcon,
  WrenchScrewdriverIcon,
  DevicePhoneMobileIcon,
  CheckIcon,
  TrashIcon,
  PlusIcon,
  LockClosedIcon,
  LinkIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  BuildingStorefrontIcon,
  SparklesIcon,
  BookmarkSquareIcon,
  PencilSquareIcon,
} from "@heroicons/react/24/outline";

const Toggle = ({
  checked,
  onChange,
  onColor = "#22c55e",
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  onColor?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onChange}
    className="w-11 h-6 rounded-full relative transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
    style={{ backgroundColor: checked ? onColor : "#cbd5e1" }}
  >
    <span
      className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all"
      style={{ left: checked ? "22px" : "2px" }}
    />
  </button>
);

const LabeledInput = ({
  label,
  placeholder,
  value,
  onChange,
  helper,
  type = "text",
}: {
  label: string;
  placeholder?: string;
  value?: string;
  onChange?: (v: string) => void;
  helper?: string;
  type?: string;
}) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
    <input
      type={type}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
      className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
    />
    {helper && <p className="text-xs text-gray-400 mt-1.5">{helper}</p>}
  </div>
);

const NumberField = ({
  label,
  value,
  suffix,
  onChange,
}: {
  label: string;
  value: string;
  suffix?: string;
  onChange: (v: string) => void;
}) => {
  const step = (dir: 1 | -1) => {
    const num = parseFloat(value.replace(",", ".")) || 0;
    const next = Math.max(0, num + dir);
    onChange(next.toFixed(value.includes(",") ? 2 : 0).replace(".", ","));
  };
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-500 mb-1.5 tracking-wide">
        {label}
      </label>
      <div className="flex items-center border border-gray-200 rounded-md overflow-hidden">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2 text-sm text-gray-800 focus:outline-none"
        />
        {suffix && <span className="text-xs text-gray-400 pr-2">{suffix}</span>}
        <div className="flex flex-col border-l border-gray-200">
          <button
            type="button"
            onClick={() => step(1)}
            className="px-1.5 hover:bg-gray-50 cursor-pointer"
          >
            <ChevronUpIcon className="w-3 h-3 text-gray-400" />
          </button>
          <button
            type="button"
            onClick={() => step(-1)}
            className="px-1.5 hover:bg-gray-50 border-t border-gray-200 cursor-pointer"
          >
            <ChevronDownIcon className="w-3 h-3 text-gray-400" />
          </button>
        </div>
      </div>
    </div>
  );
};

const secoes = [
  { id: "geral", titulo: "Geral", subtitulo: "Informações básicas", icon: GlobeAltIcon },
  {
    id: "modulos",
    titulo: "Segmentos",
    subtitulo: "Segmentos e módulos",
    icon: Square3Stack3DIcon,
  },
  { id: "planos", titulo: "Planos", subtitulo: "Preços e recursos", icon: CreditCardIcon },
  {
    id: "financeiro",
    titulo: "Financeiro",
    subtitulo: "Regras de cobrança",
    icon: CurrencyDollarIcon,
  },
  {
    id: "integracoes",
    titulo: "Integrações",
    subtitulo: "Gateways de pagamento",
    icon: PuzzlePieceIcon,
  },
] as const;

type SecaoId = (typeof secoes)[number]["id"];

const SEGMENTOS_CATALOGO: Array<{
  id: SegmentoCodigoV2;
  titulo: string;
  descricao: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  cor: string;
}> = [
  {
    id: "lojas",
    titulo: "Lojas e Varejo",
    descricao: "Gestão de produtos, estoque e vendas no varejo.",
    icon: ShoppingBagIcon,
    cor: "#22c55e",
  },
  {
    id: "mercados",
    titulo: "Mercados e Padarias",
    descricao: "Controle de balança, validade e reposição de itens.",
    icon: ShoppingCartIcon,
    cor: "#f97316",
  },
  {
    id: "bares",
    titulo: "Bares e Restaurantes",
    descricao: "Comandas, mesas e integração com delivery.",
    icon: BuildingStorefrontIcon,
    cor: "#a855f7",
  },
  {
    id: "saloes",
    titulo: "Salões e Barbearias",
    descricao: "Agenda de horários e controle de comissões.",
    icon: SparklesIcon,
    cor: "#3b82f6",
  },
];

const ASAAS_WEBHOOK_PATH = "https://basesys-api.shardweb.app/api/basesys-admin/webhooks/asaas";

type SegmentoState = Record<SegmentoCodigoV2, { disponivel: boolean; manutencao: boolean }>;

type ProdutoPlanoId = "nexaerp" | "tramite";

const PRODUTOS_PLANOS: Array<{ id: ProdutoPlanoId; nome: string; subtitulo: string }> = [
  { id: "nexaerp", nome: "NexaERP", subtitulo: "Varejo, Mercados, Bares e Salões" },
  { id: "tramite", nome: "Trâmite", subtitulo: "Gestão Jurídica e Escritórios" },
];

const LIMITES_CAMPOS_POR_PRODUTO: Record<
  ProdutoPlanoId,
  Array<{ key: string; label: string; placeholder: string; suffix?: string }>
> = {
  nexaerp: [
    { key: "max_notas_mes", label: "Máx. Notas/mês", placeholder: "Ex: 500" },
    { key: "max_lojas", label: "Máx. Lojas/Filiais", placeholder: "Ex: 3" },
    { key: "max_produtos", label: "Máx. Produtos", placeholder: "Ex: 5000" },
  ],
  tramite: [
    { key: "max_processos", label: "Máx. Processos", placeholder: "Ex: 200" },
    { key: "max_clientes", label: "Máx. Clientes", placeholder: "Ex: 500" },
    { key: "armazenamento_gb", label: "Armazenamento (GB)", placeholder: "Ex: 20", suffix: "GB" },
  ],
};

type PlanoItem = {
  id: string;
  sistema: ProdutoPlanoId;
  codigo: string;
  nome: string;
  descricao: string;
  precoMensal: number;
  precoAnual: number | null;
  ordem: number;
  maxUsuarios: number | null;
  limites: Record<string, any>;
  ativo: boolean;
  destaque: boolean;
  recursos: string[];
  moduloIds: string[];
  moduloNomes: string[];
};

const parsePlanoAdminToItem = (p: PlanoAdminV2, fallbackSistema: ProdutoPlanoId = "nexaerp"): PlanoItem => {
  const recursos =
    typeof p.recursos === "string"
      ? String(p.recursos)
          .split(/[,•\n]/)
          .map((r: string) => r.trim())
          .filter(Boolean)
      : Array.isArray(p.recursos)
        ? (p.recursos as string[])
        : [];

  const moduloIds = (p.plano_modulo || [])
    .map((pm: any) => pm.modulo_id || pm.modulo?.id || "")
    .filter(Boolean);
  const moduloNomes = (p.plano_modulo || [])
    .map((pm: any) => pm.modulo?.nome || pm.modulo?.slug || "")
    .filter(Boolean);

  const sistemaRaw = String(p.sistema || fallbackSistema).toLowerCase();
  const sistema: ProdutoPlanoId = sistemaRaw === "tramite" ? "tramite" : "nexaerp";
  const valorAnualRaw = p.valor_anual ?? p.preco_anual;
  const precoAnual =
    valorAnualRaw !== null && valorAnualRaw !== undefined && String(valorAnualRaw) !== ""
      ? Number(valorAnualRaw)
      : null;

  return {
    id: p.id,
    sistema,
    codigo: p.codigo,
    nome: p.nome,
    descricao: p.descricao ? String(p.descricao) : "",
    precoMensal: Number(p.valor_mensal ?? p.preco_mensal ?? 0),
    precoAnual: precoAnual !== null && Number.isFinite(precoAnual) ? precoAnual : null,
    ordem: Number(p.ordem ?? 0) || 0,
    maxUsuarios: p.max_usuarios ?? null,
    limites: p.limites && typeof p.limites === "object" && !Array.isArray(p.limites) ? p.limites : {},
    ativo: Boolean(p.ativo),
    destaque: Boolean(p.destaque),
    recursos,
    moduloIds,
    moduloNomes,
  };
};

const formatLimitesBadges = (sistema: ProdutoPlanoId, limites: Record<string, any>): string[] => {
  const campos = LIMITES_CAMPOS_POR_PRODUTO[sistema] || [];
  const badges: string[] = [];
  for (const c of campos) {
    const val = limites?.[c.key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      const labelCurto = c.label.replace(/^Máx\.\s*/i, "");
      badges.push(c.suffix ? `${val} ${c.suffix}` : `${val} ${labelCurto}`);
    }
  }
  return badges;
};

const buildLimitesPayload = (
  sistema: ProdutoPlanoId,
  draft: Record<string, string>,
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const campo of LIMITES_CAMPOS_POR_PRODUTO[sistema]) {
    const raw = (draft[campo.key] || "").trim().replace(",", ".");
    if (!raw) continue;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      throw new Error(`Valor inválido para ${campo.label}.`);
    }
    out[campo.key] = num;
  }
  return out;
};

const ConfiguracoesSistema = ({
  nivel,
  initialSecao,
}: {
  nivel?: AdminPlataformaNivel | null;
  initialSecao?: SecaoId;
}) => {
  const [secaoAtiva, setSecaoAtiva] = useState<SecaoId>(initialSecao || "geral");

  useEffect(() => {
    if (initialSecao) setSecaoAtiva(initialSecao);
  }, [initialSecao]);
  const [salvoSucesso, setSalvoSucesso] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [adminNivel, setAdminNivel] = useState<AdminPlataformaNivel | null>(nivel ?? null);

  useEffect(() => {
    if (nivel) {
      setAdminNivel(nivel);
      return;
    }
    const current = getUser();
    if (isPlatformAdmin(current)) {
      setAdminNivel(current.nivel);
      return;
    }
    let mounted = true;
    api.auth
      .me()
      .then((profile) => {
        if (mounted && isPlatformAdmin(profile)) {
          setAdminNivel(profile.nivel);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const caps = getAdminCapabilities(adminNivel);
  const canEditConfig = caps.canManageConfiguracoes;
  const canEditPlanos = caps.canManagePlanos;

  // Geral
  const [email, setEmail] = useState<string>("suporte@nexaerp.com.br");
  const [manutencaoGlobal, setManutencaoGlobal] = useState<boolean>(false);
  const [whatsappNotif, setWhatsappNotif] = useState<boolean>(true);

  // Segmentos
  const [segmentos, setSegmentos] = useState<SegmentoState>({
    lojas: { disponivel: true, manutencao: false },
    mercados: { disponivel: true, manutencao: false },
    bares: { disponivel: true, manutencao: false },
    saloes: { disponivel: true, manutencao: false },
  });

  // Planos & Catálogo de Módulos (separados por produto dentro de Configurações > Planos)
  const [produtoPlanos, setProdutoPlanos] = useState<ProdutoPlanoId>("nexaerp");
  const [planos, setPlanos] = useState<PlanoItem[]>([]);
  const [precoDrafts, setPrecoDrafts] = useState<Record<string, string>>({});
  const [planosCarregando, setPlanosCarregando] = useState(false);
  const [modulosCatalogo, setModulosCatalogo] = useState<ModuloCatalogoV2[]>([]);

  // Modal de criar plano
  const [mostrarModalPlano, setMostrarModalPlano] = useState(false);
  const [novoPlanoNome, setNovoPlanoNome] = useState("");
  const [novoPlanoDescricao, setNovoPlanoDescricao] = useState("");
  const [novoPlanoPreco, setNovoPlanoPreco] = useState("");
  const [novoPlanoPrecoAnual, setNovoPlanoPrecoAnual] = useState("");
  const [novoPlanoOrdem, setNovoPlanoOrdem] = useState("0");
  const [novoPlanoMaxUsuarios, setNovoPlanoMaxUsuarios] = useState("");
  const [novoPlanoLimites, setNovoPlanoLimites] = useState<Record<string, string>>({});
  const [novoPlanoPopular, setNovoPlanoPopular] = useState(false);
  const [novoPlanoRecursos, setNovoPlanoRecursos] = useState("");
  const [novoPlanoModuloIds, setNovoPlanoModuloIds] = useState<string[]>([]);

  // Modal de editar plano
  const [modalEditarPlano, setModalEditarPlano] = useState<PlanoItem | null>(null);
  const [editPlanoNome, setEditPlanoNome] = useState("");
  const [editPlanoDescricao, setEditPlanoDescricao] = useState("");
  const [editPlanoPreco, setEditPlanoPreco] = useState("");
  const [editPlanoPrecoAnual, setEditPlanoPrecoAnual] = useState("");
  const [editPlanoOrdem, setEditPlanoOrdem] = useState("0");
  const [editPlanoMaxUsuarios, setEditPlanoMaxUsuarios] = useState("");
  const [editPlanoLimites, setEditPlanoLimites] = useState<Record<string, string>>({});
  const [editPlanoAtivo, setEditPlanoAtivo] = useState(true);
  const [editPlanoPopular, setEditPlanoPopular] = useState(false);
  const [editPlanoRecursos, setEditPlanoRecursos] = useState("");
  const [editPlanoModuloIds, setEditPlanoModuloIds] = useState<string[]>([]);

  // Modal de adicionar recurso
  const [modalRecurso, setModalRecurso] = useState<{
    plano: PlanoItem;
  } | null>(null);
  const [novoRecursoTexto, setNovoRecursoTexto] = useState("");

  // Financeiro
  const [financeiro, setFinanceiro] = useState<AdminConfigFinanceiroV2>({
    multaAtraso: "2,00",
    jurosMora: "1,00",
    avisarDepois: "1",
    descontoAntecipacao: "2,00",
    avisarAntes: "5",
    reenvioCobranca: "5",
    diasBloqueio: "5",
  });
  const [ativarLembretes, setAtivarLembretes] = useState<boolean>(true);

  // Integrações (exclusivo Asaas na BaseSys — gestão restrita ao SuperAdmin)
  const isSuperAdmin = (nivel ?? adminNivel) === "superadmin";
  const [gatewayAba, setGatewayAba] = useState<"asaas" | "mercadopago" | "stripe">("asaas");
  const [walletIdAsaas, setWalletIdAsaas] = useState<string>("");
  const [sandboxAtivo, setSandboxAtivo] = useState<boolean>(true);
  const [sandboxSalvoCred, setSandboxSalvoCred] = useState<boolean | null>(null);
  const [apiKeyConfigurada, setApiKeyConfigurada] = useState<boolean>(false);
  const [apiKeyMascarada, setApiKeyMascarada] = useState<string | null>(null);
  const [webhookConfigurado, setWebhookConfigurado] = useState<boolean>(false);
  const [webhookMascarado, setWebhookMascarado] = useState<string | null>(null);
  const [origemCredenciais, setOrigemCredenciais] = useState<string>("nao_configurada");
  const [atualizadoEmCred, setAtualizadoEmCred] = useState<string | null>(null);
  const [novaApiKeyAsaas, setNovaApiKeyAsaas] = useState<string>("");
  const [novoWebhookToken, setNovoWebhookToken] = useState<string>("");
  const [salvandoAsaas, setSalvandoAsaas] = useState<boolean>(false);
  const [validacaoGateway, setValidacaoGateway] = useState<{
    valido?: boolean;
    erro?: string;
    mensagem?: string;
    conta?: { saldo?: number };
  } | null>(null);
  const [testandoGateway, setTestandoGateway] = useState<boolean>(false);
  const [feedbackMensagem, setFeedbackMensagem] = useState<string>("");

  const carregarPlanosProduto = useCallback(async (sistema: ProdutoPlanoId) => {
    setPlanosCarregando(true);
    try {
      const [planosRes, modulosRes] = await Promise.allSettled([
        api.planos.listAdmin(sistema),
        api.modelos.listarCatalogo(sistema),
      ]);
      if (planosRes.status === "fulfilled" && Array.isArray(planosRes.value)) {
        const mapped = planosRes.value.map((p) => parsePlanoAdminToItem(p, sistema));
        setPlanos(mapped);
        const drafts: Record<string, string> = {};
        for (const p of mapped) {
          drafts[p.id] = p.precoMensal.toFixed(2).replace(".", ",");
        }
        setPrecoDrafts(drafts);
      } else if (planosRes.status === "rejected") {
        setErroSalvar(planosRes.reason?.message || `Erro ao carregar planos de ${sistema}.`);
      }
      if (modulosRes.status === "fulfilled" && Array.isArray(modulosRes.value)) {
        setModulosCatalogo(modulosRes.value);
      }
    } finally {
      setPlanosCarregando(false);
    }
  }, []);

  const carregarTudo = useCallback(async () => {
    setLoading(true);
    setErroSalvar(null);

    const [cfgRes] = await Promise.allSettled([
      api.admin.getConfiguracoes(),
    ]);

    const errs: string[] = [];
    let asaasCredLoaded = false;

    if (isSuperAdmin) {
      try {
        const asaasInfo = await basesysApi.getAsaasCredenciais();
        const isSandbox = asaasInfo.ambiente !== "producao";
        asaasCredLoaded = true;
        setSandboxAtivo(isSandbox);
        setSandboxSalvoCred(isSandbox);
        setApiKeyConfigurada(Boolean(asaasInfo.api_key_configurada));
        setApiKeyMascarada(asaasInfo.api_key_mascarada);
        setWebhookConfigurado(Boolean(asaasInfo.webhook_token_configurado));
        setWebhookMascarado(asaasInfo.webhook_token_mascarado);
        setOrigemCredenciais(asaasInfo.origem);
        setAtualizadoEmCred(asaasInfo.atualizado_em);
      } catch {
        /* mantém estado atual */
      }
    }

    if (cfgRes.status === "fulfilled" && cfgRes.value) {
      const cfg = cfgRes.value;
      if (cfg.geral) {
        if (cfg.geral.email) setEmail(cfg.geral.email);
        if (typeof cfg.geral.manutencaoGlobal === "boolean") {
          setManutencaoGlobal(cfg.geral.manutencaoGlobal);
        }
        if (typeof cfg.geral.whatsappNotif === "boolean") {
          setWhatsappNotif(cfg.geral.whatsappNotif);
        }
      }
      if (cfg.financeiro) {
        setFinanceiro((prev) => ({ ...prev, ...cfg.financeiro }));
      }
      if (typeof cfg.ativarLembretes === "boolean") {
        setAtivarLembretes(cfg.ativarLembretes);
      }
      if (cfg.segmentos) {
        setSegmentos((prev) => ({
          lojas: cfg.segmentos.lojas ?? prev.lojas,
          mercados: cfg.segmentos.mercados ?? prev.mercados,
          bares: cfg.segmentos.bares ?? prev.bares,
          saloes: cfg.segmentos.saloes ?? prev.saloes,
        }));
      }
      if (cfg.gateway_pagamento) {
        setWalletIdAsaas(String(cfg.gateway_pagamento.walletId || ""));
        if (!asaasCredLoaded) {
          setSandboxAtivo(Boolean(cfg.gateway_pagamento.sandbox));
          setApiKeyConfigurada(Boolean(cfg.gateway_pagamento.apiKeyConfigurada));
        }
      }
    } else if (cfgRes.status === "rejected") {
      errs.push(cfgRes.reason?.message || "Erro ao carregar configurações.");
    }

    if (errs.length > 0) {
      setErroSalvar(errs.join(" | "));
    }

    setLoading(false);
  }, [isSuperAdmin]);

  useEffect(() => {
    carregarTudo();
  }, [carregarTudo]);

  useEffect(() => {
    void carregarPlanosProduto(produtoPlanos);
  }, [produtoPlanos, carregarPlanosProduto]);

  const parsePriceInput = (raw: string): number => {
    const cleaned = raw
      .replace(/R\$/gi, "")
      .replace(/\s+/g, "")
      .replace(/\./g, "")
      .replace(",", ".");
    const parsed = Number.parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : NaN;
  };

  const handleCriarPlanoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite criar planos.");
      return;
    }
    setErroSalvar(null);

    if (!novoPlanoNome.trim() || !novoPlanoPreco.trim()) {
      setErroSalvar("Preencha o nome e o preço mensal do plano.");
      return;
    }

    const cleanPrice = parsePriceInput(novoPlanoPreco);
    if (Number.isNaN(cleanPrice) || cleanPrice < 0) {
      setErroSalvar("Preço mensal inválido.");
      return;
    }

    let cleanAnnualPrice: number | null = null;
    if (novoPlanoPrecoAnual.trim()) {
      const parsedAnnual = parsePriceInput(novoPlanoPrecoAnual);
      if (Number.isNaN(parsedAnnual) || parsedAnnual < 0) {
        setErroSalvar("Preço anual inválido.");
        return;
      }
      cleanAnnualPrice = parsedAnnual;
    }

    const ordemNum = novoPlanoOrdem.trim() ? Number.parseInt(novoPlanoOrdem.trim(), 10) : 0;
    if (!Number.isFinite(ordemNum)) {
      setErroSalvar("Ordem de exibição inválida.");
      return;
    }

    const recursosArray = novoPlanoRecursos
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);

    const maxUsersNum = novoPlanoMaxUsuarios.trim()
      ? Number.parseInt(novoPlanoMaxUsuarios.trim(), 10)
      : undefined;

    try {
      const limitesPayload = buildLimitesPayload(produtoPlanos, novoPlanoLimites);
      await api.planos.create({
        sistema: produtoPlanos,
        nome: novoPlanoNome.trim(),
        descricao: novoPlanoDescricao.trim() || null,
        precoMensal: cleanPrice,
        precoAnual: cleanAnnualPrice,
        ordem: ordemNum,
        recursos: recursosArray.join("\n"),
        ativo: true,
        destaque: novoPlanoPopular,
        limites: limitesPayload,
        ...(Number.isFinite(maxUsersNum) ? { maxUsuarios: maxUsersNum } : {}),
        ...(novoPlanoModuloIds.length > 0 ? { moduloIds: novoPlanoModuloIds } : {}),
      });

      await carregarPlanosProduto(produtoPlanos);

      setNovoPlanoNome("");
      setNovoPlanoDescricao("");
      setNovoPlanoPreco("");
      setNovoPlanoPrecoAnual("");
      setNovoPlanoOrdem("0");
      setNovoPlanoMaxUsuarios("");
      setNovoPlanoLimites({});
      setNovoPlanoPopular(false);
      setNovoPlanoRecursos("");
      setNovoPlanoModuloIds([]);
      setMostrarModalPlano(false);
      setSalvoSucesso(true);
    } catch (err: any) {
      setErroSalvar(err?.message || "Erro ao criar plano na BaseSys.");
    }
  };

  const handleAbrirModalEditarPlano = (plano: PlanoItem) => {
    setModalEditarPlano(plano);
    setEditPlanoNome(plano.nome);
    setEditPlanoDescricao(plano.descricao || "");
    setEditPlanoPreco(plano.precoMensal.toFixed(2).replace(".", ","));
    setEditPlanoPrecoAnual(
      calcularValorAnual(plano.precoMensal).toFixed(2).replace(".", ","),
    );
    setEditPlanoOrdem(String(plano.ordem ?? 0));
    setEditPlanoMaxUsuarios(plano.maxUsuarios ? String(plano.maxUsuarios) : "");
    const limDraft: Record<string, string> = {};
    for (const c of LIMITES_CAMPOS_POR_PRODUTO[plano.sistema]) {
      const val = plano.limites?.[c.key];
      limDraft[c.key] = val !== undefined && val !== null ? String(val) : "";
    }
    setEditPlanoLimites(limDraft);
    setEditPlanoAtivo(plano.ativo);
    setEditPlanoPopular(plano.destaque);
    setEditPlanoRecursos(plano.recursos.join("\n"));
    setEditPlanoModuloIds(plano.moduloIds);
  };

  const handleSalvarEditarPlano = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite editar planos.");
      return;
    }
    if (!modalEditarPlano || !editPlanoNome.trim() || !editPlanoPreco.trim()) return;
    setErroSalvar(null);

    const cleanPrice = parsePriceInput(editPlanoPreco);
    if (Number.isNaN(cleanPrice) || cleanPrice < 0) {
      setErroSalvar("Preço mensal inválido.");
      return;
    }

    let cleanAnnualPrice: number | null = null;
    if (editPlanoPrecoAnual.trim()) {
      const parsedAnnual = parsePriceInput(editPlanoPrecoAnual);
      if (Number.isNaN(parsedAnnual) || parsedAnnual < 0) {
        setErroSalvar("Preço anual inválido.");
        return;
      }
      cleanAnnualPrice = parsedAnnual;
    }

    const ordemNum = editPlanoOrdem.trim() ? Number.parseInt(editPlanoOrdem.trim(), 10) : 0;
    if (!Number.isFinite(ordemNum)) {
      setErroSalvar("Ordem de exibição inválida.");
      return;
    }

    const recursosArray = editPlanoRecursos
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);

    const maxUsersNum = editPlanoMaxUsuarios.trim()
      ? Number.parseInt(editPlanoMaxUsuarios.trim(), 10)
      : null;

    try {
      const limitesPayload = buildLimitesPayload(modalEditarPlano.sistema, editPlanoLimites);
      await api.planos.update(modalEditarPlano.id, {
        nome: editPlanoNome.trim(),
        descricao: editPlanoDescricao.trim() || null,
        precoMensal: cleanPrice,
        precoAnual: cleanAnnualPrice,
        ordem: ordemNum,
        recursos: recursosArray.join("\n"),
        ativo: editPlanoAtivo,
        destaque: editPlanoPopular,
        maxUsuarios: maxUsersNum,
        limites: limitesPayload,
        modulos_slugs: editPlanoModuloIds,
      });

      await carregarPlanosProduto(produtoPlanos);
      setModalEditarPlano(null);
      setSalvoSucesso(true);
    } catch (err: any) {
      setErroSalvar(err?.message || "Erro ao atualizar plano.");
    }
  };

  const handleAbrirModalRecurso = (plano: PlanoItem) => {
    setModalRecurso({ plano });
    setNovoRecursoTexto("");
  };

  const handleSalvarNovoRecurso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite alterar recursos de planos.");
      return;
    }
    if (!modalRecurso || !novoRecursoTexto.trim()) return;
    setErroSalvar(null);

    const novosRecursos = [...modalRecurso.plano.recursos, novoRecursoTexto.trim()];
    try {
      await api.planos.update(modalRecurso.plano.id, {
        recursos: novosRecursos.join("\n"),
      });
      await carregarPlanosProduto(produtoPlanos);
      setNovoRecursoTexto("");
      setModalRecurso(null);
      setSalvoSucesso(true);
    } catch (err: any) {
      setErroSalvar(err?.message || "Erro ao adicionar recurso ao plano.");
    }
  };

  const toggleDestaque = async (plano: PlanoItem) => {
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite alterar destaque de planos.");
      return;
    }
    setErroSalvar(null);
    try {
      await api.planos.update(plano.id, {
        destaque: !plano.destaque,
      });
      await carregarPlanosProduto(produtoPlanos);
    } catch (err: any) {
      setErroSalvar(
        err?.message || "Erro ao atualizar destaque do plano.",
      );
    }
  };

  const handleSalvarPrecoRapido = async (plano: PlanoItem, novoPreco: number) => {
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite alterar preços de planos.");
      return;
    }
    const safePrice = Math.max(0, Number(novoPreco.toFixed(2)));
    if (!Number.isFinite(safePrice)) {
      setErroSalvar("Preço mensal inválido.");
      return;
    }
    setPrecoDrafts((prev) => ({
      ...prev,
      [plano.id]: safePrice.toFixed(2).replace(".", ","),
    }));
    if (Math.abs(safePrice - plano.precoMensal) < 0.001) return;
    setErroSalvar(null);
    try {
      const updated = await api.planos.update(plano.id, {
        precoMensal: safePrice,
        recalcular_anual: true,
      });
      const novoAnual =
        updated?.preco_anual !== null && updated?.preco_anual !== undefined
          ? Number(updated.preco_anual)
          : calcularValorAnual(safePrice);
      setPlanos((prev) =>
        prev.map((p) =>
          p.id === plano.id ? { ...p, precoMensal: safePrice, precoAnual: novoAnual } : p,
        ),
      );
      setSalvoSucesso(true);
      setTimeout(() => setSalvoSucesso(false), 3000);
    } catch (err: any) {
      setPrecoDrafts((prev) => ({
        ...prev,
        [plano.id]: plano.precoMensal.toFixed(2).replace(".", ","),
      }));
      setErroSalvar(err?.message || "Erro ao atualizar preço do plano.");
    }
  };

  const handleDeletarPlano = async (planoId: string, planoNome: string) => {
    if (!canEditPlanos) {
      setErroSalvar("Seu nível de acesso não permite desativar planos.");
      return;
    }
    setErroSalvar(null);
    if (!confirm(`Deseja realmente desativar o plano "${planoNome}"?`)) return;

    try {
      await api.planos.delete(planoId);
      await carregarPlanosProduto(produtoPlanos);
      setSalvoSucesso(true);
    } catch (err: any) {
      setErroSalvar(err?.message || "Erro ao desativar plano.");
    }
  };

  const handleSalvarCredenciaisAsaas = async () => {
    if (!isSuperAdmin) {
      setErroSalvar("Apenas SuperAdmin pode cadastrar ou alterar credenciais Asaas.");
      return;
    }
    setSalvandoAsaas(true);
    setErroSalvar(null);
    setFeedbackMensagem("");
    try {
      const res = await basesysApi.saveAsaasCredenciais({
        ambiente: sandboxAtivo ? "sandbox" : "producao",
        ...(novaApiKeyAsaas.trim() ? { api_key: novaApiKeyAsaas.trim() } : {}),
        ...(novoWebhookToken.trim() ? { webhook_token: novoWebhookToken.trim() } : {}),
      });
      setSandboxSalvoCred(res.ambiente !== "producao");
      setApiKeyConfigurada(Boolean(res.api_key_configurada));
      setApiKeyMascarada(res.api_key_mascarada);
      setWebhookConfigurado(Boolean(res.webhook_token_configurado));
      setWebhookMascarado(res.webhook_token_mascarado);
      setOrigemCredenciais(res.origem);
      setAtualizadoEmCred(res.atualizado_em);
      setNovaApiKeyAsaas("");
      setNovoWebhookToken("");
      setFeedbackMensagem("Credenciais Asaas salvas com criptografia AES-256-GCM na BaseSys.");
    } catch (err: any) {
      setErroSalvar(err?.message || "Erro ao salvar credenciais Asaas.");
    } finally {
      setSalvandoAsaas(false);
    }
  };

  const handleTestarGateway = async () => {
    if (!isSuperAdmin) {
      setErroSalvar("Apenas SuperAdmin pode validar credenciais do gateway.");
      return;
    }
    setTestandoGateway(true);
    setFeedbackMensagem("");
    try {
      const chaveDigitada = novaApiKeyAsaas.trim();
      const res = await api.admin.testarGateway({
        gateway: "asaas",
        ...(chaveDigitada ? { api_key: chaveDigitada } : {}),
        sandbox: sandboxAtivo,
      });

      if (res?.resultado) {
        setValidacaoGateway(res.resultado);
      }
      setFeedbackMensagem(
        res?.resultado?.valido
          ? `Conexão Asaas validada (${res.resultado.ambiente === "producao" ? "Produção" : "Sandbox"}).`
          : res?.resultado?.erro || "Validação concluída.",
      );
    } catch (err: any) {
      setValidacaoGateway({ valido: false, erro: err?.message });
      setFeedbackMensagem(`Erro ao testar gateway Asaas: ${err?.message || "falha"}`);
    } finally {
      setTestandoGateway(false);
    }
  };

  const salvarAlteracoes = async () => {
    if (!canEditConfig) {
      setErroSalvar("Seu nível de acesso permite apenas visualização nesta seção.");
      return;
    }
    setErroSalvar(null);
    setSalvoSucesso(false);
    setSaving(true);

    try {
      const payload = sanitizeAdminConfigPayloadV2({
        geral: {
          email,
          manutencaoGlobal,
          whatsappNotif,
        },
        financeiro,
        ativarLembretes,
        segmentos,
        gateway_pagamento: {
          ativo: "asaas",
          sandbox: sandboxAtivo,
          walletId: walletIdAsaas.trim(),
        },
      });

      const res = await api.admin.salvarConfiguracoes(payload);

      const deveSalvarCredAsaas =
        secaoAtiva === "integracoes" &&
        isSuperAdmin &&
        (Boolean(novaApiKeyAsaas.trim()) ||
          Boolean(novoWebhookToken.trim()) ||
          (sandboxSalvoCred !== null && sandboxAtivo !== sandboxSalvoCred));

      if (deveSalvarCredAsaas) {
        const credRes = await basesysApi.saveAsaasCredenciais({
          ambiente: sandboxAtivo ? "sandbox" : "producao",
          ...(novaApiKeyAsaas.trim() ? { api_key: novaApiKeyAsaas.trim() } : {}),
          ...(novoWebhookToken.trim() ? { webhook_token: novoWebhookToken.trim() } : {}),
        });
        setSandboxSalvoCred(credRes.ambiente !== "producao");
        setApiKeyConfigurada(Boolean(credRes.api_key_configurada));
        setApiKeyMascarada(credRes.api_key_mascarada);
        setWebhookConfigurado(Boolean(credRes.webhook_token_configurado));
        setWebhookMascarado(credRes.webhook_token_mascarado);
        setOrigemCredenciais(credRes.origem);
        setAtualizadoEmCred(credRes.atualizado_em);
        setNovaApiKeyAsaas("");
        setNovoWebhookToken("");
        setFeedbackMensagem("Configurações e credenciais Asaas salvas com criptografia AES-256-GCM.");
      } else if (res?.message) {
        setFeedbackMensagem(res.message);
      }
      setSalvoSucesso(true);
      setTimeout(() => setSalvoSucesso(false), 4000);
    } catch (err: any) {
      setErroSalvar(err?.message || "Falha ao salvar configurações no Backend V2.");
    } finally {
      setSaving(false);
    }
  };

  const toggleModuloSelection = (
    id: string,
    selected: string[],
    setter: (next: string[]) => void,
  ) => {
    if (selected.includes(id)) {
      setter(selected.filter((x) => x !== id));
    } else {
      setter([...selected, id]);
    }
  };

  return (
    <>
      <div className="min-h-screen bg-gray-50 p-8">
        <div className="max-w-7xl mx-auto">
          {salvoSucesso && (
            <div className="mb-6 flex items-center justify-between rounded-lg bg-emerald-500 p-4 text-white shadow-lg transition-all">
              <div className="flex items-center gap-2">
                <CheckIcon className="w-5 h-5 font-bold" />
                <span className="font-semibold text-sm">
                  Operação salva no Backend V2 com sucesso!
                </span>
              </div>
            </div>
          )}

          {erroSalvar && (
            <div className="mb-6 flex items-center justify-between rounded-lg bg-red-600 p-4 text-white shadow-lg transition-all">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm">{erroSalvar}</span>
              </div>
              <button
                type="button"
                onClick={() => setErroSalvar(null)}
                className="text-white/80 hover:text-white text-xs font-bold px-2 py-1 bg-red-700 rounded"
              >
                Fechar
              </button>
            </div>
          )}

          {!canEditConfig && adminNivel !== null && (
            <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Acesso somente leitura ({mapAdminNivelLabel(adminNivel)}): apenas administradores
              (admin/superadmin) podem alterar configurações globais, planos ou validar credenciais.
            </div>
          )}

          {/* Título + botão salvar */}
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-2xl font-bold text-blue-700">Configurações do Sistema</h1>
              <p className="text-gray-500 text-sm">
                Gerenciamento de regras globais, segmentos, planos comerciais e gateway Asaas.
              </p>
            </div>
            <button
              type="button"
              disabled={saving || loading || !canEditConfig}
              onClick={salvarAlteracoes}
              className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2 rounded-md transition-colors cursor-pointer"
            >
              <BookmarkSquareIcon className="w-4 h-4" />
              {saving ? "Salvando..." : "Salvar Alterações"}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
            {/* Navegação lateral */}
            <div className="space-y-3">
              {secoes.map((secao) => {
                const Icon = secao.icon;
                const ativo = secaoAtiva === secao.id;
                return (
                  <button
                    key={secao.id}
                    type="button"
                    onClick={() => setSecaoAtiva(secao.id)}
                    className={`w-full flex items-center gap-3 rounded-xl border p-4 text-left transition-colors bg-white ${
                      ativo
                        ? "border-blue-400 ring-1 ring-blue-400 bg-blue-50/50"
                        : "border-gray-200 hover:bg-gray-50"
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900">{secao.titulo}</p>
                      <p className="text-xs text-gray-400">{secao.subtitulo}</p>
                    </div>
                    <ChevronRightIcon
                      className={`w-4 h-4 shrink-0 ${ativo ? "text-blue-500" : "text-gray-300"}`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Painel de conteúdo */}
            <div>
              {/* GERAL */}
              {secaoAtiva === "geral" && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <GlobeAltIcon className="w-5 h-5 text-gray-500" />
                      Configurações Globais
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <LabeledInput
                      label="E-mail de Suporte"
                      placeholder="Inserir e-mail"
                      value={email}
                      onChange={setEmail}
                      helper="Este e-mail será usado para enviar notificações ao cliente."
                    />

                    <div className="flex items-center justify-between bg-gray-50 rounded-lg p-4">
                      <div className="flex items-center gap-3">
                        <WrenchScrewdriverIcon className="w-5 h-5 text-gray-400" />
                        <div>
                          <p className="text-sm font-semibold text-gray-800">
                            Modo Manutenção Global
                          </p>
                          <p className="text-xs text-gray-400">
                            Bloqueia acesso temporário de todos os clientes ao painel.
                          </p>
                        </div>
                      </div>
                      <Toggle
                        checked={manutencaoGlobal}
                        disabled={!canEditConfig}
                        onChange={() => setManutencaoGlobal((v) => !v)}
                        onColor="#312e81"
                        ariaLabel="Modo Manutenção Global"
                      />
                    </div>

                    <div className="flex items-center justify-between bg-gray-50 rounded-lg p-4">
                      <div className="flex items-center gap-3">
                        <DevicePhoneMobileIcon className="w-5 h-5 text-gray-400" />
                        <div>
                          <p className="text-sm font-semibold text-gray-800">
                            Notificações WhatsApp
                          </p>
                          <p className="text-xs text-gray-400">
                            Enviar alertas automáticos de vencimento e boas-vindas.
                          </p>
                        </div>
                      </div>
                      <Toggle
                        checked={whatsappNotif}
                        disabled={!canEditConfig}
                        onChange={() => setWhatsappNotif((v) => !v)}
                        ariaLabel="Notificações WhatsApp"
                      />
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* SEGMENTOS E CATÁLOGO DE MÓDULOS */}
              {secaoAtiva === "modulos" && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Square3Stack3DIcon className="w-5 h-5 text-gray-500" />
                      Gestão de Segmentos Empresariais
                    </CardTitle>
                    <p className="text-xs text-gray-400 mt-1">
                      Controle quais segmentos estão disponíveis na plataforma. Módulos
                      comerciais são vinculados aos planos na aba &quot;Planos&quot;.
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div>
                      <div className="flex justify-end gap-10 pr-2 mb-2 text-xs font-medium text-gray-400">
                        <span>Disponível</span>
                        <span>Manutenção</span>
                      </div>
                      <div className="space-y-3">
                        {SEGMENTOS_CATALOGO.map((seg) => {
                          const Icon = seg.icon;
                          const estado = segmentos[seg.id] ?? {
                            disponivel: true,
                            manutencao: false,
                          };
                          return (
                            <div
                              key={seg.id}
                              className="flex items-center justify-between bg-gray-50 rounded-lg p-4"
                            >
                              <div className="flex items-center gap-3">
                                <div
                                  className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: seg.cor }}
                                >
                                  <Icon className="w-5 h-5 text-white" />
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-800">
                                    {seg.titulo}
                                  </p>
                                  <p className="text-xs text-gray-400">{seg.descricao}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-8">
                                <Toggle
                                  checked={estado.disponivel}
                                  disabled={!canEditConfig}
                                  ariaLabel={`Disponibilidade ${seg.titulo}`}
                                  onChange={() =>
                                    setSegmentos((prev) => ({
                                      ...prev,
                                      [seg.id]: {
                                        disponivel: !prev[seg.id].disponivel,
                                        manutencao: prev[seg.id].manutencao,
                                      },
                                    }))
                                  }
                                />
                                <Toggle
                                  checked={estado.manutencao}
                                  disabled={!canEditConfig}
                                  ariaLabel={`Manutenção ${seg.titulo}`}
                                  onChange={() =>
                                    setSegmentos((prev) => ({
                                      ...prev,
                                      [seg.id]: {
                                        disponivel: prev[seg.id].disponivel,
                                        manutencao: !prev[seg.id].manutencao,
                                      },
                                    }))
                                  }
                                  onColor="#312e81"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="border-t pt-4">
                      <p className="text-xs font-semibold text-gray-600 mb-2">
                        Catálogo de Módulos Comerciais (somente leitura na API V2):
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {modulosCatalogo.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800"
                          >
                            {m.nome} ({m.slug})
                          </span>
                        ))}
                        {modulosCatalogo.length === 0 && (
                          <span className="text-xs text-gray-400">
                            Nenhum módulo comercial retornado pelo catálogo.
                          </span>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* PLANOS */}
              {secaoAtiva === "planos" && (
                <div className="space-y-5">
                  {/* Cabeçalho separado em card branco */}
                  <div className="rounded-2xl border border-gray-100 bg-white px-6 py-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1592E6] text-white shadow-sm">
                          <CreditCardIcon className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-[#102A43] leading-tight">
                            Planos de Assinatura
                          </h2>
                          <p className="text-xs text-gray-400">
                            Defina os preços e recursos disponíveis.
                          </p>
                        </div>
                      </div>
                      {canEditPlanos && (
                        <button
                          type="button"
                          onClick={() => {
                            setNovoPlanoLimites({});
                            setNovoPlanoModuloIds([]);
                            setMostrarModalPlano(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1592E6] hover:bg-[#0e7bc7] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                        >
                          <PlusIcon className="w-4 h-4 stroke-[2.5]" />
                          Criar Plano
                        </button>
                      )}
                    </div>

                    {/* Divisão entre produtos (NexaERP | Trâmite) */}
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1">
                      {PRODUTOS_PLANOS.map((prod) => {
                        const ativo = produtoPlanos === prod.id;
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => setProdutoPlanos(prod.id)}
                            className={`rounded-lg px-4 py-2 text-left transition-all cursor-pointer ${
                              ativo
                                ? "bg-white text-[#1592E6] shadow-sm ring-1 ring-[#1592E6]/25"
                                : "text-gray-600 hover:text-gray-900"
                            }`}
                          >
                            <p className="text-sm font-bold">{prod.nome}</p>
                            <p className="text-[11px] text-gray-400">{prod.subtitulo}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cards flutuantes dos planos */}
                  {planosCarregando ? (
                    <div className="rounded-2xl border border-gray-100 bg-white py-10 text-center text-sm text-gray-500 shadow-sm">
                      Carregando planos de {produtoPlanos === "tramite" ? "Trâmite" : "NexaERP"}...
                    </div>
                  ) : planos.length === 0 ? (
                    <div className="rounded-2xl border border-gray-100 bg-white py-10 text-center text-sm text-gray-500 shadow-sm">
                      Nenhum plano cadastrado para {produtoPlanos === "tramite" ? "Trâmite" : "NexaERP"}.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
                      {planos.map((plano) => {
                        const limitesBadges = formatLimitesBadges(plano.sistema, plano.limites);
                        const recursosLower = plano.recursos.map((r) => r.toLowerCase());
                        const extraLimites: string[] = [];
                        if (
                          plano.maxUsuarios &&
                          !recursosLower.some((r) => r.includes("usuário") || r.includes("usuario"))
                        ) {
                          extraLimites.push(
                            plano.maxUsuarios === 1
                              ? "1 Usuário"
                              : `${plano.maxUsuarios} Usuários`,
                          );
                        }
                        for (const badge of limitesBadges) {
                          if (!recursosLower.some((r) => r.includes(badge.toLowerCase()))) {
                            extraLimites.push(badge);
                          }
                        }
                        const itensExibidos = [...extraLimites, ...plano.recursos];
                        const draftVal =
                          precoDrafts[plano.id] ?? plano.precoMensal.toFixed(2).replace(".", ",");

                        return (
                          <div
                            key={plano.id}
                            className={`relative rounded-2xl bg-white shadow-md overflow-hidden flex flex-col border transition-shadow hover:shadow-lg ${
                              plano.destaque ? "border-[#1592E6]" : "border-gray-100"
                            } ${!plano.ativo ? "opacity-60" : ""}`}
                          >
                            {plano.destaque && (
                              <div className="bg-[#1592E6] text-white text-[11px] font-bold uppercase tracking-wider text-center py-1.5">
                                MAIS POPULAR
                              </div>
                            )}
                            <div className="p-5 flex flex-col flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-lg font-bold text-[#102A43] truncate">
                                  {plano.nome}
                                </p>
                                {!plano.ativo && (
                                  <span className="rounded bg-gray-200 px-2 py-0.5 text-[10px] font-semibold text-gray-700 shrink-0">
                                    INATIVO
                                  </span>
                                )}
                              </div>

                              {/* Preço inline editável com setas */}
                              <div className="mt-2.5 flex items-center gap-1.5">
                                <span className="text-sm font-bold text-[#102A43]">R$</span>
                                <input
                                  type="text"
                                  aria-label={`Preço mensal ${plano.nome}`}
                                  disabled={!canEditPlanos}
                                  value={draftVal}
                                  onChange={(e) =>
                                    setPrecoDrafts((prev) => ({
                                      ...prev,
                                      [plano.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => {
                                    const parsed = parsePriceInput(draftVal);
                                    if (!Number.isNaN(parsed) && parsed >= 0) {
                                      void handleSalvarPrecoRapido(plano, parsed);
                                    } else {
                                      setPrecoDrafts((prev) => ({
                                        ...prev,
                                        [plano.id]: plano.precoMensal.toFixed(2).replace(".", ","),
                                      }));
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="w-24 bg-transparent text-xl font-extrabold text-[#1592E6] focus:outline-none focus:bg-blue-50/70 rounded px-0.5 tabular-nums disabled:opacity-70"
                                />
                                {canEditPlanos && (
                                  <div className="flex flex-col -space-y-0.5 text-[#102A43]">
                                    <button
                                      type="button"
                                      aria-label={`Aumentar preço ${plano.nome}`}
                                      onClick={() => {
                                        const cur = parsePriceInput(draftVal);
                                        const base = Number.isNaN(cur) ? plano.precoMensal : cur;
                                        void handleSalvarPrecoRapido(plano, base + 1);
                                      }}
                                      className="p-0.5 hover:text-[#1592E6] cursor-pointer"
                                    >
                                      <ChevronUpIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Diminuir preço ${plano.nome}`}
                                      onClick={() => {
                                        const cur = parsePriceInput(draftVal);
                                        const base = Number.isNaN(cur) ? plano.precoMensal : cur;
                                        void handleSalvarPrecoRapido(plano, Math.max(0, base - 1));
                                      }}
                                      className="p-0.5 hover:text-[#1592E6] cursor-pointer"
                                    >
                                      <ChevronDownIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                  </div>
                                )}
                                <span className="text-xs text-gray-400 ml-0.5">/mês</span>
                              </div>

                              {plano.precoAnual !== null && plano.precoAnual > 0 && (
                                <p className="text-[11px] text-gray-400 mt-0.5">
                                  Anual: {formatCurrency(plano.precoAnual)}
                                </p>
                              )}

                              {/* Cabeçalho de Recursos */}
                              <div className="mt-4 mb-2.5 flex items-center justify-between">
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                                  RECURSOS INCLUSOS
                                </span>
                                <span className="text-[11px] font-semibold text-gray-400">
                                  {itensExibidos.length} itens
                                </span>
                              </div>

                              <ul className="space-y-2 flex-1">
                                {itensExibidos.map((r, i) => (
                                  <li
                                    key={i}
                                    className="flex items-start gap-2.5 text-xs font-medium text-gray-700"
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-gray-700 shrink-0 mt-1.5" />
                                    <span>{r}</span>
                                  </li>
                                ))}
                              </ul>

                              {canEditPlanos && (
                                <button
                                  type="button"
                                  onClick={() => handleAbrirModalRecurso(plano)}
                                  className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#1592E6] hover:text-[#0e7bc7] cursor-pointer w-fit"
                                >
                                  <PlusIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                                  Adicionar Recurso
                                </button>
                              )}

                              {/* Rodapé: Toggle Destaque + Editar / Excluir */}
                              <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
                                <div className="flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={plano.destaque}
                                    aria-label={`Destaque ${plano.nome}`}
                                    disabled={!canEditPlanos}
                                    onClick={() => toggleDestaque(plano)}
                                    className={`relative h-5 w-10 rounded-full border transition-colors shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                      plano.destaque
                                        ? "bg-[#1592E6] border-[#1592E6]"
                                        : "bg-white border-gray-300"
                                    }`}
                                  >
                                    <span
                                      className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
                                        plano.destaque
                                          ? "left-[21px] bg-white"
                                          : "left-0.5 bg-[#102A43]"
                                      }`}
                                    />
                                  </button>
                                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
                                    DESTAQUE
                                  </span>
                                </div>
                                {canEditPlanos && (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleAbrirModalEditarPlano(plano)}
                                      className="text-gray-400 hover:text-[#1592E6] cursor-pointer p-1 transition-colors"
                                      title="Editar Plano"
                                    >
                                      <PencilSquareIcon className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeletarPlano(plano.id, plano.nome)}
                                      className="text-gray-400 hover:text-red-500 cursor-pointer p-1 transition-colors"
                                      title="Desativar Plano"
                                    >
                                      <TrashIcon className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Modal de Adicionar Recurso */}
              {modalRecurso && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                  <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
                    <h3 className="text-lg font-bold text-gray-900 mb-2">Adicionar Recurso</h3>
                    <p className="text-sm text-gray-500 mb-4">
                      Plano:{" "}
                      <span className="font-semibold text-gray-800">
                        {modalRecurso.plano.nome}
                      </span>
                    </p>
                    <form onSubmit={handleSalvarNovoRecurso} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Nome do Recurso
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: Suporte VIP 24/7"
                          value={novoRecursoTexto}
                          onChange={(e) => setNovoRecursoTexto(e.target.value)}
                          required
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                        <button
                          type="button"
                          onClick={() => setModalRecurso(null)}
                          className="px-4 py-2 rounded-md border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 rounded-md bg-blue-600 text-sm font-medium text-white hover:bg-blue-700"
                        >
                          Adicionar Recurso
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* Modal de Criar Plano */}
              {mostrarModalPlano && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                  <div className="bg-white rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-lg font-bold text-gray-900">Criar Novo Plano</h3>
                      <span className="rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-700">
                        Produto: {produtoPlanos === "tramite" ? "Trâmite" : "NexaERP"}
                      </span>
                    </div>
                    <form onSubmit={handleCriarPlanoSubmit} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_90px] gap-3">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Nome do Plano
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: Profissional"
                            value={novoPlanoNome}
                            onChange={(e) => setNovoPlanoNome(e.target.value)}
                            required
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Ordem
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={novoPlanoOrdem}
                            onChange={(e) => setNovoPlanoOrdem(e.target.value)}
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Descrição Comercial
                        </label>
                        <input
                          type="text"
                          placeholder="Resumo exibido na página de preços e cadastro"
                          value={novoPlanoDescricao}
                          onChange={(e) => setNovoPlanoDescricao(e.target.value)}
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Preço Mensal (R$)
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: 149,90"
                            value={novoPlanoPreco}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              setNovoPlanoPreco(rawVal);
                              const parsed = parsePriceInput(rawVal);
                              if (!Number.isNaN(parsed) && parsed >= 0) {
                                setNovoPlanoPrecoAnual(
                                  calcularValorAnual(parsed).toFixed(2).replace(".", ","),
                                );
                              } else if (!rawVal.trim()) {
                                setNovoPlanoPrecoAnual("");
                              }
                            }}
                            required
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Preço Anual (12× automático)
                          </label>
                          <input
                            type="text"
                            readOnly
                            placeholder="Calculado (12×)"
                            value={novoPlanoPrecoAnual}
                            className="w-full rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 cursor-not-allowed focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Máx. Usuários
                          </label>
                          <input
                            type="number"
                            min={1}
                            placeholder="Opcional"
                            value={novoPlanoMaxUsuarios}
                            onChange={(e) => setNovoPlanoMaxUsuarios(e.target.value)}
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        {LIMITES_CAMPOS_POR_PRODUTO[produtoPlanos].map((campo) => (
                          <div key={campo.key}>
                            <label className="block text-xs font-medium text-gray-700 mb-1">
                              {campo.label}
                            </label>
                            <input
                              type="number"
                              min={0}
                              placeholder={campo.placeholder}
                              value={novoPlanoLimites[campo.key] || ""}
                              onChange={(e) =>
                                setNovoPlanoLimites((prev) => ({
                                  ...prev,
                                  [campo.key]: e.target.value,
                                }))
                              }
                              className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                        ))}
                      </div>
                      {modulosCatalogo.length > 0 && (
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Módulos Comerciais Inclusos ({produtoPlanos === "tramite" ? "Trâmite" : "NexaERP"})
                          </label>
                          <div className="space-y-1.5 rounded-md border border-gray-200 p-2.5 max-h-36 overflow-y-auto">
                            {modulosCatalogo.map((m) => (
                              <label
                                key={m.id}
                                className="flex items-center gap-2 text-xs text-gray-700"
                              >
                                <input
                                  type="checkbox"
                                  checked={novoPlanoModuloIds.includes(m.id)}
                                  onChange={() =>
                                    toggleModuloSelection(
                                      m.id,
                                      novoPlanoModuloIds,
                                      setNovoPlanoModuloIds,
                                    )
                                  }
                                />
                                <span>{m.nome}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Benefícios / Recursos (um por linha)
                        </label>
                        <textarea
                          placeholder="Usuários Ilimitados&#10;Suporte VIP 24h"
                          value={novoPlanoRecursos}
                          onChange={(e) => setNovoPlanoRecursos(e.target.value)}
                          rows={4}
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <Toggle
                          checked={novoPlanoPopular}
                          onChange={() => setNovoPlanoPopular(!novoPlanoPopular)}
                        />
                        <span className="text-sm text-gray-700 font-medium">
                          Marcar como Mais Popular (destaque único no produto)
                        </span>
                      </div>

                      <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                        <button
                          type="button"
                          onClick={() => setMostrarModalPlano(false)}
                          className="px-4 py-2 rounded-md border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 rounded-md bg-blue-600 text-sm font-medium text-white hover:bg-blue-700"
                        >
                          Criar Plano
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* Modal de Editar Plano */}
              {modalEditarPlano && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                  <div className="bg-white rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-lg font-bold text-gray-900">Editar Plano</h3>
                      <span className="rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-700">
                        Produto: {modalEditarPlano.sistema === "tramite" ? "Trâmite" : "NexaERP"}
                      </span>
                    </div>
                    <p className="mb-4 rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                      Alterações de preço valem apenas para novas contratações e preservam contratos existentes.
                    </p>
                    <form onSubmit={handleSalvarEditarPlano} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_90px] gap-3">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Nome do Plano
                          </label>
                          <input
                            type="text"
                            value={editPlanoNome}
                            onChange={(e) => setEditPlanoNome(e.target.value)}
                            required
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Ordem
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={editPlanoOrdem}
                            onChange={(e) => setEditPlanoOrdem(e.target.value)}
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Descrição Comercial
                        </label>
                        <input
                          type="text"
                          value={editPlanoDescricao}
                          onChange={(e) => setEditPlanoDescricao(e.target.value)}
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Preço Mensal (R$)
                          </label>
                          <input
                            type="text"
                            value={editPlanoPreco}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              setEditPlanoPreco(rawVal);
                              const parsed = parsePriceInput(rawVal);
                              if (!Number.isNaN(parsed) && parsed >= 0) {
                                setEditPlanoPrecoAnual(
                                  calcularValorAnual(parsed).toFixed(2).replace(".", ","),
                                );
                              }
                            }}
                            required
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Preço Anual (12× automático)
                          </label>
                          <input
                            type="text"
                            readOnly
                            placeholder="Calculado (12×)"
                            value={editPlanoPrecoAnual}
                            className="w-full rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 cursor-not-allowed focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Máx. Usuários
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editPlanoMaxUsuarios}
                            onChange={(e) => setEditPlanoMaxUsuarios(e.target.value)}
                            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        {LIMITES_CAMPOS_POR_PRODUTO[modalEditarPlano.sistema].map((campo) => (
                          <div key={campo.key}>
                            <label className="block text-xs font-medium text-gray-700 mb-1">
                              {campo.label}
                            </label>
                            <input
                              type="number"
                              min={0}
                              placeholder={campo.placeholder}
                              value={editPlanoLimites[campo.key] || ""}
                              onChange={(e) =>
                                setEditPlanoLimites((prev) => ({
                                  ...prev,
                                  [campo.key]: e.target.value,
                                }))
                              }
                              className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>
                        ))}
                      </div>
                      {modulosCatalogo.length > 0 && (
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Módulos Comerciais Inclusos ({modalEditarPlano.sistema === "tramite" ? "Trâmite" : "NexaERP"})
                          </label>
                          <div className="space-y-1.5 rounded-md border border-gray-200 p-2.5 max-h-36 overflow-y-auto">
                            {modulosCatalogo.map((m) => (
                              <label
                                key={m.id}
                                className="flex items-center gap-2 text-xs text-gray-700"
                              >
                                <input
                                  type="checkbox"
                                  checked={editPlanoModuloIds.includes(m.id)}
                                  onChange={() =>
                                    toggleModuloSelection(
                                      m.id,
                                      editPlanoModuloIds,
                                      setEditPlanoModuloIds,
                                    )
                                  }
                                />
                                <span>{m.nome}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Benefícios / Recursos (um por linha)
                        </label>
                        <textarea
                          value={editPlanoRecursos}
                          onChange={(e) => setEditPlanoRecursos(e.target.value)}
                          rows={4}
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="flex items-center justify-between pt-2">
                        <div className="flex items-center gap-2">
                          <Toggle
                            checked={editPlanoPopular}
                            onChange={() => setEditPlanoPopular(!editPlanoPopular)}
                          />
                          <span className="text-sm text-gray-700 font-medium">
                            Mais Popular
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Toggle
                            checked={editPlanoAtivo}
                            onChange={() => setEditPlanoAtivo(!editPlanoAtivo)}
                          />
                          <span className="text-sm text-gray-700 font-medium">Ativo</span>
                        </div>
                      </div>

                      <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                        <button
                          type="button"
                          onClick={() => setModalEditarPlano(null)}
                          className="px-4 py-2 rounded-md border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 rounded-md bg-blue-600 text-sm font-medium text-white hover:bg-blue-700"
                        >
                          Salvar Alterações
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* FINANCEIRO */}
              {secaoAtiva === "financeiro" && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <CurrencyDollarIcon className="w-5 h-5 text-gray-500" />
                      Regras de Cobrança
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="bg-indigo-50 text-indigo-700 text-xs rounded-lg p-3">
                      O sistema gera faturas automaticamente antes do vencimento e envia
                      lembretes via e-mail/WhatsApp quando ativado.
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <NumberField
                        label="MULTA ATRASO (%)"
                        suffix="%"
                        value={financeiro.multaAtraso}
                        onChange={(v) => setFinanceiro((p) => ({ ...p, multaAtraso: v }))}
                      />
                      <NumberField
                        label="JUROS DE MORA (AO MÊS %)"
                        suffix="%"
                        value={financeiro.jurosMora}
                        onChange={(v) => setFinanceiro((p) => ({ ...p, jurosMora: v }))}
                      />
                      <NumberField
                        label="AVISAR DEPOIS DO VENCIMENTO"
                        suffix="DIAS"
                        value={financeiro.avisarDepois}
                        onChange={(v) => setFinanceiro((p) => ({ ...p, avisarDepois: v }))}
                      />
                      <NumberField
                        label="DESCONTO ANTECIPAÇÃO (%)"
                        suffix="%"
                        value={financeiro.descontoAntecipacao}
                        onChange={(v) =>
                          setFinanceiro((p) => ({ ...p, descontoAntecipacao: v }))
                        }
                      />
                      <NumberField
                        label="AVISAR ANTES DE VENCER"
                        suffix="DIAS"
                        value={financeiro.avisarAntes}
                        onChange={(v) => setFinanceiro((p) => ({ ...p, avisarAntes: v }))}
                      />
                      <NumberField
                        label="REENVIO DE COBRANÇA"
                        suffix="DIAS"
                        value={financeiro.reenvioCobranca}
                        onChange={(v) => setFinanceiro((p) => ({ ...p, reenvioCobranca: v }))}
                      />
                    </div>

                    <div className="flex items-end justify-between pt-2">
                      <div className="w-48">
                        <label className="flex items-center gap-1 text-xs font-semibold text-gray-500 mb-1.5 tracking-wide">
                          <LockClosedIcon className="w-3.5 h-3.5" />
                          DIAS P/ BLOQUEIO
                        </label>
                        <input
                          type="text"
                          value={financeiro.diasBloqueio}
                          onChange={(e) =>
                            setFinanceiro((p) => ({ ...p, diasBloqueio: e.target.value }))
                          }
                          className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-gray-600">Ativar Lembretes</span>
                        <Toggle
                          checked={ativarLembretes}
                          disabled={!canEditConfig}
                          onChange={() => setAtivarLembretes((v) => !v)}
                          ariaLabel="Ativar Lembretes"
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* INTEGRAÇÕES */}
              {secaoAtiva === "integracoes" && (
                <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm space-y-5">
                  <div className="flex items-center gap-2.5">
                    <PuzzlePieceIcon className="w-6 h-6 text-[#1592E6]" />
                    <h2 className="text-lg font-bold text-gray-900">Gateways de Pagamento</h2>
                  </div>

                  {/* Seletor segmentado de gateways */}
                  <div className="inline-flex items-center rounded-xl bg-gray-100 p-1 gap-0.5">
                    {(
                      [
                        { id: "asaas", label: "Asaas" },
                        { id: "mercadopago", label: "Mercado Pago" },
                        { id: "stripe", label: "Stripe" },
                      ] as const
                    ).map((aba) => {
                      const ativa = gatewayAba === aba.id;
                      return (
                        <button
                          key={aba.id}
                          type="button"
                          onClick={() => setGatewayAba(aba.id)}
                          className={`rounded-lg px-4 py-1.5 text-xs transition-all cursor-pointer ${
                            ativa
                              ? "bg-white text-[#1592E6] font-semibold shadow-sm"
                              : "text-gray-600 hover:text-gray-900 font-medium"
                          }`}
                        >
                          {aba.label}
                        </button>
                      );
                    })}
                  </div>

                  {gatewayAba === "asaas" ? (
                    <div className="rounded-2xl bg-[#F6F8FB] p-6 space-y-5">
                      {/* Topo: status discreto + Modo Sandbox */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                              apiKeyConfigurada
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                                : "bg-amber-50 text-amber-700 border border-amber-200/70"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                apiKeyConfigurada ? "bg-emerald-500" : "bg-amber-500"
                              }`}
                            />
                            {apiKeyConfigurada
                              ? `Configurada (${apiKeyMascarada || "oculta"})`
                              : "API Key não configurada"}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                              sandboxAtivo
                                ? "bg-amber-100/80 text-amber-800"
                                : "bg-blue-100/80 text-blue-800"
                            }`}
                          >
                            {sandboxAtivo ? "Sandbox" : "Produção"}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-medium text-gray-500">Modo Sandbox</span>
                          <Toggle
                            checked={sandboxAtivo}
                            disabled={!isSuperAdmin}
                            onChange={() => setSandboxAtivo((prev) => !prev)}
                            onColor="#e5a00d"
                            ariaLabel="Modo Sandbox Asaas"
                          />
                        </div>
                      </div>

                      {!isSuperAdmin && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                          A gestão e validação de credenciais Asaas são restritas ao perfil SuperAdmin.
                        </div>
                      )}

                      {/* API Key */}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          API Key
                        </label>
                        <input
                          type="password"
                          disabled={!isSuperAdmin}
                          placeholder={
                            apiKeyMascarada
                              ? `Atual: ${apiKeyMascarada} (informe para substituir)`
                              : sandboxAtivo
                                ? "$aact_hmlg_..."
                                : "$aact_prod_..."
                          }
                          value={novaApiKeyAsaas}
                          onChange={(e) => setNovaApiKeyAsaas(e.target.value)}
                          autoComplete="new-password"
                          className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1592E6]/25 focus:border-[#1592E6] disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                        />
                      </div>

                      {/* Wallet ID */}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          Wallet ID
                        </label>
                        <input
                          type="text"
                          disabled={!canEditConfig}
                          placeholder="Endereço da carteira"
                          value={walletIdAsaas}
                          onChange={(e) => setWalletIdAsaas(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1592E6]/25 focus:border-[#1592E6] disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                        />
                      </div>

                      {/* Webhook URL */}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          Webhook URL (Notificações)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={ASAAS_WEBHOOK_PATH}
                            className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (navigator.clipboard) {
                                navigator.clipboard.writeText(ASAAS_WEBHOOK_PATH);
                                setFeedbackMensagem(
                                  "Webhook URL copiada para a área de transferência.",
                                );
                              }
                            }}
                            title="Copiar URL"
                            className="w-10 h-10 shrink-0 rounded-lg border border-gray-200 bg-white flex items-center justify-center hover:bg-gray-50 transition-colors cursor-pointer"
                          >
                            <LinkIcon className="w-4 h-4 text-gray-600" />
                          </button>
                        </div>
                        <p className="text-xs text-gray-400 mt-1.5">
                          Configure a URL para receber notificações de pagamento.
                        </p>
                      </div>

                      {/* Segurança, token independente do webhook e validação */}
                      <div className="border-t border-gray-200/70 pt-4 space-y-4">
                        {isSuperAdmin && (
                          <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1.5">
                              Token do Webhook (asaas-access-token)
                            </label>
                            <input
                              type="password"
                              placeholder={
                                webhookConfigurado
                                  ? `Atual: ${webhookMascarado || "configurado"} (informe para substituir)`
                                  : "Token secreto para validar webhooks"
                              }
                              value={novoWebhookToken}
                              onChange={(e) => setNovoWebhookToken(e.target.value)}
                              autoComplete="new-password"
                              className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1592E6]/25 focus:border-[#1592E6]"
                            />
                            <p className="text-[11px] text-gray-400 mt-1">
                              Atualização independente da API Key. Armazenado cifrado com AES-256-GCM e nunca retornado em texto puro.
                            </p>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                            {validacaoGateway?.valido ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Conectado e Validado
                                {typeof validacaoGateway?.conta?.saldo === "number"
                                  ? ` • Saldo: ${formatCurrency(validacaoGateway.conta.saldo)}`
                                  : ""}
                              </span>
                            ) : validacaoGateway?.erro ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-100 text-red-800">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                Falha na Conexão
                              </span>
                            ) : (
                              <span>
                                Origem:{" "}
                                <strong>
                                  {origemCredenciais === "banco_criptografado"
                                    ? "AES-256-GCM"
                                    : origemCredenciais === "variavel_ambiente"
                                      ? "Variável de ambiente"
                                      : "Não configurada"}
                                </strong>
                                {atualizadoEmCred
                                  ? ` • ${new Date(atualizadoEmCred).toLocaleString("pt-BR")}`
                                  : ""}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleTestarGateway}
                              disabled={testandoGateway || !isSuperAdmin}
                              className="bg-[#1592E6] hover:bg-[#107CC7] disabled:bg-blue-300 disabled:cursor-not-allowed text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors cursor-pointer"
                            >
                              {testandoGateway ? "Testando..." : "Validar Credenciais"}
                            </button>
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={handleSalvarCredenciaisAsaas}
                                disabled={salvandoAsaas}
                                className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors cursor-pointer"
                              >
                                {salvandoAsaas ? "Salvando..." : "Salvar Credenciais"}
                              </button>
                            )}
                          </div>
                        </div>

                        {feedbackMensagem && (
                          <p
                            className={`text-xs px-3 py-2 rounded-lg ${
                              validacaoGateway?.valido
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {feedbackMensagem}
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#F6F8FB] p-8 text-center space-y-3">
                      <p className="text-sm font-semibold text-gray-800">
                        {gatewayAba === "mercadopago" ? "Mercado Pago" : "Stripe"} — Em breve
                      </p>
                      <p className="text-xs text-gray-500 max-w-md mx-auto">
                        As cobranças oficiais da BaseSys operam atualmente exclusivamente via{" "}
                        <strong>Asaas</strong>. Esta aba estará disponível quando o gateway for homologado.
                      </p>
                      <button
                        type="button"
                        onClick={() => setGatewayAba("asaas")}
                        className="inline-flex items-center rounded-lg bg-white border border-gray-200 px-3.5 py-1.5 text-xs font-semibold text-[#1592E6] hover:bg-gray-50 shadow-sm cursor-pointer"
                      >
                        Voltar para Asaas
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default ConfiguracoesSistema;
