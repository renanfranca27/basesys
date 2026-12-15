import { useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, CreditCard, Loader2, QrCode, ShieldCheck, X } from 'lucide-react';
import { PRODUCTS, type BasesysProduct } from '../data/products';
import { basesysApi, tramiteApi } from '../services/basesysApi';

interface CheckoutModalProps {
  isOpen: boolean;
  defaultProductSlug?: string;
  defaultPlanName?: string;
  onClose: () => void;
}

function parsePriceNumber(priceLabel: string): number | null {
  const m = priceLabel.match(/R\$\s*([\d.,]+)/i);
  if (!m) return null;
  const num = Number(m[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(num) ? num : null;
}

export function CheckoutModal({
  isOpen,
  defaultProductSlug,
  defaultPlanName,
  onClose,
}: CheckoutModalProps) {
  const [sistemaSlug, setSistemaSlug] = useState<string>(defaultProductSlug || 'tramite');
  const produto: BasesysProduct =
    PRODUCTS.find((p) => p.slug === sistemaSlug) || PRODUCTS[0];

  const planosPagaveis = produto.plans.filter((pl) => parsePriceNumber(pl.priceLabel) !== null);
  const [planoNome, setPlanoNome] = useState<string>(
    defaultPlanName || planosPagaveis[0]?.name || produto.plans[0]?.name || '',
  );
  const [metodo, setMetodo] = useState<'pix' | 'cartao'>('pix');

  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');

  // Dados cartão
  const [cartaoNumero, setCartaoNumero] = useState('');
  const [cartaoNome, setCartaoNome] = useState('');
  const [cartaoValidade, setCartaoValidade] = useState('');
  const [cartaoCvv, setCartaoCvv] = useState('');

  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const [pixResultado, setPixResultado] = useState<{
    paymentId: string;
    qrCodeBase64?: string;
    copiaECola: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const slug = defaultProductSlug || 'tramite';
    setSistemaSlug(slug);
    const prod = PRODUCTS.find((p) => p.slug === slug) || PRODUCTS[0];
    const pagaveis = prod.plans.filter((pl) => parsePriceNumber(pl.priceLabel) !== null);
    setPlanoNome(defaultPlanName || pagaveis.find((p) => p.recommended)?.name || pagaveis[0]?.name || '');
    setErro(null);
    setSucesso(null);
    setPixResultado(null);
  }, [isOpen, defaultProductSlug, defaultPlanName]);

  useEffect(() => {
    if (!pixResultado?.paymentId || sucesso) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await basesysApi.consultarStatusPix(pixResultado.paymentId);
        const st = String(res.status || '').toUpperCase();
        if (res.pago || st === 'RECEIVED' || st === 'CONFIRMED' || st === 'PAGO') {
          window.clearInterval(timer);
          if (produto.slug === 'tramite') {
            try {
              const prov = await tramiteApi.criarEscritorio({
                escritorio: nome.trim(),
                responsavel: nome.trim(),
                email: email.trim(),
              });
              setSucesso(
                `Pagamento Pix confirmado! Escritório "${prov.escritorio.nome}" criado no Trâmite. Login: ${prov.usuario.email}${
                  prov.senha_provisoria ? ` · Senha: ${prov.senha_provisoria}` : ''
                }`,
              );
              return;
            } catch {
              /* se já existir ou API offline, confirma pagamento mesmo assim */
            }
          }
          setSucesso('Pagamento Pix confirmado! Nossa equipe e o sistema já receberam a ativação.');
        }
      } catch {
        /* ignore polling error */
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pixResultado, sucesso]);

  if (!isOpen) return null;

  const planoAtual =
    planosPagaveis.find((p) => p.name === planoNome) || planosPagaveis[0] || null;
  const valor = planoAtual ? parsePriceNumber(planoAtual.priceLabel) || 0 : 0;

  async function finalizar(e: FormEvent) {
    e.preventDefault();
    if (!planoAtual || valor <= 0) {
      setErro('Selecione um plano com valor definido para pagar online.');
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      if (metodo === 'pix') {
        const res = await basesysApi.iniciarPix({
          sistema: produto.slug,
          plano_nome: planoAtual.name,
          valor,
          nome: nome.trim(),
          cpf_cnpj: documento.replace(/\D/g, ''),
          email: email.trim(),
          telefone: telefone.replace(/\D/g, ''),
        });
        const paymentId = res.paymentId || res.id || '';
        const copiaECola = res.pixCopiaECola || res.payload || res.qrCode || res.qr_code || '';
        setPixResultado({
          paymentId,
          qrCodeBase64: res.encodedImage,
          copiaECola,
        });
      } else {
        const [mes = '', ano = ''] = cartaoValidade.split('/');
        await basesysApi.processarCartao({
          sistema: produto.slug,
          plano_nome: planoAtual.name,
          valor,
          nome: nome.trim(),
          cpf_cnpj: documento.replace(/\D/g, ''),
          email: email.trim(),
          telefone: telefone.replace(/\D/g, ''),
          cartao: {
            holderName: cartaoNome.trim(),
            number: cartaoNumero.replace(/\D/g, ''),
            expiryMonth: mes.trim(),
            expiryYear: ano.trim().length === 2 ? `20${ano.trim()}` : ano.trim(),
            ccv: cartaoCvv.trim(),
          },
        });
        if (produto.slug === 'tramite') {
          try {
            const prov = await tramiteApi.criarEscritorio({
              escritorio: nome.trim(),
              responsavel: nome.trim(),
              email: email.trim(),
            });
            setSucesso(
              `Pagamento aprovado! Escritório "${prov.escritorio.nome}" criado no Trâmite. Login: ${prov.usuario.email}${
                prov.senha_provisoria ? ` · Senha: ${prov.senha_provisoria}` : ''
              }`,
            );
            return;
          } catch {
            /* fallback */
          }
        }
        setSucesso('Pagamento com cartão aprovado! Sua assinatura foi registrada.');
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível processar o pagamento.');
    } finally {
      setEnviando(false);
    }
  }

  async function copiarPix() {
    if (!pixResultado?.copiaECola) return;
    try {
      await navigator.clipboard.writeText(pixResultado.copiaECola);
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
      <div className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#11172B]">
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
            Contratação Online · Asaas
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
            Assinar {produto.name}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Pagamento seguro via Pix ou Cartão de Crédito integrado ao gateway BaseSys.
          </p>
        </div>

        {/* Seletor de Sistema */}
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
          {PRODUCTS.map((p) => {
            const ativo = p.slug === sistemaSlug;
            return (
              <button
                key={p.slug}
                type="button"
                onClick={() => {
                  setSistemaSlug(p.slug);
                  const pag = p.plans.filter((pl) => parsePriceNumber(pl.priceLabel) !== null);
                  setPlanoNome(pag.find((pl) => pl.recommended)?.name || pag[0]?.name || '');
                  setPixResultado(null);
                  setErro(null);
                  setSucesso(null);
                }}
                className={`rounded-lg py-2 px-3 text-xs font-semibold transition cursor-pointer ${
                  ativo
                    ? 'bg-white text-[#06285A] shadow-sm dark:bg-[#06285A] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {p.name} · {p.slug === 'tramite' ? 'Jurídico' : 'Varejo'}
              </button>
            );
          })}
        </div>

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
        ) : pixResultado ? (
          <div className="space-y-4 rounded-xl border border-slate-200 p-5 text-center dark:border-white/10">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              Escaneie o QR Code Pix ou copie o código
            </div>
            {pixResultado.qrCodeBase64 ? (
              <img
                src={`data:image/png;base64,${pixResultado.qrCodeBase64}`}
                alt="QR Code Pix"
                className="mx-auto h-44 w-44 rounded-xl border border-slate-200 bg-white p-2"
              />
            ) : (
              <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-xl bg-slate-100 dark:bg-white/10">
                <QrCode className="h-12 w-12 text-slate-500" />
              </div>
            )}
            {pixResultado.copiaECola && (
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={pixResultado.copiaECola}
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
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aguardando confirmação automática do pagamento...
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void finalizar(e)} className="space-y-4">
            {/* Planos */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Plano selecionado
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {planosPagaveis.map((pl) => (
                  <button
                    key={pl.name}
                    type="button"
                    onClick={() => setPlanoNome(pl.name)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      planoAtual?.name === pl.name
                        ? 'border-[#F36319] bg-[#F36319]/5 dark:bg-[#F36319]/10'
                        : 'border-slate-200 hover:border-slate-300 dark:border-white/10'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{pl.name}</div>
                    <div className="mt-1 text-sm font-extrabold text-[#06285A] dark:text-[#F36319]">
                      {pl.priceLabel}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Dados do contratante */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {produto.slug === 'tramite' ? 'Nome / Escritório' : 'Nome / Empresa'}
                </span>
                <input
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">CPF ou CNPJ</span>
                <input
                  required
                  value={documento}
                  onChange={(e) => setDocumento(e.target.value)}
                  placeholder="Somente números"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">E-mail</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">WhatsApp</span>
                <input
                  required
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="(83) 99999-9999"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/15 dark:bg-[#0B0F1D]"
                />
              </label>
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
              disabled={enviando || !planoAtual}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#06285A] py-3 text-sm font-semibold text-white hover:bg-[#0D3878] dark:bg-[#F36319] dark:text-slate-950 dark:hover:bg-[#FF7A38] disabled:opacity-50 cursor-pointer"
            >
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {metodo === 'pix' ? `Gerar Pix (${planoAtual?.priceLabel || ''})` : `Pagar com Cartão (${planoAtual?.priceLabel || ''})`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
