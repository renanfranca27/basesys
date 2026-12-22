import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  basesysPublicApi,
  type CheckoutTramiteStatusResponse,
} from '../services/basesysApi';
import {
  formatCurrencyBrl,
  formatPixExpiration,
  normalizeQrCodeSrc,
  parsePlanoRecursos,
} from '../utils/cadastroValidation';

interface TramitePagamentoPageProps {
  checkoutId: string;
  onBackToCadastro: () => void;
  onBackHome: () => void;
}

function BasesysSidebarLogo() {
  return (
    <div className="flex items-center gap-3">
      <span className="relative h-10 w-10 overflow-hidden rounded-xl bg-[#06285A] ring-1 ring-white/25 shrink-0">
        <img
          src="/assets/aistudio/logooficial_8bf58cab.png"
          alt="Logo Basesys"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[230%] w-[230%] max-w-none -translate-x-1/2 translate-y-[-34.6%] select-none"
        />
      </span>
      <div className="flex flex-col leading-tight">
        <span className="font-display text-xl font-bold tracking-tight text-white">Basesys</span>
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-blue-200">
          Trâmite Jurídico
        </span>
      </div>
    </div>
  );
}

function createIdempotencyKey(checkoutId: string, metodo: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `trm_${checkoutId.slice(0, 8)}_${metodo}_${random}`;
}

export function TramitePagamentoPage({
  checkoutId,
  onBackToCadastro,
  onBackHome,
}: TramitePagamentoPageProps) {
  const [checkoutToken, setCheckoutToken] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutTramiteStatusResponse | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'cartao'>('pix');
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [cvv, setCvv] = useState('');
  const [cardErrors, setCardErrors] = useState<{
    cardName?: string;
    cardNumber?: string;
    expiryDate?: string;
    cvv?: string;
  }>({});

  const [isProcessing, setIsProcessing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warning' | 'error'; text: string } | null>(null);
  const [cardAguardando, setCardAguardando] = useState(false);

  const methodKeysRef = useRef<Record<string, string>>({});
  const getMethodKey = (metodo: string) => {
    if (!methodKeysRef.current[metodo]) {
      methodKeysRef.current[metodo] = createIdempotencyKey(checkoutId, metodo);
    }
    return methodKeysRef.current[metodo];
  };
  const rotateMethodKey = (metodo: string) => {
    methodKeysRef.current[metodo] = createIdempotencyKey(checkoutId, metodo);
  };

  useEffect(() => {
    let token = '';
    try {
      token = window.sessionStorage.getItem(`basesys_tramite_chk_${checkoutId}`) || '';
    } catch {
      token = '';
    }
    setCheckoutToken(token);
    if (!checkoutId || !token) {
      setLoading(false);
      setLoadError('Sessão de checkout não encontrada nesta aba. Reinicie o cadastro para gerar uma nova cobrança.');
      return;
    }

    let active = true;
    setLoading(true);
    basesysPublicApi
      .consultarCheckoutTramite(checkoutId, token)
      .then((res) => {
        if (!active) return;
        setCheckout(res);
        if (res.metodo_pagamento === 'cartao') {
          setPaymentMethod('cartao');
          if (res.status === 'pagamento_pendente') setCardAguardando(true);
        } else if (res.metodo_pagamento === 'pix') {
          setPaymentMethod('pix');
        }
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Não foi possível validar os dados da assinatura.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [checkoutId]);

  const consultarStatusAtual = useCallback(
    async (silent = false) => {
      if (!checkoutId || !checkoutToken) return;
      if (!silent) setIsProcessing(true);
      try {
        const res = await basesysPublicApi.consultarCheckoutTramite(checkoutId, checkoutToken);
        setCheckout(res);
        if (!silent) {
          if (res.status === 'pago' && res.fatura_status === 'pago') {
            setNotice(null);
          } else if (res.status === 'cancelado') {
            setNotice({
              tone: 'error',
              text: 'Esta cobrança foi cancelada. Reinicie o cadastro para gerar um novo pagamento.',
            });
          } else if (res.status === 'expirado') {
            setNotice({
              tone: 'warning',
              text: 'Esta sessão de checkout expirou. Volte ao cadastro para iniciar novamente.',
            });
          } else {
            setNotice({
              tone: 'info',
              text: 'Pagamento ainda aguardando confirmação oficial do Asaas. Assim que o webhook confirmar, seu acesso será liberado automaticamente nesta tela.',
            });
          }
        }
      } catch (err) {
        if (!silent) {
          setNotice({
            tone: 'error',
            text: err instanceof Error ? err.message : 'Erro ao consultar status do pagamento.',
          });
        }
      } finally {
        if (!silent) setIsProcessing(false);
      }
    },
    [checkoutId, checkoutToken],
  );

  // Polling automático a cada 5s enquanto houver cobrança pendente aguardando webhook
  useEffect(() => {
    if (!checkout || !checkoutToken) return;
    const isPaid = checkout.status === 'pago' && checkout.fatura_status === 'pago';
    const isDone = isPaid || checkout.status === 'cancelado' || checkout.status === 'expirado';
    const awaitingWebhook =
      checkout.status === 'pagamento_pendente' || Boolean(checkout.pix?.copia_e_cola) || cardAguardando;
    if (isDone || !awaitingWebhook) return;

    const timer = window.setInterval(() => {
      void consultarStatusAtual(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [checkout, checkoutToken, cardAguardando, consultarStatusAtual]);

  const formatCardNumber = (v: string) =>
    v.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');

  const formatExpiry = (v: string) => {
    const c = v.replace(/\D/g, '').slice(0, 4);
    return c.length <= 2 ? c : `${c.slice(0, 2)}/${c.slice(2, 4)}`;
  };

  const handleCardInput = (field: 'cardName' | 'cardNumber' | 'expiryDate' | 'cvv') => (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (field === 'cardName') setCardName(raw);
    if (field === 'cardNumber') setCardNumber(formatCardNumber(raw));
    if (field === 'expiryDate') setExpiryDate(formatExpiry(raw));
    if (field === 'cvv') setCvv(raw.replace(/\D/g, '').slice(0, 4));
    if (cardErrors[field]) setCardErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const gerarPix = async () => {
    if (!checkout || !checkoutToken || isProcessing) return;
    if (checkout.pix?.copia_e_cola) {
      await consultarStatusAtual(false);
      return;
    }
    setIsProcessing(true);
    setNotice(null);
    try {
      const res = await basesysPublicApi.pagarCheckoutTramite(
        checkoutId,
        checkoutToken,
        getMethodKey('pix'),
        { metodo: 'pix' },
      );
      setCheckout((prev) =>
        prev
          ? {
              ...prev,
              status: 'pagamento_pendente',
              metodo_pagamento: 'pix',
              pix: res.pix || prev.pix,
            }
          : prev,
      );
    } catch (err) {
      rotateMethodKey('pix');
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível gerar a cobrança PIX no Asaas.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const pagarCartao = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!checkout || !checkoutToken || isProcessing) return;

    const errs: typeof cardErrors = {};
    if (cardName.trim().length < 3) errs.cardName = 'Nome no cartão é obrigatório';
    if (cardNumber.replace(/\D/g, '').length < 13) errs.cardNumber = 'Número do cartão inválido';
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiryDate)) errs.expiryDate = 'Use MM/AA';
    if (cvv.length < 3) errs.cvv = 'CVV inválido';
    setCardErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const [mes, ano] = expiryDate.split('/');
    setIsProcessing(true);
    setNotice(null);
    try {
      await basesysPublicApi.pagarCheckoutTramite(
        checkoutId,
        checkoutToken,
        getMethodKey('cartao'),
        {
          metodo: 'cartao',
          cartao: {
            holderName: cardName.trim(),
            number: cardNumber.replace(/\D/g, ''),
            expiryMonth: mes,
            expiryYear: `20${ano}`,
            ccv: cvv,
          },
        },
      );
      setCardAguardando(true);
      setCheckout((prev) =>
        prev ? { ...prev, status: 'pagamento_pendente', metodo_pagamento: 'cartao' } : prev,
      );
      setNotice({
        tone: 'info',
        text: 'Cobrança enviada ao Asaas. Aguardando confirmação oficial do pagamento via webhook para liberar a criação do seu escritório.',
      });
    } catch (err) {
      rotateMethodKey('cartao');
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível processar o pagamento com cartão.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const copyPix = async () => {
    const code = checkout?.pix?.copia_e_cola;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard restrictions */
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-900">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#1f3fbf] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600 font-semibold">Validando dados da assinatura...</p>
        </div>
      </div>
    );
  }

  if (loadError || !checkout) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50 p-6 text-gray-900">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm border border-gray-200 text-center">
          <h1 className="text-xl font-bold text-gray-900">Checkout indisponível</h1>
          <p className="mt-2 text-sm text-gray-600 font-normal">
            {loadError || 'Não foi possível carregar os dados do pagamento.'}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={onBackToCadastro}
              className="w-full rounded-xl bg-[#1f3fbf] py-3 text-sm font-semibold text-white hover:bg-[#1a35a3] cursor-pointer"
            >
              Voltar para o cadastro
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="w-full rounded-xl border border-gray-200 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              Voltar para a página inicial
            </button>
          </div>
        </div>
      </main>
    );
  }

  const isPaid = checkout.status === 'pago' && checkout.fatura_status === 'pago';
  const frequency = checkout.ciclo_cobranca === 'anual' ? 'Ano' : 'Mês';
  const priceLabel = formatCurrencyBrl(Number(checkout.valor || 0));
  const recursos = parsePlanoRecursos(checkout.plano.recursos);
  const qrSrc = normalizeQrCodeSrc(checkout.pix?.qr_code_base64);
  const pixExpiresFormatted = formatPixExpiration(checkout.pix?.expira_em);
  const inputBase =
    'w-full min-w-0 h-12 px-4 py-3 border rounded-xl text-sm outline-none transition focus:ring-2 focus:ring-[#1f3fbf]/20 focus:border-[#1f3fbf] bg-white text-gray-900 placeholder:text-gray-400';

  return (
    <main className="min-h-screen flex bg-gray-50 text-gray-900 overflow-x-hidden">
      {/* ── SIDEBAR AZUL FIXA ── */}
      <aside className="hidden lg:flex lg:flex-col lg:justify-between lg:fixed lg:top-0 lg:left-0 lg:h-screen lg:w-[32%] bg-[#1f3fbf] p-10 text-white z-10">
        <div className="flex flex-col gap-8">
          <BasesysSidebarLogo />

          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-blue-200 mb-1">Empresa</p>
            <h1 className="text-white font-bold text-2xl leading-tight">
              {checkout.empresa.razao_social}
            </h1>
            <p className="text-blue-200 text-sm mt-1">{checkout.empresa.email}</p>
          </div>

          <div
            className="rounded-2xl p-5"
            style={{ background: 'rgba(255,255,255,0.13)', border: '1px solid rgba(255,255,255,0.22)' }}
          >
            <p className="text-blue-200 text-xs font-bold uppercase tracking-widest mb-1">
              Plano Selecionado
            </p>
            <p className="text-white font-extrabold text-xl leading-tight">{checkout.plano.nome}</p>
            <p className="text-blue-200 text-xs font-semibold mb-4">/{frequency}</p>
            <div className="border-t border-white/20 pt-4">
              <p className="text-blue-200 text-xs font-bold uppercase tracking-widest mb-1">
                Total a pagar:
              </p>
              <p className="text-white font-extrabold text-2xl">{priceLabel}</p>
            </div>
          </div>

          {recursos.length > 0 && (
            <ul className="flex flex-col gap-2.5">
              {recursos.slice(0, 6).map((item) => (
                <li key={item} className="flex items-center gap-3 text-blue-100 text-sm font-medium">
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" className="shrink-0" aria-hidden="true">
                    <circle cx="10" cy="10" r="10" fill="#60A5FA" />
                    <path d="M5.5 10.5l3 3 6-6" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-white/20 pt-5">
          <div className="flex items-center gap-2 text-blue-100 text-sm font-semibold">
            <svg width="14" height="16" viewBox="0 0 16 18" fill="none" aria-hidden="true">
              <path d="M8 1L14 4v5c0 3.5-2.5 6.5-6 7.5C2.5 15.5 0 12.5 0 9V4L8 1z" fill="rgba(255,255,255,0.85)" />
              <path d="M4.5 9l2 2 4-4" stroke="#1f3fbf" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Ambiente seguro e criptografado · © 2026 Basesys Tecnologia</span>
          </div>
        </div>
      </aside>

      {/* Ghost spacer */}
      <div className="hidden lg:block shrink-0 lg:w-[32%]" aria-hidden="true" />

      {/* ── CONTEÚDO PRINCIPAL ── */}
      <div className="flex-1 flex flex-col min-h-screen bg-gray-50 overflow-y-auto min-w-0">
        <div className="flex-1 flex flex-col justify-center px-4 py-8 md:px-8 lg:px-12 max-w-3xl w-full mx-auto">
          {/* Header mobile compacto */}
          <div className="mb-6 rounded-2xl bg-[#1f3fbf] p-5 text-white lg:hidden">
            <BasesysSidebarLogo />
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/20 pt-4">
              <div>
                <p className="text-xs text-blue-200">{checkout.plano.nome}</p>
                <p className="text-sm font-semibold">{checkout.empresa.razao_social}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-extrabold">{priceLabel}</p>
                <p className="text-xs text-blue-200">/{frequency}</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToCadastro}
            className="inline-flex items-center gap-2 text-gray-500 font-semibold text-sm mb-6 w-fit hover:text-gray-900 transition cursor-pointer"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Voltar
          </button>

          {isPaid ? (
            <div className="rounded-2xl border border-emerald-200 bg-white p-8 shadow-sm text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h2 className="text-2xl font-bold text-gray-900">Pagamento confirmado!</h2>
              <p className="mt-2 text-sm text-gray-600 font-normal">
                Sua assinatura do plano <strong>{checkout.plano.nome}</strong> ({priceLabel}/{frequency}) foi confirmada pelo Asaas para{' '}
                <strong>{checkout.empresa.razao_social}</strong>.
              </p>

              {checkout.escritorio_criado && checkout.email_acesso_status === 'enviado' ? (
                <div className="mt-6 rounded-xl bg-blue-50 border border-blue-200 p-4 text-left text-xs text-blue-900">
                  <p className="font-semibold text-sm text-blue-950">
                    Escritório criado e acesso enviado por e-mail
                  </p>
                  <p className="mt-1 font-normal">
                    Enviamos seu e-mail de login e a senha inicial para <strong>{checkout.empresa.email}</strong>. Após o primeiro acesso, recomendamos alterar sua senha em Configurações / Perfil.
                  </p>
                  <a
                    href={checkout.tramite_url || 'https://tramite.basesys.com.br'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1f3fbf] py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1a35a3]"
                  >
                    Acessar o Trâmite →
                  </a>
                </div>
              ) : checkout.escritorio_criado && checkout.email_acesso_status === 'falha' ? (
                <div className="mt-6 rounded-xl bg-amber-50 border border-amber-200 p-4 text-left text-xs text-amber-900">
                  <p className="font-semibold text-sm text-amber-950">
                    Escritório criado — reenvio de e-mail pendente
                  </p>
                  <p className="mt-1 font-normal">
                    Seu escritório foi criado com sucesso, mas houve uma falha ao enviar as credenciais para <strong>{checkout.empresa.email}</strong>. Nossa equipe de suporte BaseSys pode reenviar seu acesso com segurança a qualquer momento.
                  </p>
                </div>
              ) : checkout.url_provisionamento ? (
                <div className="mt-6 rounded-xl bg-blue-50 border border-blue-200 p-4 text-left text-xs text-blue-900">
                  <p className="font-semibold text-sm text-blue-950">
                    Autorização exclusiva liberada
                  </p>
                  <p className="mt-1 font-normal">
                    Clique no botão abaixo para acessar o Trâmite e concluir a criação do seu escritório isolado. O link é de uso único e vinculado ao seu e-mail cadastrado.
                  </p>
                  <a
                    href={checkout.url_provisionamento}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1f3fbf] py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1a35a3]"
                  >
                    Criar meu escritório no Trâmite →
                  </a>
                </div>
              ) : checkout.autorizacao_consumida ? (
                <p className="mt-6 rounded-xl bg-gray-50 border border-gray-200 p-4 text-sm text-gray-700">
                  A autorização de criação do escritório já foi utilizada. Acesse o Trâmite com seu e-mail cadastrado.
                </p>
              ) : (
                <p className="mt-6 rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">
                  Pagamento confirmado! A liberação da autorização está sendo concluída. Aguarde alguns instantes ou fale com o suporte BaseSys.
                </p>
              )}

              <button
                type="button"
                onClick={onBackHome}
                className="mt-6 inline-flex items-center justify-center rounded-xl border border-gray-200 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                Voltar ao portal Basesys
              </button>
            </div>
          ) : (
            <>
              <h2 className="text-2xl font-bold text-gray-900 mb-1">Forma de Pagamento</h2>
              <p className="text-gray-500 text-sm font-normal mb-6">
                Escolha como deseja ativar sua assinatura do Trâmite via Asaas
              </p>

              {/* Seletor de Método */}
              <div className="grid grid-cols-2 gap-3 mb-6">
                {[
                  { id: 'pix' as const, label: 'PIX' },
                  { id: 'cartao' as const, label: 'Cartão de Crédito' },
                ].map((m) => {
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(m.id);
                        setNotice(null);
                      }}
                      className={`flex items-center justify-center gap-2 py-4 rounded-xl border-2 font-semibold text-sm transition-all cursor-pointer ${
                        active
                          ? 'border-[#1f3fbf] bg-[#1f3fbf]/5 text-[#1f3fbf]'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      {m.id === 'pix' ? (
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 3h2m4 0h-2m0-2v4m-4-4h2" />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                        </svg>
                      )}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {notice && (
                <div
                  role={notice.tone === 'error' ? 'alert' : 'status'}
                  className={`rounded-xl border p-4 mb-5 text-sm font-medium ${
                    notice.tone === 'error'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : notice.tone === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  {notice.text}
                </div>
              )}

              {paymentMethod === 'pix' ? (
                <div className="flex flex-col gap-4">
                  {checkout.pix?.copia_e_cola ? (
                    <div className="border border-gray-200 rounded-2xl p-6 sm:p-8 bg-white text-center shadow-sm">
                      {qrSrc && (
                        <div className="inline-block bg-white p-2 rounded-xl shadow-sm border border-gray-100 mb-4">
                          <img src={qrSrc} alt="QR Code PIX" className="w-44 h-44 block object-contain" />
                        </div>
                      )}
                      <p className="font-bold text-gray-800 text-base mb-1">Escaneie o QR Code</p>
                      <p className="text-gray-500 text-sm font-normal leading-relaxed mb-3">
                        Aponte a câmera do seu banco para o código acima para pagar via PIX no Asaas.
                      </p>
                      {pixExpiresFormatted && (
                        <p className="text-xs font-semibold text-amber-700 mb-4">
                          Válido até: {pixExpiresFormatted}
                        </p>
                      )}
                      <div className="flex items-center gap-3 border border-gray-200 rounded-xl px-4 py-3 bg-gray-50">
                        <span className="flex-1 text-xs font-mono text-gray-600 truncate text-left">
                          {checkout.pix.copia_e_cola}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyPix()}
                          className="shrink-0 bg-[#1f3fbf] hover:bg-[#1a35a3] text-white text-xs font-bold px-4 py-2 rounded-lg transition cursor-pointer"
                        >
                          {copied ? 'Copiado!' : 'Copiar Chave'}
                        </button>
                      </div>
                      <p className="mt-4 text-xs text-gray-500 font-normal">
                        Assim que o pagamento for confirmado pelo webhook oficial do Asaas, esta tela será atualizada automaticamente.
                      </p>
                    </div>
                  ) : (
                    <div className="border border-gray-200 rounded-2xl p-8 bg-white text-center shadow-sm">
                      <p className="font-bold text-gray-800 text-base mb-2">Pagamento Instantâneo via PIX</p>
                      <p className="text-gray-500 text-sm font-normal leading-relaxed">
                        Clique no botão abaixo para gerar o QR Code oficial e a chave Copia e Cola do seu plano no Asaas.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void gerarPix()}
                    disabled={isProcessing}
                    className="w-full py-4 rounded-xl text-white font-semibold text-base flex items-center justify-center gap-2 bg-[#1f3fbf] hover:bg-[#1a35a3] disabled:opacity-60 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    {isProcessing
                      ? 'Processando...'
                      : checkout.pix?.copia_e_cola
                      ? 'Já realizei o pagamento →'
                      : 'Gerar Cobrança PIX Oficial →'}
                  </button>
                </div>
              ) : (
                <form onSubmit={pagarCartao} className="rounded-2xl bg-white p-6 shadow-sm border border-gray-200 flex flex-col gap-5">
                  <div>
                    <label htmlFor="tramite-card-number" className="block text-sm font-semibold text-gray-700 mb-2">
                      Número do Cartão <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-card-number"
                      type="text"
                      value={cardNumber}
                      onChange={handleCardInput('cardNumber')}
                      placeholder="0000 0000 0000 0000"
                      maxLength={19}
                      inputMode="numeric"
                      className={`${inputBase} ${cardErrors.cardNumber ? 'border-red-400 bg-red-50' : 'border-gray-200'} tracking-widest`}
                    />
                    {cardErrors.cardNumber && <p className="text-red-500 text-xs mt-1">{cardErrors.cardNumber}</p>}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="tramite-card-expiry" className="block text-sm font-semibold text-gray-700 mb-2">
                        Vencimento <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="tramite-card-expiry"
                        type="text"
                        value={expiryDate}
                        onChange={handleCardInput('expiryDate')}
                        placeholder="MM/AA"
                        maxLength={5}
                        inputMode="numeric"
                        className={`${inputBase} ${cardErrors.expiryDate ? 'border-red-400 bg-red-50' : 'border-gray-200'} tracking-widest`}
                      />
                      {cardErrors.expiryDate && <p className="text-red-500 text-xs mt-1">{cardErrors.expiryDate}</p>}
                    </div>

                    <div>
                      <label htmlFor="tramite-card-cvv" className="block text-sm font-semibold text-gray-700 mb-2">
                        CVV <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="tramite-card-cvv"
                        type="text"
                        value={cvv}
                        onChange={handleCardInput('cvv')}
                        placeholder="123"
                        maxLength={4}
                        inputMode="numeric"
                        className={`${inputBase} ${cardErrors.cvv ? 'border-red-400 bg-red-50' : 'border-gray-200'} tracking-widest`}
                      />
                      {cardErrors.cvv && <p className="text-red-500 text-xs mt-1">{cardErrors.cvv}</p>}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="tramite-card-name" className="block text-sm font-semibold text-gray-700 mb-2">
                      Nome no Cartão <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-card-name"
                      type="text"
                      value={cardName}
                      onChange={handleCardInput('cardName')}
                      placeholder="Como está impresso no cartão"
                      className={`${inputBase} ${cardErrors.cardName ? 'border-red-400 bg-red-50' : 'border-gray-200'}`}
                    />
                    {cardErrors.cardName && <p className="text-red-500 text-xs mt-1">{cardErrors.cardName}</p>}
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="w-full py-4 rounded-xl text-white font-semibold text-base bg-[#1f3fbf] hover:bg-[#1a35a3] disabled:opacity-60 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    {isProcessing ? 'Processando...' : 'Confirmar Pagamento →'}
                  </button>

                  {cardAguardando && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void consultarStatusAtual(false)}
                      className="w-full py-3 rounded-xl border-2 border-[#1f3fbf] bg-white text-[#1f3fbf] font-semibold text-sm hover:bg-[#1f3fbf]/5 transition cursor-pointer"
                    >
                      Verificar status do pagamento
                    </button>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
