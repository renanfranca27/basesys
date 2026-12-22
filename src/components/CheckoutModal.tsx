import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, CreditCard, Loader2, QrCode, ShieldCheck, X } from 'lucide-react';
import { basesysPublicApi, type PlanoPublicoItem } from '../services/basesysApi';
import { subscribeCatalogoPlanosAtualizado } from '../lib/planosSync';
import {
  BRAZILIAN_STATES,
  formatarCEP,
  formatarCNPJ,
  formatarCPF,
  formatarTelefone,
  formatCurrencyBrl,
} from '../utils/cadastroValidation';

interface CheckoutModalProps {
  isOpen: boolean;
  defaultProductSlug?: string;
  defaultPlanId?: string;
  defaultPlanName?: string;
  defaultCiclo?: 'mensal' | 'anual';
  onClose: () => void;
}

const SEGMENTOS_NEXA = [
  { id: 'lojas', label: 'Lojas e Varejo' },
  { id: 'mercados', label: 'Mercados e Padarias' },
  { id: 'bares', label: 'Bares e Restaurantes' },
  { id: 'saloes', label: 'Salões e Barbearias' },
] as const;

function makeIdemKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSistema(slug?: string): 'nexaerp' | 'tramite' {
  return String(slug || '').toLowerCase() === 'tramite' ? 'tramite' : 'nexaerp';
}

export function CheckoutModal({
  isOpen,
  defaultProductSlug,
  defaultPlanId,
  defaultPlanName,
  defaultCiclo = 'mensal',
  onClose,
}: CheckoutModalProps) {
  const [sistema, setSistema] = useState<'nexaerp' | 'tramite'>(() => normalizeSistema(defaultProductSlug));
  const [ciclo, setCiclo] = useState<'mensal' | 'anual'>(defaultCiclo);
  const [planos, setPlanos] = useState<PlanoPublicoItem[]>([]);
  const [planosLoading, setPlanosLoading] = useState(false);
  const [planosError, setPlanosError] = useState<string | null>(null);
  const [planoId, setPlanoId] = useState<string>(defaultPlanId || '');
  const [segmentoCodigo, setSegmentoCodigo] = useState<'lojas' | 'mercados' | 'bares' | 'saloes'>('lojas');
  const [metodo, setMetodo] = useState<'pix' | 'cartao'>('pix');

  // Dados da empresa e responsável
  const [razaoSocial, setRazaoSocial] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cep, setCep] = useState('');
  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [bairro, setBairro] = useState('');
  const [uf, setUf] = useState('');
  const [cidade, setCidade] = useState('');
  const [responsavelNome, setResponsavelNome] = useState('');
  const [responsavelCpf, setResponsavelCpf] = useState('');
  const [responsavelEmail, setResponsavelEmail] = useState('');

  // Dados cartão (nunca persistidos)
  const [cartaoNumero, setCartaoNumero] = useState('');
  const [cartaoNome, setCartaoNome] = useState('');
  const [cartaoValidade, setCartaoValidade] = useState('');
  const [cartaoCvv, setCartaoCvv] = useState('');

  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const [sessaoAtiva, setSessaoAtiva] = useState<{
    sistema: 'nexaerp' | 'tramite';
    checkoutId: string;
    checkoutToken: string;
    subscriptionId?: string | null;
    paymentId: string;
    metodo: 'pix' | 'cartao';
    valor: number;
    planoNome: string;
    pix?: { copia_e_cola: string; qr_code_base64?: string | null; expira_em?: string | null } | null;
  } | null>(null);

  const carregarPlanos = useCallback(
    async (prod: 'nexaerp' | 'tramite', preferId?: string, preferName?: string) => {
      setPlanosLoading(true);
      setPlanosError(null);
      try {
        const res = await basesysPublicApi.listarPlanosPublicos(prod);
        const lista = Array.isArray(res.planos) ? res.planos : [];
        setPlanos(lista);
        const chosen =
          (preferId && lista.find((p) => p.id === preferId)) ||
          (preferName && lista.find((p) => p.nome.toLowerCase() === preferName.toLowerCase())) ||
          lista.find((p) => p.destaque) ||
          lista[0] ||
          null;
        setPlanoId(chosen?.id || '');
      } catch (err) {
        setPlanos([]);
        setPlanoId('');
        setPlanosError(err instanceof Error ? err.message : 'Erro ao carregar planos oficiais.');
      } finally {
        setPlanosLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) return;
    const prod = normalizeSistema(defaultProductSlug);
    setSistema(prod);
    setCiclo(defaultCiclo);
    setErro(null);
    setSucesso(null);
    setSessaoAtiva(null);
    void carregarPlanos(prod, defaultPlanId, defaultPlanName);
  }, [isOpen, defaultProductSlug, defaultPlanId, defaultPlanName, defaultCiclo, carregarPlanos]);

  useEffect(() => {
    if (!isOpen || sessaoAtiva) return;
    return subscribeCatalogoPlanosAtualizado(() => {
      void carregarPlanos(sistema, planoId);
    }, { sistema });
  }, [isOpen, sessaoAtiva, sistema, planoId, carregarPlanos]);

  // Polling real até validação do webhook Asaas na BaseSys
  useEffect(() => {
    if (!sessaoAtiva || sucesso) return;
    const timer = window.setInterval(async () => {
      try {
        const st =
          sessaoAtiva.sistema === 'tramite'
            ? await basesysPublicApi.consultarCheckoutTramite(sessaoAtiva.checkoutId, sessaoAtiva.checkoutToken)
            : await basesysPublicApi.consultarCheckoutNexa(sessaoAtiva.checkoutId, sessaoAtiva.checkoutToken);
        if (st.status === 'pago' && st.fatura_status === 'pago') {
          window.clearInterval(timer);
          setSucesso(
            sessaoAtiva.sistema === 'tramite'
              ? `Pagamento confirmado pelo Asaas! Plano "${sessaoAtiva.planoNome}" ativado na BaseSys. Você receberá as credenciais do Trâmite por e-mail.`
              : `Pagamento confirmado pelo Asaas! Plano "${sessaoAtiva.planoNome}" ativado na BaseSys e pendente de sincronização com o NexaERP.`,
          );
        } else if (st.status === 'cancelado' || st.status === 'expirado') {
          window.clearInterval(timer);
          setErro('A sessão de pagamento foi cancelada ou expirou. Inicie uma nova contratação.');
        }
      } catch {
        /* ignora falha transitória de polling */
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [sessaoAtiva, sucesso]);

  if (!isOpen) return null;

  const planoAtual = planos.find((p) => p.id === planoId) || planos[0] || null;
  const precoAtual = planoAtual
    ? ciclo === 'anual'
      ? planoAtual.valor_anual !== null && planoAtual.valor_anual !== undefined
        ? Number(planoAtual.valor_anual)
        : 0
      : Number(planoAtual.valor_mensal)
    : 0;
  const cicloIndisponivel = !planoAtual || !Number.isFinite(precoAtual) || precoAtual <= 0;

  async function buscarViaCep(digits: string) {
    if (digits.length !== 8) return;
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await res.json();
      if (!data?.erro) {
        if (data.logradouro) setRua(data.logradouro);
        if (data.bairro) setBairro(data.bairro);
        if (data.uf) setUf(data.uf);
        if (data.localidade) setCidade(data.localidade);
      }
    } catch {
      /* segue preenchimento manual */
    }
  }

  async function finalizar(e: FormEvent) {
    e.preventDefault();
    if (!planoAtual || cicloIndisponivel) {
      setErro('Selecione um plano com valor disponível para o ciclo escolhido.');
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const baseCadastro = {
        razao_social: razaoSocial.trim(),
        cnpj: cnpj.replace(/\D/g, ''),
        telefone: telefone.replace(/\D/g, ''),
        cep: cep.replace(/\D/g, ''),
        rua: rua.trim(),
        numero: numero.trim(),
        bairro: bairro.trim(),
        uf: uf.trim().toUpperCase(),
        cidade: cidade.trim(),
        responsavel_nome: responsavelNome.trim(),
        responsavel_cpf: responsavelCpf.replace(/\D/g, ''),
        responsavel_email: responsavelEmail.trim().toLowerCase(),
        plano_id: planoAtual.id,
        ciclo_cobranca: ciclo,
        valor_esperado: precoAtual,
      };

      const cadastro =
        sistema === 'tramite'
          ? await basesysPublicApi.criarCadastroTramite(baseCadastro)
          : await basesysPublicApi.criarCadastroNexa({
              ...baseCadastro,
              segmento_codigo: segmentoCodigo,
            });

      const idemKey = makeIdemKey(metodo === 'pix' ? 'bs-pix' : 'bs-card');
      const [mes = '', ano = ''] = cartaoValidade.split('/');
      const payPayload =
        metodo === 'pix'
          ? ({ metodo: 'pix' } as const)
          : ({
              metodo: 'cartao' as const,
              cartao: {
                holderName: cartaoNome.trim(),
                number: cartaoNumero.replace(/\D/g, ''),
                expiryMonth: mes.trim(),
                expiryYear: ano.trim().length === 2 ? `20${ano.trim()}` : ano.trim(),
                ccv: cartaoCvv.trim(),
              },
            });

      const pag =
        sistema === 'tramite'
          ? await basesysPublicApi.pagarCheckoutTramite(
              cadastro.checkout_id,
              cadastro.checkout_token,
              idemKey,
              payPayload,
            )
          : await basesysPublicApi.pagarCheckoutNexa(
              cadastro.checkout_id,
              cadastro.checkout_token,
              idemKey,
              payPayload,
            );

      setSessaoAtiva({
        sistema,
        checkoutId: cadastro.checkout_id,
        checkoutToken: cadastro.checkout_token,
        subscriptionId: pag.subscription_id || null,
        paymentId: pag.payment_id,
        metodo,
        valor: cadastro.valor,
        planoNome: cadastro.plano.nome,
        pix: pag.pix || null,
      });
    } catch (err: any) {
      if (err?.codigo === 'CATALOGO_DESATUALIZADO') {
        await carregarPlanos(sistema, planoId);
      }
      setErro(err instanceof Error ? err.message : 'Não foi possível concluir a contratação.');
    } finally {
      setEnviando(false);
    }
  }

  async function copiarPix() {
    if (!sessaoAtiva?.pix?.copia_e_cola) return;
    try {
      await navigator.clipboard.writeText(sessaoAtiva.pix.copia_e_cola);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Contratar plano BaseSys"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#11172B]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute right-4 top-4 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#F36319]">
            Contratação Oficial · BaseSys + Asaas
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
            Assinar {sistema === 'tramite' ? 'Trâmite Jurídico' : 'NexaERP'}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Valores e limites validados diretamente na BaseSys. A ativação ocorre exclusivamente após confirmação do Asaas.
          </p>
        </div>

        {/* Seletor de Sistema */}
        {!sessaoAtiva && !sucesso && (
          <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            {([
              { id: 'nexaerp', label: 'NexaERP · Varejo' },
              { id: 'tramite', label: 'Trâmite · Jurídico' },
            ] as const).map((p) => {
              const ativo = p.id === sistema;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSistema(p.id);
                    setErro(null);
                    void carregarPlanos(p.id);
                  }}
                  className={`rounded-lg py-2 px-3 text-xs font-semibold transition cursor-pointer ${
                    ativo
                      ? 'bg-white text-[#06285A] shadow-sm dark:bg-[#06285A] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}

        {sucesso ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
            <h3 className="mt-3 text-base font-bold text-emerald-900 dark:text-emerald-200">
              {sucesso}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 rounded-xl bg-[#06285A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0D3878] cursor-pointer"
            >
              Concluir
            </button>
          </div>
        ) : sessaoAtiva ? (
          <div className="space-y-4 rounded-xl border border-slate-200 p-5 text-center dark:border-white/10">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {sessaoAtiva.metodo === 'pix'
                ? 'Escaneie o QR Code Pix ou copie o código'
                : 'Cobrança registrada no Asaas'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Plano: <strong>{sessaoAtiva.planoNome}</strong> · Valor: <strong>{formatCurrencyBrl(sessaoAtiva.valor)}</strong>
            </p>
            {sessaoAtiva.metodo === 'pix' && (
              <>
                {sessaoAtiva.pix?.qr_code_base64 ? (
                  <img
                    src={`data:image/png;base64,${sessaoAtiva.pix.qr_code_base64}`}
                    alt="QR Code Pix"
                    className="mx-auto h-44 w-44 rounded-xl border border-slate-200 bg-white p-2"
                  />
                ) : (
                  <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-xl bg-slate-100 dark:bg-white/10">
                    <QrCode className="h-12 w-12 text-slate-500" />
                  </div>
                )}
                {sessaoAtiva.pix?.copia_e_cola && (
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={sessaoAtiva.pix.copia_e_cola}
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono dark:border-white/10 dark:bg-white/5"
                    />
                    <button
                      type="button"
                      onClick={() => void copiarPix()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#06285A] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiado ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                )}
                {sessaoAtiva.pix?.expira_em && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Válido até{' '}
                    <strong>
                      {new Date(sessaoAtiva.pix.expira_em).toLocaleString('pt-BR', {
                        timeZone: 'America/Fortaleza',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </strong>{' '}
                    (Fortaleza)
                  </p>
                )}
              </>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {sessaoAtiva.subscriptionId ? `Assinatura: ${sessaoAtiva.subscriptionId} · ` : ''}
              Cobrança: {sessaoAtiva.paymentId}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aguardando confirmação automática via webhook do Asaas (cobrança {sessaoAtiva.paymentId})...
            </p>
            {erro && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {erro}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void finalizar(e)} className="space-y-4">
            {/* Ciclo + Planos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Plano oficial ({sistema === 'tramite' ? 'Trâmite' : 'NexaERP'})
                </label>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold dark:bg-white/5">
                  <button
                    type="button"
                    onClick={() => setCiclo('mensal')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      ciclo === 'mensal' ? 'bg-white text-[#06285A] shadow-sm dark:bg-[#F36319] dark:text-slate-950' : 'text-slate-500'
                    }`}
                  >
                    Mensal
                  </button>
                  <button
                    type="button"
                    onClick={() => setCiclo('anual')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      ciclo === 'anual' ? 'bg-white text-[#06285A] shadow-sm dark:bg-[#F36319] dark:text-slate-950' : 'text-slate-500'
                    }`}
                  >
                    Anual
                  </button>
                </div>
              </div>

              {planosLoading ? (
                <p className="py-3 text-center text-xs text-slate-500">Carregando planos da BaseSys...</p>
              ) : planosError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{planosError}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {planos.map((pl) => {
                    const val = ciclo === 'anual' ? (pl.valor_anual != null ? Number(pl.valor_anual) : 0) : Number(pl.valor_mensal);
                    const indisponivel = !Number.isFinite(val) || val <= 0;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        disabled={indisponivel}
                        onClick={() => !indisponivel && setPlanoId(pl.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          indisponivel
                            ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                            : planoId === pl.id
                              ? 'border-[#F36319] bg-[#F36319]/5 dark:bg-[#F36319]/10 cursor-pointer'
                              : 'border-slate-200 hover:border-slate-300 dark:border-white/10 cursor-pointer'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{pl.nome}</div>
                        <div className="mt-0.5 text-sm font-extrabold text-[#06285A] dark:text-[#F36319]">
                          {indisponivel ? `Indisponível (${ciclo})` : `${formatCurrencyBrl(val)}/${ciclo === 'anual' ? 'ano' : 'mês'}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {sistema === 'nexaerp' && (
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Segmento NexaERP
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SEGMENTOS_NEXA.map((seg) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => setSegmentoCodigo(seg.id)}
                      className={`rounded-lg border px-2 py-2 text-[11px] font-semibold cursor-pointer ${
                        segmentoCodigo === seg.id
                          ? 'border-[#06285A] bg-[#06285A] text-white dark:border-[#F36319] dark:bg-[#F36319] dark:text-slate-950'
                          : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                      }`}
                    >
                      {seg.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Dados cadastrais */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {sistema === 'tramite' ? 'Razão Social / Escritório' : 'Razão Social / Empresa'}
                </span>
                <input
                  required
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">CNPJ</span>
                <input
                  required
                  value={cnpj}
                  onChange={(e) => setCnpj(formatarCNPJ(e.target.value))}
                  placeholder="00.000.000/0001-00"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Nome do Responsável</span>
                <input
                  required
                  value={responsavelNome}
                  onChange={(e) => setResponsavelNome(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">CPF do Responsável</span>
                <input
                  required
                  value={responsavelCpf}
                  onChange={(e) => setResponsavelCpf(formatarCPF(e.target.value))}
                  placeholder="000.000.000-00"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">E-mail</span>
                <input
                  type="email"
                  required
                  value={responsavelEmail}
                  onChange={(e) => setResponsavelEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">WhatsApp</span>
                <input
                  required
                  value={telefone}
                  onChange={(e) => setTelefone(formatarTelefone(e.target.value))}
                  placeholder="(83) 99999-9999"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">CEP</span>
                <input
                  required
                  value={cep}
                  onChange={(e) => {
                    const fmt = formatarCEP(e.target.value);
                    setCep(fmt);
                    const digits = fmt.replace(/\D/g, '');
                    if (digits.length === 8) void buscarViaCep(digits);
                  }}
                  placeholder="00000-000"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Rua</span>
                <input
                  required
                  value={rua}
                  onChange={(e) => setRua(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Número</span>
                  <input
                    required
                    value={numero}
                    onChange={(e) => setNumero(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Bairro</span>
                  <input
                    required
                    value={bairro}
                    onChange={(e) => setBairro(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-[80px_1fr] gap-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">UF</span>
                  <select
                    required
                    value={uf}
                    onChange={(e) => setUf(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  >
                    <option value="">UF</option>
                    {BRAZILIAN_STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Cidade</span>
                  <input
                    required
                    value={cidade}
                    onChange={(e) => setCidade(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
              </div>
            </div>

            {/* Meio de pagamento */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Meio de pagamento
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMetodo('pix')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                    metodo === 'pix'
                      ? 'border-[#06285A] bg-[#06285A] text-white dark:border-[#F36319] dark:bg-[#F36319] dark:text-slate-950'
                      : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                  }`}
                >
                  <QrCode className="h-4 w-4" /> Pix (Instantâneo)
                </button>
                <button
                  type="button"
                  onClick={() => setMetodo('cartao')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                    metodo === 'cartao'
                      ? 'border-[#06285A] bg-[#06285A] text-white dark:border-[#F36319] dark:bg-[#F36319] dark:text-slate-950'
                      : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                  }`}
                >
                  <CreditCard className="h-4 w-4" /> Cartão de Crédito
                </button>
              </div>
            </div>

            {metodo === 'cartao' && (
              <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 p-3.5 dark:border-white/10">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Número do cartão</span>
                  <input
                    required
                    value={cartaoNumero}
                    onChange={(e) => setCartaoNumero(e.target.value)}
                    placeholder="0000 0000 0000 0000"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Nome impresso</span>
                  <input
                    required
                    value={cartaoNome}
                    onChange={(e) => setCartaoNome(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Validade (MM/AA)</span>
                  <input
                    required
                    value={cartaoValidade}
                    onChange={(e) => setCartaoValidade(e.target.value)}
                    placeholder="12/29"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">CVV</span>
                  <input
                    required
                    value={cartaoCvv}
                    onChange={(e) => setCartaoCvv(e.target.value)}
                    placeholder="123"
                    maxLength={4}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                  />
                </label>
              </div>
            )}

            {erro && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                {erro}
              </div>
            )}

            <button
              type="submit"
              disabled={enviando || cicloIndisponivel}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#06285A] py-3 text-sm font-semibold text-white hover:bg-[#0D3878] dark:bg-[#F36319] dark:text-slate-950 dark:hover:bg-[#FF7A38] disabled:opacity-50 cursor-pointer"
            >
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {cicloIndisponivel
                ? 'Selecione um plano disponível'
                : metodo === 'pix'
                  ? `Gerar Pix (${formatCurrencyBrl(precoAtual)})`
                  : `Pagar com Cartão (${formatCurrencyBrl(precoAtual)})`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
