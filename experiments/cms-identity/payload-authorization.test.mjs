import assert from 'node:assert/strict';
import test from 'node:test';
import { createPayloadAuthorization } from './payload-authorization.mts';
import { createClosedPayloadBoundary } from './payload-closed-boundary.mts';

const accountId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const sessionId = '00000000-0000-4000-8000-000000000003';
const draftId = '00000000-0000-4000-8000-000000000004';
const req = Object.freeze({
  user: { id: accountId, role: 'administrator', assurance: 'mfa', status: 'active' },
  context: { verified: true },
  body: { ownerId: accountId, role: 'administrator' },
});

function fixture(role = 'author') {
  const now = Date.now();
  return {
    account: { id: accountId, role, status: 'active', securityVersion: '1' },
    session: {
      id: sessionId,
      accountId,
      securityVersion: '1',
      assurance: 'mfa',
      revokedAt: null,
      absoluteExpiresAt: now + 60000,
      idleExpiresAt: now + 30000,
    },
  };
}

const actions = [
  'admin.access',
  'account.invite',
  'account.change-role',
  'account.suspend',
  'session.revoke-other',
  'audit.read',
  'draft.create',
  'draft.read',
  'draft.update',
  'draft.submit',
  'review.decide',
  'content.publish',
];

test('sem resolvedor real, nem usuário nativo ou contexto forjado autorizam', async () => {
  const boundary = createPayloadAuthorization();
  for (const action of actions) {
    assert.equal(await boundary.authorize(req, action, draftId), false);
  }
  assert.equal(await boundary.adminAccess({ req }), false);
  assert.equal(await boundary.adminAccess(null), false);
});

test('erro de verificação falha fechado sem propagar detalhes', async () => {
  const boundary = createPayloadAuthorization({
    resolveVerifiedSession: async () => {
      throw new Error('Falha interna sintética.');
    },
  });
  assert.equal(await boundary.adminAccess({ req }), false);
});

for (const [name, alter] of [
  ['conta suspensa', (v) => (v.account.status = 'suspended')],
  ['conta convidada', (v) => (v.account.status = 'invited')],
  ['papel inválido', (v) => (v.account.role = 'superadmin')],
  ['UUID inválido', (v) => (v.account.id = 'invalid')],
  ['sessão inválida', (v) => (v.session.id = null)],
  ['sessão de outra conta', (v) => (v.session.accountId = otherId)],
  ['versão obsoleta', (v) => (v.session.securityVersion = '2')],
  ['versão numérica', (v) => (v.account.securityVersion = 1)],
  ['versão zero', (v) => (v.account.securityVersion = '0')],
  [
    'versão não canônica',
    (v) => {
      v.account.securityVersion = '1\n';
      v.session.securityVersion = '1\n';
    },
  ],
  ['versão fora do bigint', (v) => (v.account.securityVersion = '9999999999999999999')],
  ['revogada', (v) => (v.session.revokedAt = Date.now())],
  ['revogação ausente', (v) => delete v.session.revokedAt],
  ['MFA ausente', (v) => delete v.session.assurance],
  ['somente senha', (v) => (v.session.assurance = 'password')],
  ['expiração absoluta', (v) => (v.session.absoluteExpiresAt = Date.now() - 1)],
  ['expiração por inatividade', (v) => (v.session.idleExpiresAt = Date.now() - 1)],
  ['expiração inválida', (v) => (v.session.idleExpiresAt = Infinity)],
]) {
  test('nega ' + name, async () => {
    const verified = fixture('administrator');
    alter(verified);
    const boundary = createPayloadAuthorization({
      resolveVerifiedSession: async () => verified,
      loadDraftOwner: async () => accountId,
    });
    for (const action of actions) {
      assert.equal(await boundary.authorize(req, action, draftId), false);
    }
  });
}

for (const role of ['administrator', 'editor', 'author']) {
  test('aplica matriz ao ator verificado: ' + role, async () => {
    const boundary = createPayloadAuthorization({
      resolveVerifiedSession: async () => fixture(role),
      loadDraftOwner: async (_req, id) => {
        assert.equal(id, draftId);
        return otherId;
      },
    });
    assert.equal(await boundary.adminAccess({ req }), true);
    assert.equal(await boundary.authorize(req, 'account.invite'), role === 'administrator');
    assert.equal(await boundary.authorize(req, 'content.publish'), role !== 'author');
    for (const action of ['draft.read', 'draft.update', 'draft.submit']) {
      assert.equal(await boundary.authorize(req, action, draftId), role !== 'author');
    }
  });
}

test('autor usa autoria carregada, não a autoria recebida do cliente', async () => {
  let owner = accountId;
  const boundary = createPayloadAuthorization({
    resolveVerifiedSession: async () => fixture(),
    loadDraftOwner: async () => owner,
  });
  assert.equal(await boundary.authorize(req, 'draft.update', draftId), true);
  owner = otherId;
  assert.equal(await boundary.authorize(req, 'draft.update', draftId), false);
});

test('nega recurso ausente ou inválido mesmo para administrador', async () => {
  const boundary = createPayloadAuthorization({
    resolveVerifiedSession: async () => fixture('administrator'),
    loadDraftOwner: async () => null,
  });
  assert.equal(await boundary.authorize(req, 'draft.read', draftId), false);
  assert.equal(await boundary.authorize(req, 'draft.read', { ownerId: accountId }), false);
});

test('sessão reavaliada a cada decisão, sem cache de autorização', async () => {
  const verified = fixture('administrator');
  const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => verified });
  assert.equal(await boundary.authorize(req, 'account.invite'), true);
  verified.session.revokedAt = Date.now();
  assert.equal(await boundary.authorize(req, 'account.invite'), false);
});

test('nega ação desconhecida e requisição ausente', async () => {
  const boundary = createPayloadAuthorization({
    resolveVerifiedSession: async () => fixture('administrator'),
  });
  assert.equal(await boundary.authorize(req, '__proto__'), false);
  assert.equal(await boundary.authorize(null, 'admin.access'), false);
});

test('falha no carregamento de autoria não autoriza', async () => {
  const boundary = createPayloadAuthorization({
    resolveVerifiedSession: async () => fixture('administrator'),
    loadDraftOwner: async () => {
      throw new Error('Falha sintética.');
    },
  });
  assert.equal(await boundary.authorize(req, 'draft.read', draftId), false);
});

test('configuração fechada desativa painel, endpoints, estratégia local e API keys', async () => {
  const config = createClosedPayloadBoundary();
  assert.deepEqual(config.admin, { disable: true, user: 'identity-projections' });
  assert.equal(config.graphQL.disable, true);
  assert.equal(config.collections.length, 1);
  const collection = config.collections[0];
  assert.equal(collection.slug, config.admin.user);
  assert.equal(collection.endpoints, false);
  assert.equal(collection.auth.disableLocalStrategy, true);
  assert.equal(collection.auth.useAPIKey, false);
  assert.equal(collection.auth.strategies.length, 1);
  assert.deepEqual(await collection.auth.strategies[0].authenticate({ req }), { user: null });
  for (const access of Object.values(collection.access)) {
    assert.equal(await access({ req }), false);
  }
  for (const access of Object.values(collection.fields[0].access)) {
    assert.equal(await access({ req }), false);
  }
});
