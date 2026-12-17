import assert from 'node:assert/strict';

const path = '/api/ntc/admin/content';
type FixtureId = number | string;
type SeededRecord = { id: FixtureId; title: string; status: string };
type Sessions = {
  password: string;
  author: string;
  editor: string;
  administrator: string;
  owners: { editor: FixtureId };
};
type RequestOptions = {
  method?: 'GET' | 'PATCH';
  headers: Record<string, string>;
  data?: Record<string, unknown>;
};
type Response = { status: number; headers: Record<string, string | undefined>; json: unknown };
type Request = (path: string, options: RequestOptions) => Promise<Response>;

export function readContentPage(value: unknown): { docs: unknown[]; next: number | null } {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value));
  assert.ok('docs' in value && Array.isArray(value.docs));
  assert.ok('next' in value);
  const next = value.next;
  assert.ok(next === null || (typeof next === 'number' && Number.isSafeInteger(next) && next > 0));
  return { docs: value.docs, next };
}

export async function proveContentReadHttp(
  request: Request,
  sessions: Sessions,
  fixture: { own: SeededRecord; foreign: SeededRecord; draft: SeededRecord; categories: readonly SeededRecord[] },
): Promise<void> {
  const { own, foreign, draft, categories } = fixture;
  const post = (cookie: string | null, collection: string, after = 0) =>
    request(path, {
      headers: cookie ? { Cookie: cookie } : {},
      data: { collection, after },
    });
  assert.equal((await post(null, 'entries')).status, 401);
  assert.equal((await post(sessions.password, 'entries')).status, 403);
  const author = await post(sessions.author, 'entries');
  assert.equal(author.status, 200);
  assert.match(author.headers['cache-control'] ?? '', /no-store/i);
  assert.ok(!author.headers['set-cookie']);
  assert.deepEqual(author.json, { collection: 'entries', docs: [own, draft], next: null });
  for (const cookie of [sessions.administrator, sessions.editor]) {
    const result = await post(cookie, 'entries');
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, {
      collection: 'entries',
      docs: [own, foreign, draft],
      next: null,
    });
  }
  const concurrent = await Promise.all([
    post(sessions.author, 'entries'),
    post(sessions.editor, 'entries'),
    post(sessions.administrator, 'entries'),
  ]);
  assert.ok(concurrent.every((result) => result.status === 200));
  assert.deepEqual(
    concurrent.map((result) => readContentPage(result.json).docs.length),
    [2, 3, 3],
  );
  for (const options of [
    { method: 'GET', headers: { Cookie: sessions.administrator } },
    { method: 'PATCH', headers: { Cookie: sessions.administrator } },
  ] as const) {
    assert.equal((await request(path, options)).status, 404);
  }
  const genericWrite = await request('/api/entries', {
    headers: { Cookie: sessions.administrator },
    data: { title: 'Escrita não autorizada' },
  });
  assert.equal(genericWrite.status, 404);

  const first = await post(sessions.author, 'categories');
  assert.equal(first.status, 200);
  const firstPage = readContentPage(first.json);
  assert.deepEqual(firstPage.docs, categories.slice(0, 20));
  const boundary = categories[19];
  assert.ok(boundary !== undefined);
  assert.equal(firstPage.next, boundary.id);
  assert.ok(firstPage.next !== null);
  const last = await post(sessions.author, 'categories', firstPage.next);
  assert.equal(last.status, 200);
  const lastPage = readContentPage(last.json);
  assert.deepEqual(lastPage.docs, categories.slice(20));
  assert.equal(lastPage.next, null);

  for (const collection of [
    'laboratories',
    'equipment',
    'publications',
    'projects',
    'services',
    'people',
    'partners',
    'media',
  ]) {
    const empty = await post(sessions.author, collection);
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.json, { collection, docs: [], next: null });
  }
  for (const data of [
    { collection: 'users', after: 0 },
    { collection: 'entries; DROP TABLE users', after: 0 },
    { collection: 'entries', after: -1 },
    { collection: 'entries', after: '0' },
    { collection: 'entries', after: 0, owner: sessions.owners.editor },
    { collection: 'entries', after: 0, role: 'administrator' },
  ]) {
    const rejected = await request(path, {
      headers: { Cookie: sessions.author },
      data,
    });
    assert.equal(rejected.status, 400);
    assert.ok(!Object.hasOwn(Object(rejected.json ?? {}), 'docs'));
  }

}
