import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  CreditCard,
  DollarSign,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import {
  basesysApi,
  getAdminToken,
  setAdminToken,
  tramiteApi,
  TRAMITE_API_URL,
  type AdminUser,
  type EmpresaItem,
  type EscritorioTramite,
  type FaturaItem,
  type PlanoItem,
} from '../services/basesysApi';

type SistemaFiltro = 'todos' | 'nexaerp' | 'tramite';
type AbaAdmin = 'empresas' | 'faturas' | 'planos' | 'gateway';

const SEGMENTOS_VAREJO = new Set(['lojas', 'mercados', 'bares', 'saloes']);

function inferirSistema(e: EmpresaItem): 'nexaerp' | 'tramite' {
  if (e.sistema === 'tramite') return 'tramite';
  const seg = String(e.segmento_codigo || '').toLowerCase();
  if (seg === 'juridico' || seg === 'tramite' || seg === 'advocacia') return 'tramite';
  return 'nexaerp';
}

function formatBRL(v: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
}

export function AdminPortal({ onBackHome }: { onBackHome: () => void }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [loginErro, setLoginErro] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);

  const [sistema, setSistema] = useState<SistemaFiltro>('todos');
  const [aba, setAba] = useState<AbaAdmin>('empresas');
  const [busca, setBusca] = useState('');

  const [stats, setStats] = useState<Record<string, any> | null>(null);
  const [empresas, setEmpresas] = useState<EmpresaItem[]>([]);
  const [escritoriosTramite, setEscritoriosTramite] = useState<EscritorioTramite[]>([]);
  const [tramiteOnline, setTramiteOnline] = useState<boolean | null>(null);
  const [faturas, setFaturas] = useState<FaturaItem[]>([]);
  const [planos, setPlanos] = useState<PlanoItem[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // Novo escritório Trâmite (via API separada do Trâmite)
  const [novoTramiteAberto, setNovoTramiteAberto] = useState(false);
  const [tNome, setTNome] = useState('');
  const [tResp, setTResp] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tOab, setTOab] = useState('');
  const [criandoTramite, setCriandoTramite] = useState(false);

  // Gateway Asaas
  const [asaasApiKey, setAsaasApiKey] = useState('');
  const [asaasSandbox, setAsaasSandbox] = useState(true);
  const [testandoGateway, setTestandoGateway] = useState(false);
  const [salvandoGateway, setSalvandoGateway] = useState(false);

  // Nova Fatura
  const [novaFaturaAberta, setNovaFaturaAberta] = useState(false);
  const [faturaEmpresaId, setFaturaEmpresaId] = useState('');
  const [faturaValor, setFaturaValor] = useState('');
  const [faturaVencimento, setFaturaVencimento] = useState(() =>
    new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
  );
  const [faturaDesc, setFaturaDesc] = useState('');

  const carregarTudo = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [stRes, empRes, fatRes, plRes, cfgRes, tramRes] = await Promise.all([
        basesysApi.getStats().catch(() => null),
        basesysApi.getEmpresas().catch(() => []),
        basesysApi.getFaturas().catch(() => []),
        basesysApi.getPlanosAdmin().catch(() => basesysApi.getPlanosPublicos().catch(() => [])),
        basesysApi.getConfiguracoes().catch(() => null),
        tramiteApi.listarEscritorios().then((r) => ({ ok: true, list: r.escritorios })).catch(() => ({ ok: false, list: [] as EscritorioTramite[] })),
      ]);
      setStats(stRes);
      const empList = Array.isArray(empRes) ? empRes : empRes.empresas || empRes.data || [];
      setEmpresas(empList);
      setTramiteOnline(tramRes.ok);
      setEscritoriosTramite(tramRes.list);
      const fatList = Array.isArray(fatRes) ? fatRes : fatRes.faturas || fatRes.data || [];
      setFaturas(fatList);
      const plList = Array.isArray(plRes) ? plRes : plRes.planos || plRes.data || [];
      setPlanos(plList);

      if (cfgRes) {
        const gw = cfgRes.gateway || cfgRes.asaas || cfgRes;
        if (typeof gw.asaas_sandbox === 'boolean') setAsaasSandbox(gw.asaas_sandbox);
        else if (typeof gw.sandbox === 'boolean') setAsaasSandbox(gw.sandbox);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar dados do Admin.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) {
      setVerificando(false);
      return;
    }
    basesysApi
      .me()
      .then((res) => {
        const u = res.user || res;
        setUser(u);
        void carregarTudo();
      })
      .catch(() => {
        setAdminToken(null);
      })
      .finally(() => setVerificando(false));
  }, [carregarTudo]);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setLoginErro(null);
    setEntrando(true);
    try {
      const res = await basesysApi.login(email.trim(), senha);
      const u = res.user || (await basesysApi.me()).user || (await basesysApi.me());
      setUser(u);
      await carregarTudo();
    } catch (err) {
      setLoginErro(err instanceof Error ? err.message : 'Credenciais inválidas.');
    } finally {
      setEntrando(false);
    }
  }

  async function alternarStatusEmpresa(emp: EmpresaItem) {
    const atual = String(emp.status_codigo || emp.status || '').toLowerCase();
    const proximo = atual === 'ativa' || atual === 'active' ? 'suspensa' : 'ativa';
    setErro(null);
    try {
      await basesysApi.updateEmpresa(emp.id, { status_codigo: proximo, status: proximo });
      setAviso(`Empresa "${emp.nome}" atualizada para ${proximo}.`);
      await carregarTudo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível alterar o status.');
    }
  }

  async function removerEmpresa(emp: EmpresaItem) {
    if (!window.confirm(`Excluir "${emp.nome}"? Esta ação não pode ser desfeita.`)) return;
    setErro(null);
    try {
      await basesysApi.deleteEmpresa(emp.id);
      setAviso(`"${emp.nome}" removida.`);
      await carregarTudo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível remover.');
    }
  }

  async function emitirFatura(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    try {
      await basesysApi.createFatura({
        empresa_id: faturaEmpresaId,
        valor: Number(faturaValor.replace(',', '.')),
        vencimento: faturaVencimento,
        descricao: faturaDesc.trim() || undefined,
      });
      setNovaFaturaAberta(false);
      setFaturaValor('');
      setFaturaDesc('');
      setAviso('Fatura emitida com sucesso.');
      await carregarTudo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível emitir a fatura.');
    }
  }

  async function testarAsaas() {
    setTestandoGateway(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await basesysApi.testarGateway({
        gateway: 'asaas',
        apiKey: asaasApiKey.trim() || undefined,
        sandbox: asaasSandbox,
      });
      setAviso(r.message || (r.ok || r.valid ? 'Conexão com o Asaas validada com sucesso!' : 'Gateway respondendo.'));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao validar o gateway Asaas.');
    } finally {
      setTestandoGateway(false);
    }
  }

  async function salvarAsaas(e: FormEvent) {
    e.preventDefault();
    setSalvandoGateway(true);
    setErro(null);
    setAviso(null);
    try {
      await basesysApi.saveConfiguracoes({
        gateway: 'asaas',
        asaas_sandbox: asaasSandbox,
        ...(asaasApiKey.trim() ? { asaas_api_key: asaasApiKey.trim() } : {}),
      });
      setAsaasApiKey('');
      setAviso('Configurações do gateway Asaas salvas.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar as configurações.');
    } finally {
      setSalvandoGateway(false);
    }
  }

  const empresasFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return empresas.filter((e) => {
      const sis = inferirSistema(e);
      if (sistema !== 'todos' && sis !== sistema) return false;
      if (!q) return true;
      return (
        String(e.nome || '').toLowerCase().includes(q) ||
        String(e.cnpj || '').toLowerCase().includes(q) ||
        String(e.email || '').toLowerCase().includes(q) ||
        String(e.segmento_codigo || '').toLowerCase().includes(q)
      );
    });
  }, [empresas, sistema, busca]);

  async function criarEscritorioTramite(e: FormEvent) {
    e.preventDefault();
    setCriandoTramite(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await tramiteApi.criarEscritorio({
        escritorio: tNome.trim(),
        responsavel: tResp.trim(),
        email: tEmail.trim(),
        oab: tOab.trim() || undefined,
      });
      setNovoTramiteAberto(false);
      setTNome('');
      setTResp('');
      setTEmail('');
      setTOab('');
      setAviso(
        `Escritório "${r.escritorio.nome}" criado no Trâmite! Login: ${r.usuario.email}${
          r.senha_provisoria ? ` · Senha provisória: ${r.senha_provisoria}` : ''
        }`,
      );
      await carregarTudo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao criar escritório na API do Trâmite.');
    } finally {
      setCriandoTramite(false);
    }
  }

  async function alternarStatusTramite(esc: EscritorioTramite) {
    setErro(null);
    try {
      await tramiteApi.atualizarEscritorio(esc.id, { ativo: !esc.ativo });
      setAviso(`Escritório "${esc.nome}" ${!esc.ativo ? 'ativado' : 'suspenso'} no Trâmite.`);
      await carregarTudo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao atualizar escritório no Trâmite.');
    }
  }

  const totalNexa = empresas.length;
  const totalTramite = escritoriosTramite.length;

  if (verificando) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-20 text-center text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="mx-auto h-6 w-6 animate-spin mb-2" />
        Carregando Painel Admin BaseSys...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <button
          type="button"
          onClick={onBackHome}
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para a BaseSys
        </button>

        <form
          onSubmit={(e) => void entrar(e)}
          className="rounded-2xl border border-slate-200 bg-white p-7 shadow-lg dark:border-white/10 dark:bg-[#11172B] space-y-5"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#06285A]/10 px-2.5 py-1 text-[11px] font-semibold text-[#06285A] dark:bg-[#F36319]/15 dark:text-[#F36319]">
              <ShieldCheck className="h-3.5 w-3.5" /> BaseSys Admin
            </div>
            <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
              Painel Administrativo
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Gerencie clientes NexaERP (Varejo), Trâmite (Jurídico), faturas e gateway Asaas.
            </p>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">E-mail de administrador</span>
            <input
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-white/15 dark:bg-[#0B0F1D]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Senha</span>
            <input
              type="password"
              required
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-white/15 dark:bg-[#0B0F1D]"
            />
          </label>

          {loginErro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              {loginErro}
            </div>
          )}

          <button
            type="submit"
            disabled={entrando}
            className="w-full rounded-xl bg-[#06285A] py-2.5 text-sm font-semibold text-white hover:bg-[#0D3878] dark:bg-[#F36319] dark:text-slate-950 dark:hover:bg-[#FF7A38] disabled:opacity-50 cursor-pointer"
          >
            {entrando ? 'Entrando…' : 'Entrar no Admin'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Topo do Admin */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> BaseSys
            </button>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-xs font-semibold text-[#F36319]">Painel Administrativo</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            Gestão de Sistemas BaseSys
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Logado como {user.nome || user.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void carregarTudo()}
            disabled={carregando}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-[#11172B] dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => {
              void basesysApi.logout().then(() => setUser(null));
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-white/10 dark:bg-[#11172B] dark:text-red-400 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sair
          </button>
        </div>
      </div>

      {/* Seletor de Sistema: NexaERP (Varejo) vs Trâmite (Jurídico) */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setSistema('todos')}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            sistema === 'todos'
              ? 'border-[#06285A] bg-white shadow-sm dark:border-[#F36319] dark:bg-[#11172B]'
              : 'border-slate-200 bg-white/60 hover:bg-white dark:border-white/10 dark:bg-[#11172B]/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Todos os Sistemas</span>
            <Layers className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {totalNexa + totalTramite}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">NexaERP + Trâmite</div>
        </button>

        <button
          type="button"
          onClick={() => setSistema('nexaerp')}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            sistema === 'nexaerp'
              ? 'border-[#06285A] bg-white shadow-sm dark:border-[#F36319] dark:bg-[#11172B]'
              : 'border-slate-200 bg-white/60 hover:bg-white dark:border-white/10 dark:bg-[#11172B]/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#06285A] dark:text-sky-400">NexaERP · Varejo</span>
            <Store className="h-4 w-4 text-[#06285A] dark:text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {totalNexa}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Lojas, Mercados, Bares e Salões</div>
        </button>

        <button
          type="button"
          onClick={() => setSistema('tramite')}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            sistema === 'tramite'
              ? 'border-[#06285A] bg-white shadow-sm dark:border-[#F36319] dark:bg-[#11172B]'
              : 'border-slate-200 bg-white/60 hover:bg-white dark:border-white/10 dark:bg-[#11172B]/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#B08D57]">Trâmite · Jurídico</span>
            <Scale className="h-4 w-4 text-[#B08D57]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {totalTramite}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            API separada · {tramiteOnline === true ? 'Online' : tramiteOnline === false ? 'Offline' : '…'}
          </div>
        </button>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-white/10">
        {([
          { id: 'empresas', label: 'Empresas & Escritórios', icon: Building2 },
          { id: 'faturas', label: 'Financeiro & Faturas', icon: DollarSign },
          { id: 'planos', label: 'Planos dos Sistemas', icon: CreditCard },
          { id: 'gateway', label: 'Gateway Asaas', icon: Settings },
        ] as const).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setAba(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              aba === id
                ? 'bg-[#06285A] text-white dark:bg-[#F36319] dark:text-slate-950'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:bg-[#11172B] dark:border-white/10 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {erro && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          {erro}
        </div>
      )}
      {aviso && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{aviso}</span>
        </div>
      )}

      {/* Aba: Empresas & Escritórios */}
      {aba === 'empresas' && (
        <div className="space-y-6">
          {(sistema === 'todos' || sistema === 'tramite') && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#11172B] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Scale className="h-4 w-4 text-[#B08D57]" />
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Trâmite · Escritórios Jurídicos (API separada)
                    </h2>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tramiteOnline ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300'}`}>
                      {tramiteOnline ? 'Conectado' : 'Desconectado'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">Endpoint: {TRAMITE_API_URL}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setNovoTramiteAberto((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2342] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1A365D] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Novo Escritório (Trâmite)
                </button>
              </div>

              {novoTramiteAberto && (
                <form onSubmit={(e) => void criarEscritorioTramite(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-white/10 dark:bg-[#0B0F1D]">
                  <input required value={tNome} onChange={(e) => setTNome(e.target.value)} placeholder="Nome do escritório" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]" />
                  <input required value={tResp} onChange={(e) => setTResp(e.target.value)} placeholder="Responsável" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]" />
                  <input required type="email" value={tEmail} onChange={(e) => setTEmail(e.target.value)} placeholder="E-mail de acesso" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]" />
                  <div className="flex gap-2">
                    <input value={tOab} onChange={(e) => setTOab(e.target.value)} placeholder="OAB (opcional)" className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]" />
                    <button type="submit" disabled={criandoTramite} className="rounded-lg bg-[#0F2342] px-3 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50">
                      {criandoTramite ? 'Criando…' : 'Criar'}
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 pr-4 font-semibold">Escritório</th>
                      <th className="py-2.5 pr-4 font-semibold">Responsável</th>
                      <th className="py-2.5 pr-4 font-semibold">Uso</th>
                      <th className="py-2.5 pr-4 font-semibold">Status</th>
                      <th className="py-2.5 text-right font-semibold">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {escritoriosTramite
                      .filter((esc) => !busca.trim() || esc.nome.toLowerCase().includes(busca.toLowerCase()) || (esc.dono_email || '').toLowerCase().includes(busca.toLowerCase()))
                      .map((esc) => (
                      <tr key={esc.id}>
                        <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-white">{esc.nome}</td>
                        <td className="py-3 pr-4">
                          <div className="text-slate-700 dark:text-slate-200">{esc.dono_nome || '—'}</div>
                          <div className="text-[11px] text-slate-500">{esc.dono_email || '—'}</div>
                        </td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                          {esc.total_usuarios} usuário(s) · {esc.total_processos} processo(s)
                        </td>
                        <td className="py-3 pr-4">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${esc.ativo ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}`}>
                            {esc.ativo ? 'Ativo' : 'Suspenso'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void alternarStatusTramite(esc)}
                            title={esc.ativo ? 'Suspender escritório' : 'Ativar escritório'}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 cursor-pointer"
                          >
                            {esc.ativo ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {escritoriosTramite.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          {tramiteOnline ? 'Nenhum escritório cadastrado no Trâmite ainda.' : 'API do Trâmite indisponível ou sem chave configurada.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(sistema === 'todos' || sistema === 'nexaerp') && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#11172B] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Store className="h-4 w-4 text-[#06285A] dark:text-sky-400" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">NexaERP · Empresas de Varejo</h2>
                </div>
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar por nome, CNPJ, e-mail ou segmento..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </div>
                {stats?.mrr !== undefined && (
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    MRR Plataforma: <span className="text-emerald-600 dark:text-emerald-400">{formatBRL(stats.mrr)}</span>
                  </div>
                )}
              </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Cliente</th>
                  <th className="py-2.5 pr-4 font-semibold">Sistema</th>
                  <th className="py-2.5 pr-4 font-semibold">Segmento</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {empresasFiltradas.map((emp) => {
                  const sis = inferirSistema(emp);
                  const st = String(emp.status_codigo || emp.status || 'ativa').toLowerCase();
                  const ativa = st === 'ativa' || st === 'active';
                  return (
                    <tr key={emp.id}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{emp.nome}</div>
                        <div className="text-[11px] text-slate-500">{emp.email || emp.cnpj || '—'}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            sis === 'tramite'
                              ? 'bg-[#B08D57]/15 text-[#8C6D3F] dark:text-[#E5B354]'
                              : 'bg-sky-50 text-[#06285A] dark:bg-sky-500/15 dark:text-sky-300'
                          }`}
                        >
                          {sis === 'tramite' ? 'Trâmite' : 'NexaERP'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                        {emp.segmento_codigo || (sis === 'tramite' ? 'juridico' : SEGMENTOS_VAREJO.has(String(emp.segmento_codigo)) ? emp.segmento_codigo : 'varejo')}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            ativa
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                          }`}
                        >
                          {ativa ? 'Ativa' : st}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void alternarStatusEmpresa(emp)}
                            title={ativa ? 'Suspender' : 'Ativar'}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 cursor-pointer"
                          >
                            {ativa ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void removerEmpresa(emp)}
                            title="Excluir"
                            className="rounded-lg border border-slate-200 p-1.5 text-red-600 hover:bg-red-50 dark:border-white/10 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {empresasFiltradas.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Nenhum cliente encontrado para este filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
          )}
        </div>
      )}

      {/* Aba: Faturas */}
      {aba === 'faturas' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#11172B] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Faturas & Cobranças</h2>
            <button
              type="button"
              onClick={() => setNovaFaturaAberta((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#06285A] px-3.5 py-2 text-xs font-semibold text-white dark:bg-[#F36319] dark:text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Emitir Fatura
            </button>
          </div>

          {novaFaturaAberta && (
            <form onSubmit={(e) => void emitirFatura(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-white/10 dark:bg-[#0B0F1D]">
              <select
                required
                value={faturaEmpresaId}
                onChange={(e) => setFaturaEmpresaId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]"
              >
                <option value="">Selecione o cliente…</option>
                {empresas.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.nome} ({inferirSistema(em) === 'tramite' ? 'Trâmite' : 'NexaERP'})
                  </option>
                ))}
              </select>
              <input
                required
                value={faturaValor}
                onChange={(e) => setFaturaValor(e.target.value)}
                placeholder="Valor (ex: 347.00)"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]"
              />
              <input
                type="date"
                required
                value={faturaVencimento}
                onChange={(e) => setFaturaVencimento(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]"
              />
              <div className="flex gap-2">
                <input
                  value={faturaDesc}
                  onChange={(e) => setFaturaDesc(e.target.value)}
                  placeholder="Descrição"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#11172B]"
                />
                <button type="submit" className="rounded-lg bg-[#06285A] px-3 py-2 text-xs font-semibold text-white cursor-pointer">
                  Salvar
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-white/10">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Cliente</th>
                  <th className="py-2.5 pr-4 font-semibold">Valor</th>
                  <th className="py-2.5 pr-4 font-semibold">Vencimento</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {faturas.slice(0, 40).map((f) => (
                  <tr key={f.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">
                      {f.empresa_nome || f.empresa_id}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">{formatBRL(f.valor)}</td>
                    <td className="py-2.5 pr-4">{f.vencimento ? f.vencimento.slice(0, 10) : '—'}</td>
                    <td className="py-2.5 pr-4">{f.status}</td>
                  </tr>
                ))}
                {faturas.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Nenhuma fatura encontrada.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Aba: Planos */}
      {aba === 'planos' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {planos.map((pl) => (
            <div key={pl.id} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#11172B]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#F36319]">
                  {pl.sistema || 'nexaerp'}
                </span>
                <span className={`text-[11px] font-semibold ${pl.ativo ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {pl.ativo ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              <h3 className="mt-2 text-base font-bold text-slate-900 dark:text-white">{pl.nome}</h3>
              <div className="mt-1 text-xl font-extrabold text-[#06285A] dark:text-white">
                {formatBRL(pl.valor_mensal)} <span className="text-xs font-normal text-slate-500">/mês</span>
              </div>
              {pl.descricao && <p className="mt-2 text-xs text-slate-500">{pl.descricao}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Aba: Gateway Asaas */}
      {aba === 'gateway' && (
        <form onSubmit={(e) => void salvarAsaas(e)} className="max-w-xl rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#11172B] space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#F36319]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Configuração do Gateway Asaas (NexaERP + Trâmite)
            </h2>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              API Key do Asaas (deixe em branco para manter a atual)
            </span>
            <input
              type="password"
              value={asaasApiKey}
              onChange={(e) => setAsaasApiKey(e.target.value)}
              placeholder="$aact_..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
            />
          </label>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={asaasSandbox}
              onChange={(e) => setAsaasSandbox(e.target.checked)}
            />
            Modo Sandbox (testes)
          </label>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={salvandoGateway}
              className="rounded-xl bg-[#06285A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D3878] dark:bg-[#F36319] dark:text-slate-950 cursor-pointer"
            >
              {salvandoGateway ? 'Salvando…' : 'Salvar configuração'}
            </button>
            <button
              type="button"
              disabled={testandoGateway}
              onClick={() => void testarAsaas()}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 cursor-pointer"
            >
              {testandoGateway ? 'Testando…' : 'Testar conexão Asaas'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
