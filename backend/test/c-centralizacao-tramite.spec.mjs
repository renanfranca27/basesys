// Etapa C — Testes unitários/integração do lado BaseSys para centralização do Trâmite.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  chamarTramiteBaseSys,
  criarAtorTecnicoBaseSys,
  resolveTramiteActorSecret,
} from '../tramiteClient.js';
import { executarRotinaFinanceiraCentral } from '../billingScheduler.js';

const TRAMITE_KEY = 'tramite-key-teste-c';
const ACTOR_SECRET_HEX = crypto.randomBytes(32).toString('hex');

test('resolveTramiteActorSecret falha fechado sem segredo, curto ou igual à API key', () => {
  assert.equal(resolveTramiteActorSecret({}, '', TRAMITE_KEY).ok, false);
  assert.equal(resolveTramiteActorSecret({}, '1234', TRAMITE_KEY).ok, false);
  assert.equal(resolveTramiteActorSecret({}, ACTOR_SECRET_HEX, ACTOR_SECRET_HEX).ok, false);
  assert.equal(resolveTramiteActorSecret({}, ACTOR_SECRET_HEX, TRAMITE_KEY).ok, true);
});

test('chamarTramiteBaseSys assina HMAC, envia X-Idempotency-Key e registra log sem segredos', async () => {
  const logs = [];
  const fakePool = {
    query: async (_sql, params) => {
      logs.push(params);
      return { rows: [] };
    },
  };
  let captured;
  const fakeFetch = async (url, init) => {
    captured = { url, init };
    return new Response(JSON.stringify({ ok: true, escritorio: { id: 42 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const admin = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'super@basesys.local',
    nivel: 'superadmin',
  };
  const res = await chamarTramiteBaseSys({
    pool: fakePool,
    baseUrl: 'http://tramite.local',
    apiKey: TRAMITE_KEY,
    actorSecretRaw: ACTOR_SECRET_HEX,
    admin,
    method: 'PATCH',
    path: '/api/basesys/escritorios/42/status',
    body: { status: 'suspensa', motivo: 'Teste' },
    targetEscritorioId: '42',
    idempotencyKey: 'bs-tr-test-0001',
    fetchImpl: fakeFetch,
  });
  assert.equal(res.ok, true);
  assert.equal(captured.url, 'http://tramite.local/api/basesys/escritorios/42/status');
  assert.equal(captured.init.headers['X-BaseSys-Key'], TRAMITE_KEY);
  assert.equal(captured.init.headers['X-Idempotency-Key'], 'bs-tr-test-0001');
  assert.ok(captured.init.headers['X-BaseSys-Actor-Token']?.includes('.'));
  assert.equal(logs.length, 1);
  assert.ok(!JSON.stringify(logs).includes(ACTOR_SECRET_HEX));
  assert.ok(!JSON.stringify(logs).includes(TRAMITE_KEY));
});

test('billingScheduler governa Trâmite e NexaERP com basesys-billing-scheduler', async () => {
  const calls = [];
  const auditLogs = [];
  const fakePool = {
    query: async (sql, params) => {
      if (sql.includes('basesys_configuracoes')) {
        return { rows: [{ chave: 'financeiro', valor: { diasBloqueio: 5, avisarAntes: 5 } }] };
      }
      if (sql.includes('FROM public.basesys_assinaturas a')) {
        return {
          rows: [
            {
              id: 'ass-tr-1',
              cliente_id: 'cli-1',
              sistema: 'tramite',
              plano_id: 'p-tr',
              cliente_externo_id: '77',
              cliente_nome: 'Banca Teste',
              cliente_email: 'banca@teste.local',
              status: 'ativa',
              ciclo_cobranca: 'mensal',
              valor_mensal: 299,
              valor_contratado: 299,
              proximo_vencimento: '2026-12-01',
              plano_nome: 'Trâmite Pro',
              vinculo_id: 'vinc-77',
              vinculo_status: 'ativo',
            },
            {
              id: 'ass-tr-2',
              cliente_id: 'cli-2',
              sistema: 'tramite',
              plano_id: 'p-tr',
              cliente_externo_id: '88',
              cliente_nome: 'Banca Vencer',
              cliente_email: 'vencer@teste.local',
              status: 'ativa',
              ciclo_cobranca: 'mensal',
              valor_mensal: 299,
              valor_contratado: 299,
              proximo_vencimento: '2026-12-22',
              plano_nome: 'Trâmite Pro',
              vinculo_id: 'vinc-88',
              vinculo_status: 'ativo',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO public.basesys_auditoria')) {
        auditLogs.push(params);
      }
      return { rows: [] };
    },
  };
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const res = await executarRotinaFinanceiraCentral({
    pool: fakePool,
    nexaApiUrl: 'http://nexa.local',
    nexaApiKey: 'nexa-key',
    nexaActorSecret: ACTOR_SECRET_HEX,
    tramiteApiUrl: 'http://tramite.local',
    tramiteApiKey: TRAMITE_KEY,
    tramiteActorSecret: ACTOR_SECRET_HEX,
    fetchImpl: fakeFetch,
    referenciaData: '2026-12-20',
  });
  assert.equal(res.empresasBloqueadas, 1);
  assert.equal(res.lembretesEnviados, 1);
  assert.ok(calls.some((c) => c.url === 'http://tramite.local/api/basesys/escritorios/77/status' && c.body.status === 'bloqueada'));
  assert.ok(calls.some((c) => c.url === 'http://tramite.local/api/basesys/escritorios/88/notificar-cobranca'));
  assert.equal(auditLogs.length, 2);
  assert.equal(criarAtorTecnicoBaseSys('basesys-billing-scheduler').nivel, 'servico_financeiro');
});
