import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeContentFixture } from './native-content-fixture-ci.mts';

function fixture(ports) {
  const old = process.env.NTC_CMS_INTEGRATED_FIXTURE;
  process.env.NTC_CMS_INTEGRATED_FIXTURE = '1';
  try { return createNativeContentFixture(ports); }
  finally {
    if (old === undefined) delete process.env.NTC_CMS_INTEGRATED_FIXTURE;
    else process.env.NTC_CMS_INTEGRATED_FIXTURE = old;
  }
}

test('fixture tracks seeded IDs, cleans in reverse order and destroys resources', async () => {
  const removed = [];
  const queries = [];
  let next = 1;
  let destroyed = 0;
  const f = fixture({
    pool: { async query(sql, values) {
      queries.push({ sql, values });
      if (sql.startsWith('SELECT')) return { rows: [{ entry_id: 9 }] };
      if (sql.startsWith('INSERT')) return { rowCount: 1, rows: [{ id: 8, title: 'Image', alt: 'Alt' }] };
      return { rows: [] };
    } },
    authorityPool: { async query() { return { rowCount: 1, rows: [{ hits: 1 }] }; } },
    async create() { return { id: next++ }; },
    async remove(options) { removed.push(options); },
    collections: () => [{ slug: 'entries' }],
    async find() { return { totalDocs: 0 }; },
    async destroy() { destroyed++; },
  });
  await f.prepareEditorialBudget();
  await f.seed('entries', 3, 'one', 'One');
  await f.seed('categories', 3, 'two', 'Two');
  assert.equal((await f.seedBrowserMedia(3)).id, 8);
  await f.cleanup();
  assert.deepEqual(removed.map(({ collection, id }) => [collection, id]), [['entries', 9], ['categories', 2], ['entries', 1]]);
  assert.deepEqual(queries.at(-1).values, [[8]]);
  assert.equal(destroyed, 1);
});

test('cleanup destroys resources even when a query fails', async () => {
  let destroyed = 0;
  const f = fixture({
    pool: { async query() { throw Error('synthetic cleanup failure'); } },
    async destroy() { destroyed++; },
  });
  await assert.rejects(f.cleanup(), /synthetic cleanup failure/);
  assert.equal(destroyed, 1);
});
