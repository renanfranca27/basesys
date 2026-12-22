// Teste de integração local: Cadastro Público + Checkout Asaas + Liberação por Webhook (Trâmite -> BaseSys)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

const SECRETS_KEY_HEX = crypto.randomBytes(32).toString('hex');
const ASAAS_KEY = '$aact_hmlg_teste_basesys_tramite_0001';
const ASAAS_WEBHOOK_TOKEN = 'whsec_teste_basesys_tramite_0001';

process.env.BASESYS_SECRETS_KEY = SECRETS_KEY_HEX;
process.env.ASAAS_API_KEY = ASAAS_KEY;
process.env.ASAAS_API_URL = 'https://api-sandbox.asaas.com/v3';
process.env.ASAAS_WEBHOOK_TOKEN = ASAAS_WEBHOOK_TOKEN;
process.env.TRAMITE_PUBLIC_URL = 'https://tramite.basesys.com.br';
process.env.TRAMITE_BASESYS_KEY = 'tramite-key-teste';

const { createBaseSysServer } = await import('../server.js');

const PLANO_ESSENCIAL_ID = '11111111-1111-4111-8111-111111111101';
const PLANO_ESCRITORIO_ID = '11111111-1111-4111-8111-111111111102';
const PLANO_SEM_ANUAL_ID = '11111111-1111-4111-8111-111111111103';

// Geradores válidos de CPF/CNPJ para teste
const VALID_CNPJ = '11222333000181';
const VALID_CPF = '52998224725';

function createFakeDb() {
  const state = {
    sistemas: [{ codigo: 'tramite', ativo: true }, { codigo: 'nexaerp', ativo: true }],
    planos: [
      {
        id: PLANO_ESSENCIAL_ID,
        sistema: 'tramite',
        codigo: 'tramite-essencial',
        nome: 'Trâmite Essencial',
        descricao: 'Prazos, processos e clientes',
        valor_mensal: 197,
        valor_anual: 1970,
        destaque: false,
        ativo: true,
        max_usuarios: 3,
        recursos: 'Painel de prazos\nMonitoramento DJEN\nSuporte nacional',
        modulos_slugs: ['radar', 'processos', 'clientes'],
        limites: { max_usuarios: 3 },
        ordem: 1,
      },
      {
        id: PLANO_ESCRITORIO_ID,
        sistema: 'tramite',
        codigo: 'tramite-escritorio',
        nome: 'Trâmite Escritório',
        descricao: 'Equipes, WhatsApp e financeiro',
        valor_mensal: 347,
        valor_anual: 3470,
        destaque: true,
        ativo: true,
        max_usuarios: 10,
        recursos: 'Todos os recursos Essencial\nWhatsApp multi-equipe\nFinanceiro de honorários',
        modulos_slugs: ['radar', 'processos', 'clientes', 'whatsapp', 'financeiro'],
        limites: { max_usuarios: 10 },
        ordem: 2,
      },
      {
        id: PLANO_SEM_ANUAL_ID,
        sistema: 'tramite',
        codigo: 'tramite-mensal-only',
        nome: 'Trâmite Só Mensal',
        descricao: 'Apenas cobrança mensal',
        valor_mensal: 99,
        valor_anual: null,
        destaque: false,
        ativo: true,
        max_usuarios: 1,
        recursos: 'Acesso básico',
        modulos_slugs: ['radar'],
        limites: { max_usuarios: 1 },
        ordem: 3,
      },
    ],
    clientes: [],
    vinculos: [],
    assinaturas: [],
    faturas: [],
    checkouts: [],
    autorizacoes: [],
    auditoria: [],
    logs: [],
  };

  async function query(sqlRaw, params = []) {
    const sql = String(sqlRaw).replace(/\s+/g, ' ').trim();
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }] };
    }
    if (sql.includes('FROM public.basesys_gateway_credenciais')) {
      return { rows: [] };
    }
    if (sql.includes('SELECT codigo FROM public.basesys_sistemas')) {
      const sis = state.sistemas.find((s) => s.codigo === params[0] && s.ativo);
      return { rows: sis ? [sis] : [] };
    }
    if (sql.includes('FROM public.basesys_planos WHERE sistema = $1 AND ativo = true')) {
      return { rows: state.planos.filter((p) => p.sistema === params[0] && p.ativo) };
    }
    if (sql.includes('FROM public.basesys_planos WHERE id = $1 AND sistema = \'tramite\' AND ativo = true')) {
      const p = state.planos.find((x) => x.id === params[0] && x.sistema === 'tramite' && x.ativo);
      return { rows: p ? [p] : [] };
    }
    if (sql.includes('FROM public.basesys_clientes WHERE documento = $1')) {
      const c = state.clientes.find((x) => x.documento === params[0]);
      return { rows: c ? [c] : [] };
    }
    if (sql.includes('FROM public.basesys_clientes WHERE lower(email) = $1')) {
      const c = state.clientes.find((x) => x.email.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: c ? [c] : [] };
    }
    if (sql.includes("FROM public.basesys_assinaturas WHERE sistema = 'tramite' AND status = 'ativa'")) {
      const found = state.assinaturas.find(
        (a) =>
          a.sistema === 'tramite' &&
          a.status === 'ativa' &&
          (a.cliente_id === params[0] ||
            a.cliente_documento === params[1] ||
            a.cliente_email.toLowerCase() === String(params[2]).toLowerCase()),
      );
      return { rows: found ? [{ '?column?': 1 }] : [] };
    }
    if (sql.includes("FROM public.basesys_cliente_vinculos WHERE cliente_id = $1 AND sistema = 'tramite' AND status = 'ativo'")) {
      const found = state.vinculos.find(
        (v) =>
          v.cliente_id === params[0] &&
          v.sistema === 'tramite' &&
          v.status === 'ativo' &&
          !String(v.externo_id).startsWith('pendente:'),
      );
      return { rows: found ? [{ '?column?': 1 }] : [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_clientes')) {
      const row = {
        id: crypto.randomUUID(),
        nome: params[0],
        razao_social: params[0],
        documento: params[1],
        email: params[2],
        telefone: params[3],
        ativo: true,
        criado_em: new Date().toISOString(),
      };
      state.clientes.push(row);
      return { rows: [row] };
    }
    if (sql.startsWith('UPDATE public.basesys_clientes')) {
      const c = state.clientes.find((x) => x.id === params[0]);
      if (c) {
        c.nome = params[1];
        c.razao_social = params[1];
        if (params[2]) c.telefone = params[2];
      }
      return { rows: c ? [c] : [] };
    }
    if (sql.includes("FROM public.basesys_cliente_vinculos WHERE cliente_id = $1 AND sistema = 'tramite' AND externo_id = $2")) {
      const v = state.vinculos.find((x) => x.cliente_id === params[0] && x.sistema === 'tramite' && x.externo_id === params[1]);
      return { rows: v ? [v] : [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_cliente_vinculos')) {
      const row = {
        id: crypto.randomUUID(),
        cliente_id: params[0],
        sistema: 'tramite',
        externo_id: params[1],
        externo_nome: params[2],
        status: 'suspenso',
        criado_em: new Date().toISOString(),
      };
      state.vinculos.push(row);
      return { rows: [row] };
    }
    if (sql.startsWith('UPDATE public.basesys_cliente_vinculos SET externo_nome = $2')) {
      const v = state.vinculos.find((x) => x.id === params[0]);
      if (v) {
        v.externo_nome = params[1];
        v.status = 'suspenso';
      }
      return { rows: v ? [v] : [] };
    }
    if (sql.startsWith("UPDATE public.basesys_cliente_vinculos SET status = 'ativo'")) {
      const v = state.vinculos.find((x) => x.id === params[0]);
      if (v) v.status = 'ativo';
      return { rows: v ? [v] : [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_assinaturas')) {
      const row = {
        id: crypto.randomUUID(),
        sistema: 'tramite',
        plano_id: params[0],
        cliente_id: params[1],
        cliente_externo_id: params[2],
        cliente_nome: params[3],
        cliente_documento: params[4],
        cliente_email: params[5],
        status: 'pendente',
        ciclo_cobranca: params[6],
        valor_mensal: params[7],
        valor_contratado: params[8],
        modulos_slugs: params[9],
        limites: JSON.parse(params[10] || '{}'),
        sync_estado: 'pendente',
        asaas_customer_id: null,
        criado_em: new Date().toISOString(),
      };
      state.assinaturas.push(row);
      return { rows: [row] };
    }
    if (sql.startsWith('SELECT * FROM public.basesys_assinaturas WHERE id = $1')) {
      const a = state.assinaturas.find((x) => x.id === params[0]);
      return { rows: a ? [a] : [] };
    }
    if (sql.startsWith("UPDATE public.basesys_assinaturas SET status = 'ativa'")) {
      const a = state.assinaturas.find((x) => x.id === params[0] && ['pendente', 'suspensa'].includes(x.status));
      if (a) a.status = 'ativa';
      return { rows: a ? [a] : [] };
    }
    if (sql.startsWith('UPDATE public.basesys_assinaturas SET asaas_customer_id = $2')) {
      const a = state.assinaturas.find((x) => x.id === params[0]);
      if (a) a.asaas_customer_id = params[1];
      return { rows: a ? [a] : [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_faturas')) {
      const row = {
        id: crypto.randomUUID(),
        assinatura_id: params[0],
        sistema: 'tramite',
        cliente_externo_id: params[1],
        cliente_nome: params[2],
        cliente_email: params[3],
        descricao: params[4],
        valor: params[5],
        metodo: 'pix',
        status: 'pendente',
        asaas_payment_id: null,
        vencimento: params[6],
        pago_em: null,
        criado_em: new Date().toISOString(),
      };
      state.faturas.push(row);
      return { rows: [row] };
    }
    if (sql.startsWith('SELECT * FROM public.basesys_faturas WHERE asaas_payment_id = $1')) {
      const f =
        state.faturas.find((x) => x.asaas_payment_id === params[0]) ||
        (params[1] ? state.faturas.find((x) => x.id === params[1]) : null);
      return { rows: f ? [f] : [] };
    }
    if (sql.startsWith('UPDATE public.basesys_faturas SET asaas_payment_id = $2, metodo = $3')) {
      const f = state.faturas.find((x) => x.id === params[0]);
      if (f) {
        f.asaas_payment_id = params[1];
        f.metodo = params[2];
      }
      return { rows: f ? [f] : [] };
    }
    if (sql.startsWith("UPDATE public.basesys_faturas SET status = 'pago'")) {
      const f = state.faturas.find(
        (x) =>
          x.id === params[0] &&
          ['pendente', 'vencida'].includes(x.status) &&
          (!x.asaas_payment_id || x.asaas_payment_id === params[1]),
      );
      if (f) {
        f.status = 'pago';
        f.asaas_payment_id = params[1];
        f.pago_em = f.pago_em || new Date().toISOString();
        return { rows: [f] };
      }
      return { rows: [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_checkout_sessoes')) {
      const row = {
        id: crypto.randomUUID(),
        sistema: 'tramite',
        checkout_token_hash: params[0],
        status: 'aguardando_pagamento',
        cliente_id: params[1],
        vinculo_id: params[2],
        assinatura_id: params[3],
        fatura_id: params[4],
        plano_id: params[5],
        ciclo_cobranca: params[6],
        valor: params[7],
        metodo_pagamento: null,
        asaas_customer_id: null,
        asaas_payment_id: null,
        pix_payload: null,
        pix_qr_code_base64: null,
        pix_expira_em: null,
        dados_cadastro: JSON.parse(params[8] || '{}'),
        autorizacao_id: null,
        autorizacao_token_enc: null,
        pago_em: null,
        expira_em: params[9],
        criado_em: new Date().toISOString(),
      };
      state.checkouts.push(row);
      return { rows: [row] };
    }
    if (sql.includes('FROM public.basesys_checkout_sessoes s') && sql.includes('LEFT JOIN public.basesys_tramite_autorizacoes')) {
      const s = state.checkouts.find((x) => x.id === params[0] && x.sistema === 'tramite');
      if (!s) return { rows: [] };
      const f = state.faturas.find((x) => x.id === s.fatura_id);
      const p = state.planos.find((x) => x.id === s.plano_id);
      const a = s.autorizacao_id ? state.autorizacoes.find((x) => x.id === s.autorizacao_id) : null;
      return {
        rows: [
          {
            ...s,
            fatura_status: f?.status || 'pendente',
            plano_nome: p?.nome || '',
            plano_descricao: p?.descricao || null,
            plano_recursos: p?.recursos || null,
            plano_max_usuarios: p?.max_usuarios || null,
            autorizacao_status: a?.status || null,
            autorizacao_expira_em: a?.expira_em || null,
          },
        ],
      };
    }
    if (sql.includes('FROM public.basesys_checkout_sessoes s') && sql.includes('WHERE s.id = $1')) {
      const s = state.checkouts.find((x) => x.id === params[0] && x.sistema === 'tramite');
      if (!s) return { rows: [] };
      const f = state.faturas.find((x) => x.id === s.fatura_id);
      const p = state.planos.find((x) => x.id === s.plano_id);
      return { rows: [{ ...s, fatura_status: f?.status || 'pendente', plano_nome: p?.nome || '' }] };
    }
    if (sql.includes('SELECT * FROM public.basesys_checkout_sessoes WHERE fatura_id = $1')) {
      const s = state.checkouts.find((x) => x.fatura_id === params[0]);
      return { rows: s ? [s] : [] };
    }
    if (sql.startsWith("UPDATE public.basesys_checkout_sessoes SET status = 'pagamento_pendente'")) {
      const s = state.checkouts.find((x) => x.id === params[0]);
      if (s) {
        s.status = 'pagamento_pendente';
        s.metodo_pagamento = params[1];
        s.asaas_customer_id = params[2];
        s.asaas_payment_id = params[3];
        s.pix_payload = params[4];
        s.pix_qr_code_base64 = params[5];
        s.pix_expira_em = params[6];
      }
      return { rows: s ? [s] : [] };
    }
    if (sql.startsWith("UPDATE public.basesys_checkout_sessoes SET status = 'pago', autorizacao_id = $2")) {
      const s = state.checkouts.find((x) => x.id === params[0]);
      if (s) {
        s.status = 'pago';
        s.autorizacao_id = params[1];
        s.autorizacao_token_enc = params[2] ? JSON.parse(params[2]) : null;
        s.pago_em = s.pago_em || new Date().toISOString();
      }
      return { rows: s ? [s] : [] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_tramite_autorizacoes')) {
      const row = {
        id: crypto.randomUUID(),
        cliente_id: params[0],
        vinculo_id: params[1],
        token_hash: params[2],
        email_autorizado: params[3],
        emitido_por: null,
        emitido_por_email: 'webhook@asaas.local',
        status: 'pendente',
        expira_em: params[4],
        metadados: JSON.parse(params[5] || '{}'),
      };
      state.autorizacoes.push(row);
      return { rows: [row] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_integracao_logs')) {
      state.logs.push({ sql, params });
      return { rows: [{ id: crypto.randomUUID() }] };
    }
    if (sql.startsWith('INSERT INTO public.basesys_auditoria')) {
      state.auditoria.push({ sql, params });
      return { rows: [] };
    }
    throw new Error(`SQL não tratado no fakeDb: ${sql}`);
  }

  return {
    state,
    pool: {
      query,
      connect: async () => ({ query, release: () => {} }),
      on: () => {},
    },
  };
}

async function startTestServer(db, fetchImpl) {
  const server = createBaseSysServer({ pool: db.pool, fetchImpl });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

test('Fluxo completo: planos públicos -> pré-cadastro -> PIX idempotente -> webhook -> autorização cifrada', async () => {
  const db = createFakeDb();
  const externalCalls = [];
  let payCounter = 0;

  const stubFetch = async (url, init = {}) => {
    const u = String(url);
    externalCalls.push({ url: u, method: init.method || 'GET', body: init.body });
    if (u.endsWith('/customers')) {
      return new Response(JSON.stringify({ id: 'cus_test_001' }), { status: 200 });
    }
    if (u.endsWith('/payments')) {
      payCounter += 1;
      const bodyObj = JSON.parse(init.body || '{}');
      return new Response(
        JSON.stringify({ id: `pay_test_00${payCounter}`, status: 'PENDING', value: bodyObj.value }),
        { status: 200 },
      );
    }
    if (u.includes('/pixQrCode')) {
      return new Response(
        JSON.stringify({
          payload: '00020126580014BR.GOV.BCB.PIX0136test-key-asaas5204000053039865802BR',
          encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          expirationDate: new Date(Date.now() + 3600_000).toISOString(),
        }),
        { status: 200 },
      );
    }
    throw new Error(`Chamada externa inesperada (não deveria chamar Trâmite!): ${u}`);
  };

  const { server, baseUrl } = await startTestServer(db, stubFetch);
  try {
    // 1. Listar planos públicos
    const rPlanos = await fetch(`${baseUrl}/api/basesys-public/planos?sistema=tramite`);
    assert.equal(rPlanos.status, 200);
    const dPlanos = await rPlanos.json();
    assert.equal(dPlanos.planos.length, 3);
    assert.equal(dPlanos.planos[1].nome, 'Trâmite Escritório');

    // 2. Validação 422 (CNPJ inválido e plano anual sem valor)
    const rInval = await fetch(`${baseUrl}/api/basesys-public/cadastros/tramite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razao_social: 'AB',
        cnpj: '11111111111111',
        telefone: '11999998888',
        cep: '01001000',
        rua: 'Praça da Sé',
        numero: '100',
        bairro: 'Sé',
        uf: 'SP',
        cidade: 'São Paulo',
        responsavel_nome: 'João 123',
        responsavel_cpf: '11111111111',
        responsavel_email: 'invalido',
        plano_id: PLANO_ESCRITORIO_ID,
        ciclo_cobranca: 'mensal',
      }),
    });
    assert.equal(rInval.status, 422);

    const rSemAnual = await fetch(`${baseUrl}/api/basesys-public/cadastros/tramite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razao_social: 'Banca Mensal Ltda',
        cnpj: VALID_CNPJ,
        telefone: '11999998888',
        cep: '01001000',
        rua: 'Praça da Sé',
        numero: '100',
        bairro: 'Sé',
        uf: 'SP',
        cidade: 'São Paulo',
        responsavel_nome: 'Maria Silva',
        responsavel_cpf: VALID_CPF,
        responsavel_email: 'maria@banca.adv.br',
        plano_id: PLANO_SEM_ANUAL_ID,
        ciclo_cobranca: 'anual',
      }),
    });
    assert.equal(rSemAnual.status, 422);

    // 3. Pré-cadastro válido -> cria cliente, vínculo suspenso, assinatura pendente, fatura pendente; ZERO autorização
    const rCad = await fetch(`${baseUrl}/api/basesys-public/cadastros/tramite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razao_social: 'Moraes & Associados Advocacia',
        cnpj: VALID_CNPJ,
        telefone: '(83) 99999-8888',
        cep: '58010-000',
        rua: 'Av. Epitácio Pessoa',
        numero: '1500',
        complemento: 'Sala 402',
        bairro: 'Tambauzinho',
        uf: 'PB',
        cidade: 'João Pessoa',
        responsavel_nome: 'Renan Moraes',
        responsavel_cpf: VALID_CPF,
        responsavel_email: 'renan@moraes.adv.br',
        plano_id: PLANO_ESCRITORIO_ID,
        ciclo_cobranca: 'mensal',
      }),
    });
    assert.equal(rCad.status, 201);
    const cad = await rCad.json();
    assert.ok(cad.checkout_id);
    assert.ok(cad.checkout_token.startsWith('chk_'));
    assert.equal(cad.valor, 347);
    assert.equal(db.state.vinculos[0].status, 'suspenso');
    assert.ok(db.state.vinculos[0].externo_id.startsWith('pendente:'));
    assert.equal(db.state.assinaturas[0].status, 'pendente');
    assert.equal(db.state.faturas[0].status, 'pendente');
    assert.equal(db.state.autorizacoes.length, 0);
    assert.equal(externalCalls.length, 0);

    // 4. Proteção X-Checkout-Token
    const rNoTok = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}`);
    assert.equal(rNoTok.status, 401);
    const rBadTok = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}`, {
      headers: { 'X-Checkout-Token': 'chk_invalido' },
    });
    assert.equal(rBadTok.status, 401);

    // 5. Gerar PIX (Asaas stub) + verificar idempotência
    const rPix1 = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}/pagar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Checkout-Token': cad.checkout_token,
        'X-Idempotency-Key': 'idem-pix-test-0001',
      },
      body: JSON.stringify({ metodo: 'pix' }),
    });
    assert.equal(rPix1.status, 200);
    const pix1 = await rPix1.json();
    assert.equal(pix1.payment_id, 'pay_test_001');
    assert.ok(pix1.pix.copia_e_cola.includes('BR.GOV.BCB.PIX'));
    assert.equal(db.state.autorizacoes.length, 0);

    const callsBeforeRetry = externalCalls.length;
    const rPix2 = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}/pagar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Checkout-Token': cad.checkout_token,
        'X-Idempotency-Key': 'idem-pix-test-0002',
      },
      body: JSON.stringify({ metodo: 'pix' }),
    });
    assert.equal(rPix2.status, 200);
    const pix2 = await rPix2.json();
    assert.equal(pix2.idempotente, true);
    assert.equal(externalCalls.length, callsBeforeRetry);

    // 6. Webhook Asaas confirma pagamento -> ativa vínculo/assinatura/fatura e emite autorização cifrada
    const rWh = await fetch(`${baseUrl}/api/basesys-admin/webhooks/asaas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'asaas-access-token': ASAAS_WEBHOOK_TOKEN,
      },
      body: JSON.stringify({
        id: 'evt_test_pix_001',
        event: 'PAYMENT_CONFIRMED',
        payment: {
          id: 'pay_test_001',
          value: 347,
          externalReference: cad.fatura_id,
        },
      }),
    });
    assert.equal(rWh.status, 200);
    const wh = await rWh.json();
    assert.equal(wh.ok, true);
    assert.ok(wh.autorizacao_emitida_id);
    assert.equal(db.state.faturas[0].status, 'pago');
    assert.equal(db.state.assinaturas[0].status, 'ativa');
    assert.equal(db.state.vinculos[0].status, 'ativo');
    assert.equal(db.state.autorizacoes.length, 1);

    // Garantir que NÃO chamou o Trâmite para sincronizar 'pendente:...'
    assert.ok(externalCalls.every((c) => c.url.includes('sandbox.asaas.com')));

    // Reenvio idempotente do mesmo webhook não duplica autorização
    const rWhDup = await fetch(`${baseUrl}/api/basesys-admin/webhooks/asaas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'asaas-access-token': ASAAS_WEBHOOK_TOKEN,
      },
      body: JSON.stringify({
        id: 'evt_test_pix_001',
        event: 'PAYMENT_CONFIRMED',
        payment: { id: 'pay_test_001', value: 347, externalReference: cad.fatura_id },
      }),
    });
    assert.equal(rWhDup.status, 200);
    assert.equal(db.state.autorizacoes.length, 1);

    // 7. Consulta GET /checkouts/:id retorna URL com token cujo SHA-256 bate com o banco
    const rChk = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}`, {
      headers: { 'X-Checkout-Token': cad.checkout_token },
    });
    assert.equal(rChk.status, 200);
    const chk = await rChk.json();
    assert.equal(chk.status, 'pago');
    assert.equal(chk.autorizacao_liberada, true);
    assert.ok(chk.url_provisionamento.startsWith('https://tramite.basesys.com.br/?prov=tramite_prov_'));
    const rawProvToken = new URL(chk.url_provisionamento).searchParams.get('prov');
    const hashProv = crypto.createHash('sha256').update(rawProvToken).digest('hex');
    assert.equal(hashProv, db.state.autorizacoes[0].token_hash);
    assert.ok(!JSON.stringify(db.state.auditoria).includes(rawProvToken));

    // 8. Bloqueio 409 para CNPJ/e-mail já com assinatura ativa do Trâmite
    const rDup = await fetch(`${baseUrl}/api/basesys-public/cadastros/tramite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razao_social: 'Moraes Duplicado',
        cnpj: VALID_CNPJ,
        telefone: '83999998888',
        cep: '58010000',
        rua: 'Av. Epitácio Pessoa',
        numero: '1500',
        bairro: 'Tambauzinho',
        uf: 'PB',
        cidade: 'João Pessoa',
        responsavel_nome: 'Renan Moraes',
        responsavel_cpf: VALID_CPF,
        responsavel_email: 'renan@moraes.adv.br',
        plano_id: PLANO_ESCRITORIO_ID,
        ciclo_cobranca: 'mensal',
      }),
    });
    assert.equal(rDup.status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Cartão de crédito não grava PAN/CVV em logs/DB e não libera autorização antes do webhook', async () => {
  const db = createFakeDb();
  const stubFetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/customers')) return new Response(JSON.stringify({ id: 'cus_card_001' }), { status: 200 });
    if (u.endsWith('/payments')) return new Response(JSON.stringify({ id: 'pay_card_001', status: 'CONFIRMED' }), { status: 200 });
    throw new Error(`Chamada inesperada: ${u}`);
  };
  const { server, baseUrl } = await startTestServer(db, stubFetch);
  try {
    const rCad = await fetch(`${baseUrl}/api/basesys-public/cadastros/tramite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razao_social: 'Banca Cartão Ltda',
        cnpj: VALID_CNPJ,
        telefone: '11988887777',
        cep: '01001000',
        rua: 'Rua Direita',
        numero: '50',
        bairro: 'Centro',
        uf: 'SP',
        cidade: 'São Paulo',
        responsavel_nome: 'Ana Paula Souza',
        responsavel_cpf: VALID_CPF,
        responsavel_email: 'ana@bancacartao.adv.br',
        plano_id: PLANO_ESSENCIAL_ID,
        ciclo_cobranca: 'anual',
      }),
    });
    assert.equal(rCad.status, 201);
    const cad = await rCad.json();
    assert.equal(cad.valor, 1970);

    const cardNumber = '4111111111111111';
    const cardCvv = '987';
    const rPay = await fetch(`${baseUrl}/api/basesys-public/tramite/checkouts/${cad.checkout_id}/pagar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Checkout-Token': cad.checkout_token,
        'X-Idempotency-Key': 'idem-card-test-0001',
      },
      body: JSON.stringify({
        metodo: 'cartao',
        cartao: {
          holderName: 'ANA PAULA SOUZA',
          number: cardNumber,
          expiryMonth: '12',
          expiryYear: '2030',
          ccv: cardCvv,
        },
      }),
    });
    assert.equal(rPay.status, 200);
    const pay = await rPay.json();
    assert.equal(pay.status, 'aguardando_confirmacao_webhook');
    assert.equal(db.state.faturas[0].status, 'pendente');
    assert.equal(db.state.autorizacoes.length, 0);

    // Garantir ausência total de PAN e CVV persistidos em qualquer coleção do DB
    const serialized = JSON.stringify(db.state);
    assert.ok(!serialized.includes(cardNumber));
    assert.ok(!serialized.includes(cardCvv));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
