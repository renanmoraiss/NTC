import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountChangeDenied, changeNativeAccount } from './native-account-transactions.mts';
import { AccountChangeDenied as CoreDenied } from './native-account-service.mts';

const connectionString = 'postgresql://ntc_cms_poc:' + 'b'.repeat(64) + '@127.0.0.1:15433/ntc_cms_poc';
const local = {
  NTC_CMS_POC: '1',
  NTC_CMS_POC_DATABASE_URL: connectionString,
  NTC_CMS_PERSISTENCE_LOCAL: '1',
  NTC_CMS_PERSISTENCE_LABEL: 'local-' + 'a'.repeat(32),
};

function fixture() {
  let connects = 0;
  const payload = {
    db: { poolOptions: { connectionString }, pool: { async connect() { connects++; throw new Error('unexpected connection'); } } },
    config: { admin: { disable: true }, graphQL: { disable: true } },
    collections: { users: { config: { endpoints: false, auth: { verify: true, useSessions: true } } } },
  };
  return { payload, connects: () => connects };
}

async function withEnv(env, work) {
  const original = process.env;
  process.env = { ...env };
  try { await work(); } finally { process.env = original; }
}

test('adaptador recusa fixture desautorizada sem conectar ao banco', async () => {
  const f = fixture();
  await withEnv({ ...local, CI: 'true' }, async () => {
    await assert.rejects(changeNativeAccount(f.payload, {}), /não autorizado/);
  });
  assert.equal(f.connects(), 0);
});

test('adaptador preserva todas as condições de isolamento antes de delegar', async () => {
  await withEnv(local, async () => {
    for (const mutate of [
      p => { p.db.poolOptions.connectionString = 'different'; },
      p => { p.config.admin.disable = false; },
      p => { p.config.graphQL.disable = false; },
      p => { delete p.collections.users; },
      p => { p.collections.users.config.endpoints = []; },
      p => { p.collections.users.config.auth.verify = false; },
      p => { p.collections.users.config.auth.useSessions = false; },
    ]) {
      const f = fixture();
      mutate(f.payload);
      await assert.rejects(changeNativeAccount(f.payload, {}), /Alteração experimental não autorizada/);
      assert.equal(f.connects(), 0);
    }
  });
});

test('adaptador autorizado delega validação ao núcleo e preserva identidade do erro', async () => {
  const f = fixture();
  assert.equal(AccountChangeDenied, CoreDenied);
  await withEnv(local, async () => {
    await assert.rejects(changeNativeAccount(f.payload, {}), AccountChangeDenied);
  });
  assert.equal(f.connects(), 0);
});
