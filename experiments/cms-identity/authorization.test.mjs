import assert from 'node:assert/strict';
import test from 'node:test';
import { canPerform } from './authorization.mts';

const roles = ['administrator', 'editor', 'author'];
const actor = { id: 'user-1', status: 'active', assurance: 'mfa' };
const own = { ownerId: 'user-1' };
const other = { ownerId: 'user-2' };

// Vetores independentes da implementação: admin, editor, autor.
const matrix = [
  ['admin.access', undefined, [true, true, true]],
  ['account.invite', undefined, [true, false, false]],
  ['account.change-role', undefined, [true, false, false]],
  ['account.suspend', undefined, [true, false, false]],
  ['session.revoke-other', undefined, [true, false, false]],
  ['audit.read', undefined, [true, false, false]],
  ['draft.create', undefined, [true, true, true]],
  ['draft.read', own, [true, true, true]],
  ['draft.read', other, [true, true, false]],
  ['draft.update', own, [true, true, true]],
  ['draft.update', other, [true, true, false]],
  ['draft.submit', own, [true, true, true]],
  ['draft.submit', other, [true, true, false]],
  ['review.decide', undefined, [true, true, false]],
  ['content.publish', undefined, [true, true, false]],
];

for (const [action, resource, expected] of matrix) {
  for (const [index, role] of roles.entries()) {
    test(role + ' / ' + action + ' / ' + (resource?.ownerId ?? 'global'), () => {
      assert.equal(canPerform({ ...actor, role }, action, resource), expected[index]);
    });
  }
}

for (const [name, invalid] of [
  ['anônimo', null],
  ['identidade vazia', { ...actor, id: '', role: 'administrator' }],
  ['identidade numérica', { ...actor, id: 1, role: 'administrator' }],
  ['identidade com espaços', { ...actor, id: ' user-1 ', role: 'administrator' }],
  ['perfil desconhecido', { ...actor, role: 'superadmin' }],
  ['perfil ausente', { ...actor }],
  ['perfil herdado', { ...actor, role: 'constructor' }],
  ['pendente', { ...actor, role: 'administrator', status: 'invited' }],
  ['suspenso', { ...actor, role: 'administrator', status: 'suspended' }],
  ['estado ausente', { id: actor.id, role: 'administrator', assurance: 'mfa' }],
  ['somente senha', { ...actor, role: 'administrator', assurance: 'password' }],
  ['MFA pendente', { ...actor, role: 'administrator', assurance: 'challenge' }],
  ['MFA ausente', { ...actor, role: 'administrator', assurance: undefined }],
]) {
  test('nega ator inválido: ' + name, () => {
    for (const [action, resource] of matrix) {
      assert.equal(canPerform(invalid, action, resource), false);
    }
  });
}

for (const action of ['unknown', 'constructor', '__proto__', '*', null]) {
  test('nega ação desconhecida: ' + action, () => {
    assert.equal(canPerform({ ...actor, role: 'administrator' }, action, own), false);
  });
}

for (const role of roles) {
  for (const action of ['draft.read', 'draft.update', 'draft.submit']) {
    test(role + ' / ' + action + ' / autoria inválida', () => {
      for (const resource of [undefined, null, {}, { ownerId: '' }, { ownerId: 1 }]) {
        assert.equal(canPerform({ ...actor, role }, action, resource), false);
      }
    });
  }
}

test('nega estruturas de ator e recurso que não sejam registros', () => {
  const admin = { ...actor, role: 'administrator' };
  for (const invalid of [Object.assign([], admin), Object.assign(() => {}, admin)]) {
    assert.equal(canPerform(invalid, 'admin.access'), false);
  }
  for (const invalid of [Object.assign([], own), Object.assign(() => {}, own)]) {
    assert.equal(canPerform(admin, 'draft.read', invalid), false);
  }
});
