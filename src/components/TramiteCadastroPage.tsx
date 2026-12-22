import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { basesysPublicApi, type PlanoPublicoItem } from '../services/basesysApi';
import { subscribeCatalogoPlanosAtualizado } from '../lib/planosSync';
import {
  BRAZILIAN_STATES,
  formatarCEP,
  formatarCNPJ,
  formatarCPF,
  formatarTelefone,
  formatCurrencyBrl,
  validarCNPJ,
  validarCPF,
  validarEmail,
  validarNome,
  validarTelefone,
} from '../utils/cadastroValidation';

interface TramiteCadastroPageProps {
  initialPlanId?: string;
  initialCiclo?: 'mensal' | 'anual';
  onBackHome: () => void;
  onGoToPagamento: (checkoutId: string) => void;
}

function BasesysBrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`relative overflow-hidden rounded-xl bg-[#06285A] ring-1 ring-white/25 shrink-0 ${
          compact ? 'h-9 w-9' : 'h-11 w-11'
        }`}
      >
        <img
          src="/assets/aistudio/logooficial_8bf58cab.png"
          alt="Logo Basesys"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[230%] w-[230%] max-w-none -translate-x-1/2 translate-y-[-34.6%] select-none"
        />
      </span>
      <div className="flex flex-col leading-tight">
        <span className={`font-display font-bold tracking-tight text-white ${compact ? 'text-lg' : 'text-2xl'}`}>
          Basesys
        </span>
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-blue-200">
          Trâmite Jurídico
        </span>
      </div>
    </div>
  );
}

function buildPlanSummary(plan: PlanoPublicoItem): string {
  const parts: string[] = [];
  if (plan.max_usuarios) {
    parts.push(`${plan.max_usuarios} ${plan.max_usuarios === 1 ? 'Usuário' : 'Usuários'}`);
  }
  if (plan.limites?.max_processos) parts.push(`${plan.limites.max_processos} processos`);
  if (plan.limites?.max_clientes) parts.push(`${plan.limites.max_clientes} clientes`);
  if (plan.limites?.armazenamento_gb) parts.push(`${plan.limites.armazenamento_gb} GB`);
  if (plan.descricao && plan.descricao.trim()) {
    parts.push(plan.descricao.trim());
  } else if (Array.isArray(plan.modulos_slugs) && plan.modulos_slugs.length > 0) {
    parts.push(`${plan.modulos_slugs.length} módulos jurídicos`);
  }
  return parts.join(' • ') || 'Acesso completo ao escritório jurídico';
}

export function TramiteCadastroPage({
  initialPlanId,
  initialCiclo,
  onBackHome,
  onGoToPagamento,
}: TramiteCadastroPageProps) {
  // Dados da Empresa
  const [razaoSocial, setRazaoSocial] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cep, setCep] = useState('');
  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [bairro, setBairro] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [cepLoading, setCepLoading] = useState(false);

  // Dados do Responsável
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');

  // Erros de campo
  const [razaoSocialError, setRazaoSocialError] = useState('');
  const [cnpjError, setCnpjError] = useState('');
  const [telefoneError, setTelefoneError] = useState('');
  const [cepError, setCepError] = useState('');
  const [ruaError, setRuaError] = useState('');
  const [numeroError, setNumeroError] = useState('');
  const [bairroError, setBairroError] = useState('');
  const [ufError, setUfError] = useState('');
  const [cidadeError, setCidadeError] = useState('');
  const [nomeCompletoError, setNomeCompletoError] = useState('');
  const [cpfError, setCpfError] = useState('');
  const [emailError, setEmailError] = useState('');

  // Planos reais da BaseSys
  const [isAnnual, setIsAnnual] = useState(initialCiclo === 'anual');
  const [planos, setPlanos] = useState<PlanoPublicoItem[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId || '');
  const [planosLoading, setPlanosLoading] = useState(true);
  const [planosError, setPlanosError] = useState<string | null>(null);

  // Submit
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadPlanos = useCallback(async () => {
    setPlanosLoading(true);
    setPlanosError(null);
    try {
      const res = await basesysPublicApi.listarPlanosPublicos('tramite');
      const lista = Array.isArray(res.planos) ? res.planos : [];
      setPlanos(lista);
      if (lista.length > 0) {
        setSelectedPlanId((prev) => {
          if (prev && lista.some((p) => p.id === prev)) return prev;
          const destaque = lista.find((p) => p.destaque);
          return destaque?.id || lista[0].id;
        });
      } else {
        setPlanosError('Nenhum plano ativo do Trâmite está disponível no momento.');
      }
    } catch (err) {
      setPlanosError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os planos oficiais do Trâmite.',
      );
    } finally {
      setPlanosLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlanos();
    return subscribeCatalogoPlanosAtualizado(() => {
      void loadPlanos();
    }, { sistema: 'tramite' });
  }, [loadPlanos]);

  // Se alternar para Anual e o plano selecionado não tiver valor anual válido, limpa ou seleciona um válido
  useEffect(() => {
    if (!isAnnual || !selectedPlanId) return;
    const current = planos.find((p) => p.id === selectedPlanId);
    const hasAnnual = current && current.valor_anual !== null && Number(current.valor_anual) > 0;
    if (!hasAnnual) {
      const fallback = planos.find((p) => p.valor_anual !== null && Number(p.valor_anual) > 0);
      if (fallback) setSelectedPlanId(fallback.id);
    }
  }, [isAnnual, planos, selectedPlanId]);

  const buscarViaCep = async (cepDigits: string) => {
    if (cepDigits.length !== 8) return;
    setCepLoading(true);
    setCepError('');
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`);
      const data = await res.json();
      if (data?.erro) {
        setCepError('CEP não encontrado.');
        return;
      }
      if (data.logradouro) {
        setRua(data.logradouro);
        setRuaError('');
      }
      if (data.bairro) {
        setBairro(data.bairro);
        setBairroError('');
      }
      if (data.uf) {
        setSelectedState(data.uf);
        setUfError('');
      }
      if (data.localidade) {
        setSelectedCity(data.localidade);
        setCidadeError('');
      }
    } catch {
      setCepError('Não foi possível consultar o CEP automaticamente.');
    } finally {
      setCepLoading(false);
    }
  };

  const handleCepChange = (e: ChangeEvent<HTMLInputElement>) => {
    const formatted = formatarCEP(e.target.value);
    setCep(formatted);
    setCepError('');
    const digits = formatted.replace(/\D/g, '');
    if (digits.length === 8) {
      void buscarViaCep(digits);
    }
  };

  const handleRazaoSocialBlur = () => {
    setRazaoSocialError(
      razaoSocial.trim().length > 0 && razaoSocial.trim().length < 3
        ? 'Razão Social deve ter pelo menos 3 caracteres.'
        : '',
    );
  };

  const handleCnpjBlur = () => {
    setCnpjError(cnpj.trim() && !validarCNPJ(cnpj) ? 'CNPJ inválido.' : '');
  };

  const handleTelefoneBlur = () => {
    setTelefoneError(telefone.trim() && !validarTelefone(telefone) ? 'Telefone inválido.' : '');
  };

  const handleCepBlur = () => {
    const digits = cep.replace(/\D/g, '');
    setCepError(digits.length > 0 && digits.length !== 8 ? 'CEP inválido.' : '');
  };

  const handleRuaBlur = () => {
    setRuaError(rua.trim().length > 0 && rua.trim().length < 3 ? 'Rua deve ter pelo menos 3 caracteres.' : '');
  };

  const handleNumeroBlur = () => {
    setNumeroError(numero.trim().length === 0 ? '' : '');
  };

  const handleBairroBlur = () => {
    setBairroError(
      bairro.trim().length > 0 && bairro.trim().length < 2
        ? 'Bairro deve ter pelo menos 2 caracteres.'
        : '',
    );
  };

  const handleNomeCompletoBlur = () => {
    setNomeCompletoError(nomeCompleto.trim() && !validarNome(nomeCompleto) ? 'Nome Completo inválido.' : '');
  };

  const handleCpfBlur = () => {
    setCpfError(cpf.trim() && !validarCPF(cpf) ? 'CPF inválido.' : '');
  };

  const handleEmailBlur = () => {
    setEmailError(email.trim() && !validarEmail(email) ? 'E-mail inválido.' : '');
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    const erros: string[] = [];
    if (razaoSocial.trim().length < 3) {
      setRazaoSocialError('Razão Social deve ter pelo menos 3 caracteres.');
      erros.push('Razão Social deve ter pelo menos 3 caracteres.');
    } else setRazaoSocialError('');

    if (!validarCNPJ(cnpj)) {
      setCnpjError('CNPJ inválido.');
      erros.push('CNPJ inválido.');
    } else setCnpjError('');

    if (!validarTelefone(telefone)) {
      setTelefoneError('Telefone inválido.');
      erros.push('Telefone inválido.');
    } else setTelefoneError('');

    if (cep.replace(/\D/g, '').length !== 8) {
      setCepError('CEP inválido.');
      erros.push('CEP inválido.');
    } else setCepError('');

    if (rua.trim().length < 3) {
      setRuaError('Rua deve ter pelo menos 3 caracteres.');
      erros.push('Rua deve ter pelo menos 3 caracteres.');
    } else setRuaError('');

    if (!numero.trim()) {
      setNumeroError('Número é obrigatório.');
      erros.push('Número é obrigatório.');
    } else setNumeroError('');

    if (bairro.trim().length < 2) {
      setBairroError('Bairro deve ter pelo menos 2 caracteres.');
      erros.push('Bairro deve ter pelo menos 2 caracteres.');
    } else setBairroError('');

    if (!selectedState) {
      setUfError('UF é obrigatório.');
      erros.push('UF é obrigatório.');
    } else setUfError('');

    if (selectedCity.trim().length < 2) {
      setCidadeError('Cidade é obrigatória.');
      erros.push('Cidade é obrigatória.');
    } else setCidadeError('');

    if (!validarNome(nomeCompleto)) {
      setNomeCompletoError('Nome Completo inválido.');
      erros.push('Nome Completo inválido.');
    } else setNomeCompletoError('');

    if (!validarCPF(cpf)) {
      setCpfError('CPF inválido.');
      erros.push('CPF inválido.');
    } else setCpfError('');

    if (!validarEmail(email)) {
      setEmailError('E-mail inválido.');
      erros.push('E-mail inválido.');
    } else setEmailError('');

    const planoAtual = planos.find((p) => p.id === selectedPlanId);
    if (!planoAtual) {
      erros.push('Selecione um plano para continuar.');
    } else if (isAnnual && (planoAtual.valor_anual === null || Number(planoAtual.valor_anual) <= 0)) {
      erros.push('O plano selecionado não possui cobrança anual disponível.');
    } else if (!isAnnual && Number(planoAtual.valor_mensal) <= 0) {
      erros.push('O plano selecionado não possui valor mensal disponível.');
    }

    if (erros.length > 0) {
      setSubmitError(erros.join('\n'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await basesysPublicApi.criarCadastroTramite({
        razao_social: razaoSocial.trim(),
        cnpj: cnpj.replace(/\D/g, ''),
        telefone: telefone.replace(/\D/g, ''),
        cep: cep.replace(/\D/g, ''),
        rua: rua.trim(),
        numero: numero.trim(),
        complemento: complemento.trim() || undefined,
        bairro: bairro.trim(),
        uf: selectedState,
        cidade: selectedCity.trim(),
        responsavel_nome: nomeCompleto.trim(),
        responsavel_cpf: cpf.replace(/\D/g, ''),
        responsavel_email: email.trim().toLowerCase(),
        plano_id: planoAtual!.id,
        ciclo_cobranca: isAnnual ? 'anual' : 'mensal',
        valor_esperado: isAnnual ? Number(planoAtual!.valor_anual) : Number(planoAtual!.valor_mensal),
      });

      try {
        window.sessionStorage.setItem(`basesys_tramite_chk_${res.checkout_id}`, res.checkout_token);
      } catch {
        // Fallback: se sessionStorage estiver indisponível, reporta erro claro
      }

      onGoToPagamento(res.checkout_id);
    } catch (err: any) {
      if (err?.codigo === 'CATALOGO_DESATUALIZADO') {
        await loadPlanos();
      }
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir o cadastro. Verifique os dados e tente novamente.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen bg-gray-50 text-gray-900 overflow-x-hidden">
      {/* ── SIDEBAR AZUL FIXA (Desktop) ── */}
      <aside className="hidden lg:flex lg:flex-col lg:justify-between lg:fixed lg:top-0 lg:left-0 lg:h-screen lg:w-[40%] bg-[#1f3fbf] p-12 text-white">
        <div>
          <button
            type="button"
            onClick={onBackHome}
            className="mb-12 inline-flex cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-xl"
            aria-label="Voltar para a página inicial da Basesys"
          >
            <BasesysBrandLogo />
          </button>

          <h1 className="text-4xl font-bold leading-tight tracking-tight text-white">
            Gestão jurídica profissional para o seu escritório.
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-blue-100">
            Junte-se aos escritórios que usam o Trâmite para controlar prazos, processos e honorários com segurança.
          </p>
        </div>

        <p className="text-sm text-blue-100/90">© 2026 Basesys Tecnologia</p>
      </aside>

      {/* Ghost spacer matching fixed sidebar */}
      <div className="hidden lg:block lg:w-[40%] shrink-0" aria-hidden="true" />

      {/* ── CONTEÚDO DIREITO SCROLLÁVEL ── */}
      <div className="flex-1 flex min-h-screen flex-col bg-gray-50 p-4 md:p-8 lg:p-10 font-medium min-w-0">
        <div className="mx-auto w-full max-w-2xl flex-1">
          {/* Header compacto no Mobile */}
          <div className="mb-6 flex items-center justify-between rounded-2xl bg-[#1f3fbf] p-4 text-white lg:hidden">
            <BasesysBrandLogo compact />
          </div>

          {/* Botão Voltar */}
          <button
            type="button"
            onClick={onBackHome}
            className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 transition-colors hover:text-gray-900 cursor-pointer font-medium"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Voltar
          </button>

          {/* Cabeçalho da Página */}
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-gray-900">Cadastre sua Empresa</h2>
            <p className="mt-2 text-gray-500 font-light">
              Preencha os dados abaixo para criar sua conta e iniciar a contratação do Trâmite.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            {/* Card 1 — Dados da Empresa */}
            <div className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="mb-6 flex items-center gap-2 text-gray-900">
                <svg className="h-5 w-5 text-[#1f3fbf]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
                <h3 className="font-semibold">Dados da Empresa</h3>
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="tramite-razao-social" className="mb-1.5 block text-sm text-gray-500 font-light">
                    Razão Social/Nome Fantasia <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="tramite-razao-social"
                    type="text"
                    placeholder="Ex: Silva & Associados Advocacia"
                    value={razaoSocial}
                    onChange={(e) => setRazaoSocial(e.target.value)}
                    onBlur={handleRazaoSocialBlur}
                    required
                    className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                  />
                  {razaoSocialError && <p className="mt-1 text-sm text-red-500">{razaoSocialError}</p>}
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label htmlFor="tramite-cnpj" className="mb-1.5 block text-sm text-gray-500 font-light">
                      CNPJ <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-cnpj"
                      type="text"
                      placeholder="00.000.000/0001-00"
                      value={cnpj}
                      onChange={(e) => setCnpj(formatarCNPJ(e.target.value))}
                      onBlur={handleCnpjBlur}
                      inputMode="numeric"
                      required
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                    {cnpjError && <p className="mt-1 text-sm text-red-500">{cnpjError}</p>}
                  </div>

                  <div>
                    <label htmlFor="tramite-telefone" className="mb-1.5 block text-sm text-gray-500 font-light">
                      Telefone/WhatsApp <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                      </svg>
                      <input
                        id="tramite-telefone"
                        type="tel"
                        placeholder="(00) 00000-0000"
                        value={telefone}
                        onChange={(e) => setTelefone(formatarTelefone(e.target.value))}
                        onBlur={handleTelefoneBlur}
                        inputMode="tel"
                        required
                        className="w-full rounded-lg border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                      />
                    </div>
                    {telefoneError && <p className="mt-1 text-sm text-red-500">{telefoneError}</p>}
                  </div>

                  <div>
                    <label htmlFor="tramite-cep" className="mb-1.5 block text-sm text-gray-500 font-light">
                      CEP <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="tramite-cep"
                        type="text"
                        placeholder="00000-000"
                        value={cep}
                        onChange={handleCepChange}
                        onBlur={handleCepBlur}
                        maxLength={9}
                        inputMode="numeric"
                        required
                        className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                      />
                      {cepLoading && (
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">
                          Buscando...
                        </span>
                      )}
                    </div>
                    {cepError && <p className="mt-1 text-sm text-red-500">{cepError}</p>}
                  </div>
                </div>

                <div>
                  <label htmlFor="tramite-rua" className="mb-1.5 block text-sm text-gray-500 font-light">
                    Rua <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="tramite-rua"
                    type="text"
                    placeholder="Ex: Manoel Correia"
                    value={rua}
                    onChange={(e) => setRua(e.target.value)}
                    onBlur={handleRuaBlur}
                    required
                    className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                  />
                  {ruaError && <p className="mt-1 text-sm text-red-500">{ruaError}</p>}
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label htmlFor="tramite-numero" className="mb-1.5 block text-sm text-gray-500 font-light">
                      Número <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-numero"
                      type="text"
                      placeholder="Ex: 123"
                      value={numero}
                      onChange={(e) => setNumero(e.target.value)}
                      onBlur={handleNumeroBlur}
                      required
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                    {numeroError && <p className="mt-1 text-sm text-red-500">{numeroError}</p>}
                  </div>

                  <div>
                    <label htmlFor="tramite-complemento" className="mb-1.5 block text-sm text-gray-500 font-light">
                      Complemento
                    </label>
                    <input
                      id="tramite-complemento"
                      type="text"
                      placeholder="Ex: Sala 402"
                      value={complemento}
                      onChange={(e) => setComplemento(e.target.value)}
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="tramite-bairro" className="mb-1.5 block text-sm text-gray-500 font-light">
                      Bairro <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-bairro"
                      type="text"
                      placeholder="Ex: Centro"
                      value={bairro}
                      onChange={(e) => setBairro(e.target.value)}
                      onBlur={handleBairroBlur}
                      required
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                    {bairroError && <p className="mt-1 text-sm text-red-500">{bairroError}</p>}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="tramite-uf" className="mb-1.5 block text-sm text-gray-500 font-light">
                      UF <span className="text-red-500">*</span>
                    </label>
                    <select
                      id="tramite-uf"
                      value={selectedState}
                      onChange={(e) => {
                        setSelectedState(e.target.value);
                        setUfError('');
                      }}
                      required
                      className="w-full appearance-none rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    >
                      <option value="">Selecionar UF</option>
                      {BRAZILIAN_STATES.map((state) => (
                        <option key={state} value={state}>
                          {state}
                        </option>
                      ))}
                    </select>
                    {ufError && <p className="mt-1 text-sm text-red-500">{ufError}</p>}
                  </div>

                  <div>
                    <label htmlFor="tramite-cidade" className="mb-1.5 block text-sm text-gray-500 font-light">
                      Cidade <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                      <input
                        id="tramite-cidade"
                        type="text"
                        placeholder="Selecionar cidade"
                        value={selectedCity}
                        onChange={(e) => {
                          setSelectedCity(e.target.value);
                          setCidadeError('');
                        }}
                        required
                        className="w-full rounded-lg border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                      />
                    </div>
                    {cidadeError && <p className="mt-1 text-sm text-red-500">{cidadeError}</p>}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2 — Dados do Responsável */}
            <div className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="mb-6 flex items-center gap-2 text-gray-900">
                <svg className="h-5 w-5 text-[#1f3fbf]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                <h3 className="font-semibold">Dados do Responsável</h3>
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="tramite-responsavel-nome" className="mb-1.5 block text-sm text-gray-500 font-light">
                    Nome Completo <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="tramite-responsavel-nome"
                    type="text"
                    placeholder="Ex: João da Silva"
                    value={nomeCompleto}
                    onChange={(e) => setNomeCompleto(e.target.value)}
                    onBlur={handleNomeCompletoBlur}
                    required
                    className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                  />
                  {nomeCompletoError && <p className="mt-1 text-sm text-red-500">{nomeCompletoError}</p>}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="tramite-cpf" className="mb-1.5 block text-sm text-gray-500 font-light">
                      CPF <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-cpf"
                      type="text"
                      placeholder="000.000.000-00"
                      value={cpf}
                      onChange={(e) => setCpf(formatarCPF(e.target.value))}
                      onBlur={handleCpfBlur}
                      inputMode="numeric"
                      required
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                    {cpfError && <p className="mt-1 text-sm text-red-500">{cpfError}</p>}
                  </div>

                  <div>
                    <label htmlFor="tramite-email" className="mb-1.5 block text-sm text-gray-500 font-light">
                      E-mail <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="tramite-email"
                      type="email"
                      placeholder="seuemail@dominio.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={handleEmailBlur}
                      required
                      className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1f3fbf] focus:outline-none focus:ring-2 focus:ring-[#1f3fbf]/20"
                    />
                    {emailError && <p className="mt-1 text-sm text-red-500">{emailError}</p>}
                  </div>
                </div>

                {/* Aviso Informativo de Primeiro Acesso */}
                <div className="rounded-xl bg-blue-50 border border-blue-200/80 p-4 text-xs text-blue-900 flex items-start gap-3 mt-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[#1f3fbf]">
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-blue-950 text-sm">Primeiro acesso automatizado</p>
                    <p className="mt-0.5 text-blue-800 leading-relaxed font-normal">
                      Não é necessário criar uma senha agora. Após a confirmação oficial do pagamento pelo gateway Asaas, liberaremos o link seguro exclusivo para você criar e configurar seu escritório no Trâmite.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 3 — Tipo de Negócio (Módulo) — Card único pré-selecionado conforme aprovado */}
            <div className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="mb-6 flex items-center gap-2 text-gray-900">
                <svg className="h-5 w-5 text-[#1f3fbf]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <h3 className="font-semibold">
                  Tipo de Negócio (Módulo) <span className="text-red-500">*</span>
                </h3>
              </div>

              <div className="rounded-xl border-2 border-[#1f3fbf] bg-[#1f3fbf]/5 p-4 text-left flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1f3fbf] text-white">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-[#1f3fbf]">Escritório de Advocacia / Jurídico</p>
                    <span className="rounded bg-[#1f3fbf] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      Selecionado
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-600 font-normal">
                    Módulo completo Trâmite para gestão de processos, prazos em dias úteis, intimações PJe/DJEN, atendimento por WhatsApp e honorários com banco isolado (RLS).
                  </p>
                </div>
              </div>
            </div>

            {/* Card 4 — Escolha seu Plano */}
            <div className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="mb-6 flex items-center justify-between gap-4">
                <h3 className="font-semibold text-gray-900">
                  Escolha seu Plano <span className="text-red-500">*</span>
                </h3>
                <div className="flex items-center gap-3">
                  <span className={`text-sm ${!isAnnual ? 'font-medium text-gray-900' : 'text-gray-500'}`}>
                    Mensal
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isAnnual}
                    aria-label="Alternar entre cobrança mensal e anual"
                    onClick={() => setIsAnnual((prev) => !prev)}
                    className={`relative h-6 w-11 rounded-full transition-colors cursor-pointer ${
                      isAnnual ? 'bg-[#1f3fbf]' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-0 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        isAnnual ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <span className={`text-sm ${isAnnual ? 'font-medium text-gray-900' : 'text-gray-500'}`}>
                    Anual
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {planosLoading && (
                  <p className="py-4 text-center text-sm text-gray-500">
                    Carregando planos do catálogo oficial...
                  </p>
                )}

                {!planosLoading && planosError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center justify-between gap-3"
                  >
                    <span>{planosError}</span>
                    <button
                      type="button"
                      onClick={() => void loadPlanos()}
                      className="shrink-0 rounded-lg bg-[#1f3fbf] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1a35a3] cursor-pointer"
                    >
                      Tentar novamente
                    </button>
                  </div>
                )}

                {!planosLoading &&
                  !planosError &&
                  planos.map((plan) => {
                    const annualValue =
                      plan.valor_anual !== null && plan.valor_anual !== undefined
                        ? Number(plan.valor_anual)
                        : null;
                    const monthlyValue = Number(plan.valor_mensal);
                    const unavailableForCycle = isAnnual
                      ? annualValue === null || !Number.isFinite(annualValue) || annualValue <= 0
                      : !Number.isFinite(monthlyValue) || monthlyValue <= 0;
                    const price = isAnnual ? annualValue ?? 0 : monthlyValue;
                    const isSelected = selectedPlanId === plan.id && !unavailableForCycle;

                    return (
                      <button
                        key={plan.id}
                        type="button"
                        disabled={unavailableForCycle}
                        onClick={() => !unavailableForCycle && setSelectedPlanId(plan.id)}
                        className={`flex w-full items-center justify-between gap-4 rounded-xl border-2 p-4 text-left transition-all ${
                          unavailableForCycle
                            ? 'border-gray-200 bg-gray-50 opacity-60 cursor-not-allowed'
                            : isSelected
                            ? 'border-[#1f3fbf] bg-[#1f3fbf]/5 cursor-pointer'
                            : 'border-gray-200 bg-white hover:border-[#1f3fbf]/50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className={`font-medium ${isSelected ? 'text-[#1f3fbf]' : 'text-gray-900'}`}>
                              {plan.nome}
                            </p>
                            {plan.destaque && (
                              <span className="rounded bg-green-500 px-2 py-0.5 text-[11px] font-medium text-white">
                                RECOMENDADO
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-gray-500 font-normal">
                            {unavailableForCycle
                              ? isAnnual
                                ? 'Valor anual indisponível para este plano.'
                                : 'Valor mensal indisponível.'
                              : buildPlanSummary(plan)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right font-light">
                          {unavailableForCycle ? (
                            <p className="text-xs font-medium text-gray-500">Indisponível</p>
                          ) : (
                            <>
                              <p className={`text-lg font-bold ${isSelected ? 'text-[#1f3fbf]' : 'text-gray-900'}`}>
                                {formatCurrencyBrl(price, false)}
                              </p>
                              <p className="text-xs text-gray-500 font-light">
                                {isAnnual ? '/ano' : '/mês'}
                              </p>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 whitespace-pre-line font-normal"
              >
                {submitError}
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting || planosLoading || planos.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1f3fbf] py-4 text-base font-semibold text-white transition-colors hover:bg-[#1a35a3] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? 'Finalizando Cadastro...' : 'Finalizar Cadastro'}
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </button>

            <p className="text-center text-xs text-gray-500 pb-10 font-normal">
              Ao clicar em finalizar, você concorda com nossos{' '}
              <a href="#/" onClick={(e) => e.preventDefault()} className="text-[#1f3fbf] hover:underline">
                Termos de Uso
              </a>{' '}
              e{' '}
              <a href="#/" onClick={(e) => e.preventDefault()} className="text-[#1f3fbf] hover:underline">
                Política de Privacidade
              </a>
              .
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
