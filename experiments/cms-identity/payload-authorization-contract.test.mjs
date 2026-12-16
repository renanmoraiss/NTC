import assert from 'node:assert/strict';
import test from 'node:test';
import { createPayloadAuthorization } from './payload-authorization.mts';

const accountId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const sessionId = '00000000-0000-4000-8000-000000000003';
const draftId = '00000000-0000-4000-8000-000000000004';
const req = Object.freeze({ user: { id: accountId, role: 'administrator', status: 'active', assurance: 'mfa' }, context: { verified: true }, body: { ownerId: accountId } });
function fixture(role = 'author') {
  const now = Date.now();
  return { account: { id: accountId, role, status: 'active', securityVersion: '1' }, session: { id: sessionId, accountId, securityVersion: '1', assurance: 'mfa', revokedAt: null, absoluteExpiresAt: now + 60000, idleExpiresAt: now + 30000 } };
}
const actions = ['admin.access', 'account.invite', 'account.change-role', 'account.suspend', 'session.revoke-other', 'audit.read', 'draft.create', 'draft.read', 'draft.update', 'draft.submit', 'review.decide', 'content.publish'];

test('sem resolvedor confiável, nenhuma identidade do transporte autoriza', async () => {
  const boundary = createPayloadAuthorization();
  for (const action of actions) assert.equal(await boundary.authorize(req, action, draftId), false);
  for (const args of [null, undefined, [], { req }]) assert.equal(await boundary.adminAccess(args), false);
});

test('matriz de permissões preserva autoria e papéis verificados', async () => {
  for (const role of ['administrator', 'editor', 'author']) {
    for (const owner of [accountId, otherId, null]) {
      const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => fixture(role), loadDraftOwner: async (received, id) => { assert.equal(received, req); assert.equal(id, draftId); return owner; } });
      assert.equal(await boundary.adminAccess({ req }), true);
      for (const action of actions) {
        const expected = ['admin.access', 'draft.create'].includes(action) || (['draft.read', 'draft.update', 'draft.submit'].includes(action) ? owner !== null && (role !== 'author' || owner === accountId) : ['review.decide', 'content.publish'].includes(action) ? role !== 'author' : role === 'administrator');
        assert.equal(await boundary.authorize(req, action, draftId), expected, `${role}:${owner}:${action}`);
      }
    }
  }
});

test('sessões inválidas falham fechadas antes de consultar autoria', async () => {
  const patches = [
    v => { v.account.status = 'suspended'; }, v => { v.account.status = 'invited'; },
    v => { v.account.role = 'superadmin'; }, v => { v.account.id = 'invalid'; },
    v => { v.session.id = null; }, v => { v.session.accountId = otherId; },
    v => { v.session.securityVersion = '2'; }, v => { v.account.securityVersion = 1; },
    v => { v.account.securityVersion = '0'; }, v => { v.account.securityVersion = '1\n'; v.session.securityVersion = '1\n'; },
    v => { v.account.securityVersion = '9223372036854775808'; v.session.securityVersion = v.account.securityVersion; },
    v => { v.session.revokedAt = Date.now(); }, v => { delete v.session.revokedAt; },
    v => { v.session.assurance = 'password'; }, v => { delete v.session.assurance; },
    v => { v.session.absoluteExpiresAt = Date.now() - 1; }, v => { v.session.idleExpiresAt = Date.now() - 1; },
    v => { v.session.idleExpiresAt = Infinity; }, v => { v.session.idleExpiresAt = String(Date.now() + 60000); },
  ];
  let loads = 0;
  for (const patch of patches) {
    const v = fixture('administrator'); patch(v);
    const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => v, loadDraftOwner: async () => { loads++; return accountId; } });
    for (const action of actions) assert.equal(await boundary.authorize(req, action, draftId), false);
  }
  assert.equal(loads, 0);
});

test('estruturas de sessão e requisição malformadas são recusadas', async () => {
  const verified = fixture('administrator');
  let resolves = 0;
  const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => { resolves++; return verified; } });
  for (const bad of [null, undefined, [], Object.assign([], req), () => {}, 1]) assert.equal(await boundary.authorize(bad, 'admin.access'), false);
  assert.equal(resolves, 0);
  for (const value of [null, [], Object.assign([], verified), { ...verified, account: Object.assign([], verified.account) }, { ...verified, session: Object.assign(() => {}, verified.session) }]) {
    assert.equal(await createPayloadAuthorization({ resolveVerifiedSession: async () => value }).adminAccess({ req }), false);
  }
});

test('expiração durante carregamento de autoria nega operação', async () => {
  for (const field of ['absoluteExpiresAt', 'idleExpiresAt']) {
    const v = fixture('administrator');
    const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => v, loadDraftOwner: async () => { v.session[field] = Date.now() - 1; return accountId; } });
    assert.equal(await boundary.authorize(req, 'draft.update', draftId), false);
  }
});

test('sem cache, revogação e mudança de autoria afetam a próxima decisão', async () => {
  const v = fixture(); let owner = accountId;
  const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => v, loadDraftOwner: async () => owner });
  assert.equal(await boundary.authorize(req, 'draft.update', draftId), true);
  owner = otherId;
  assert.equal(await boundary.authorize(req, 'draft.update', draftId), false);
  v.session.revokedAt = Date.now();
  assert.equal(await boundary.adminAccess({ req }), false);
});

test('falhas internas, ação desconhecida e identificador inválido negam acesso', async () => {
  const failed = createPayloadAuthorization({ resolveVerifiedSession: async () => { throw new Error('private'); } });
  assert.equal(await failed.adminAccess({ req }), false);
  let loads = 0;
  const boundary = createPayloadAuthorization({ resolveVerifiedSession: async () => fixture('administrator'), loadDraftOwner: async () => { loads++; throw new Error('private'); } });
  assert.equal(await boundary.authorize(req, '__proto__'), false);
  assert.equal(await boundary.authorize(req, 'draft.read', { ownerId: accountId }), false);
  assert.equal(loads, 0);
  assert.equal(await boundary.authorize(req, 'draft.read', draftId), false);
  assert.equal(loads, 1);
});
