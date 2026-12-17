import assert from 'node:assert/strict';

type QueryResult = { rowCount: number | null; rows: readonly unknown[] };
type Pool = { query(sql: string, values: unknown[]): Promise<QueryResult> };
type InspectHistory = (ids: number[], diverge: () => Promise<void>) => Promise<void>;

function isPositiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function readRowId(row: unknown): number {
  assert.ok(typeof row === 'object' && row !== null && 'id' in row && isPositiveId(row.id));
  return row.id;
}

export function createPublicationHistoryFixture(pool: Pool) {
  return async function withPublicationHistoryFixture(id: number, target: number, inspect: InspectHistory): Promise<void> {
    assert.ok(isPositiveId(id) && isPositiveId(target));
    const source = await pool.query(
      `SELECT v.version_title AS title FROM public._entries_v v
      JOIN public.entries e ON e.id = v.parent_id
      JOIN ntc_security.draft_heads h ON h.entry_id = e.id
      JOIN ntc_security.publication_receipts r ON r.entry_id = e.id AND r.published_revision = v.id
      WHERE e.id = $1 AND v.id = $2 AND e.slug = 'managed-browser-recovery-ci'
        AND e._status = 'draft' AND h.published_revision IS NULL
        AND v.version__status = 'published' AND v.latest IS FALSE
        AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'`,
      [id, target],
    );
    assert.equal(source.rowCount, 1);
    const sourceRow = source.rows[0];
    assert.ok(typeof sourceRow === 'object' && sourceRow !== null && 'title' in sourceRow && typeof sourceRow.title === 'string');
    const title = sourceRow.title;
    const inserted = await pool.query(
      `INSERT INTO public._entries_v (
        parent_id, version_owner_id, version_slug, version_title, version_kind,
        version_summary, version_created_at, version_updated_at, version_publication_date,
        version__status, latest
      ) SELECT parent_id, version_owner_id, version_slug, version_title, version_kind,
        version_summary, version_created_at, version_updated_at, version_publication_date,
        'published', false FROM public._entries_v CROSS JOIN generate_series(1, 6)
      WHERE parent_id = $1 AND id = $2 RETURNING id`, [id, target],
    );
    const ids: number[] = [];
    try {
      for (const row of inserted.rows) ids.push(readRowId(row));
      ids.sort((a, b) => b - a);
      assert.equal(inserted.rowCount, 6);
      assert.equal(ids.length, 6);
      assert.equal(new Set(ids).size, 6);
      assert.ok(!ids.includes(target));
      await inspect([...ids], async () => {
        const changed = await pool.query(
          'UPDATE public._entries_v SET version_title = $3 WHERE parent_id = $1 AND id = $2',
          [id, target, 'Divergência visual sintética'],
        );
        assert.equal(changed.rowCount, 1);
      });
    } finally {
      // Keep cleanup scoped to the fixture and attempt removal even if restoration fails.
      try {
        const restored = await pool.query(
          'UPDATE public._entries_v SET version_title = $3 WHERE parent_id = $1 AND id = $2',
          [id, target, title],
        );
        assert.equal(restored.rowCount, 1);
      } finally {
        const temporaryIds = [...new Set(ids)].filter((revision) => revision !== target);
        const deleted = await pool.query(
          'DELETE FROM public._entries_v WHERE parent_id = $1 AND id = ANY($2::integer[])',
          [id, temporaryIds],
        );
        assert.equal(deleted.rowCount, temporaryIds.length);
      }
    }
  };
}
