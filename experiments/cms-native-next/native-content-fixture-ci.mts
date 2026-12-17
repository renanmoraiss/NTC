import assert from 'node:assert/strict';
import { readAdoptionFixtureId } from './native-adoption-inspection-ci.mts';

type SeedCollection = 'entries' | 'categories';
type SeedStatus = 'published' | 'draft';
type CreatedRecord = { collection: SeedCollection; id: number };
type QueryResult = { rowCount: number | null; rows: unknown[] };
type Pool = { query(sql: string, values?: (string | number | number[])[]): Promise<QueryResult> };
type FixturePorts = {
  pool: Pool;
  authorityPool: Pool;
  create(options: {
    collection: SeedCollection;
    data: { owner: number; slug: string; title: string; _status: SeedStatus };
    overrideAccess: true; draft: boolean; depth: 0;
  }): Promise<unknown>;
  remove(options: { collection: SeedCollection; id: number; overrideAccess: true }): Promise<unknown>;
  find(options: { collection: string; overrideAccess: true; limit: 1 }): Promise<{ totalDocs: number }>;
  collections(): readonly { slug: string }[];
  destroy(): Promise<void>;
};

export function createNativeContentFixture(ports: FixturePorts) {
  if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') {
    throw new Error('Conteúdo de prova fora da fixture integrada.');
  }
  const created: CreatedRecord[] = [];
  const browserMedia: number[] = [];

  async function seed(collection: SeedCollection, owner: number, slug: string, title: string, status: SeedStatus = 'published') {
    const doc = await ports.create({
      collection,
      data: { owner, slug, title, _status: status },
      overrideAccess: true,
      draft: status === 'draft',
      depth: 0,
    });
    const id = readAdoptionFixtureId(doc);
    created.push({ collection, id });
    return { id, title, status };
  }

  async function prepareEditorialBudget(): Promise<void> {
    // Somente a fixture integrada; cada grupo mantém o limite real durante sua execução.
    const admission = await ports.authorityPool.query(
      `UPDATE ntc_security.admission SET hits = 1,
        window_id = floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
      WHERE scope = 'loopback'
        AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'
      RETURNING hits`,
    );
    assert.equal(admission.rowCount, 1);
    const row = admission.rows[0];
    assert.ok(typeof row === 'object' && row !== null && 'hits' in row);
    assert.equal(row.hits, 1);
  }

  async function seedBrowserMedia(owner: number) {
    const media = await ports.pool.query(
      `INSERT INTO public.media
        (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
      VALUES ($1, 'Imagem para o navegador', 'Alternativa visual', 'authorized', 'published',
        'browser-media-ci.png', 'image/png', 128, 1, 1)
      RETURNING id, title, alt`,
      [owner],
    );
    const row = media.rows[0];
    const id = readAdoptionFixtureId(row);
    browserMedia.push(id);
    assert.equal(media.rowCount, 1);
    assert.ok(typeof row === 'object' && row !== null && 'title' in row && typeof row.title === 'string' && 'alt' in row && typeof row.alt === 'string');
    return { id, title: row.title, alt: row.alt };
  }

  async function cleanup(): Promise<void> {
    try {
      // Somente registros gerados pelo editor no banco integrado descartável.
      const managed = await ports.pool.query('SELECT entry_id FROM ntc_security.draft_heads');
      for (const row of managed.rows) {
        assert.ok(typeof row === 'object' && row !== null && 'entry_id' in row);
        const id = readAdoptionFixtureId({ id: row.entry_id });
        await ports.remove({ collection: 'entries', id, overrideAccess: true });
      }
      await ports.pool.query(
        'DELETE FROM public.media WHERE id IN (SELECT media_id FROM ntc_security.media_blobs)',
      );
      if (browserMedia.length) {
        await ports.pool.query('DELETE FROM public.media WHERE id = ANY($1::integer[])', [
          browserMedia,
        ]);
      }
      for (const item of [...created].reverse()) {
        await ports.remove({ ...item, overrideAccess: true });
      }
      for (const collection of ports.collections()) {
        const result = await ports.find({
          collection: collection.slug,
          overrideAccess: true,
          limit: 1,
        });
        assert.equal(result.totalDocs, 0);
      }
    } finally {
      await ports.destroy();
    }
  }

  return { seed, prepareEditorialBudget, seedBrowserMedia, cleanup };
}
