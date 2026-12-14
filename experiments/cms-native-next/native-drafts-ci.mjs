import assert from 'node:assert/strict';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeNextMfaContext } from './native-next-environment.mjs';
import { runDraftCommand } from './native-drafts.mjs';

const path = '/api/ntc/admin/drafts';

export async function proveNativeDrafts({ payload, authority, request, sessions }) {
  const post = (cookie, data) =>
    request(path, { headers: cookie ? { Cookie: cookie } : {}, data });
  const input = {
    command: 'create',
    slug: 'managed-draft-ci',
    kind: 'page',
    title: 'Rascunho editorial',
    summary: 'Resumo inicial',
  };
  const get = { command: 'get', slug: input.slug };
  let id;
  let otherId;
  try {
    assert.equal((await post(null, input)).status, 401);
    assert.equal((await post(sessions.password, input)).status, 403);
    for (const data of [
      { ...input, owner: sessions.owners.editor },
      { ...input, _status: 'published' },
      { ...input, slug: 'api' },
      { ...input, slug: 'bad/path' },
      { ...input, title: '' },
      { ...input, kind: 'invalid' },
    ]) {
      assert.equal((await post(sessions.author, data)).status, 400);
    }

    // A falha de auditoria precisa desfazer documento, versão e marcador.
    const service = createNativeMfaService(authority, readNativeNextMfaContext());
    const token = sessions.author.slice(sessions.author.indexOf('=') + 1);
    const rollback = { ...input, slug: 'managed-rollback-ci' };
    await assert.rejects(
      service.authorize(token, 'draft.create', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, rollback);
      }),
      { code: 'P0001' },
    );
    const absent = await payload.db.pool.query('SELECT id FROM public.entries WHERE slug = $1', [
      rollback.slug,
    ]);
    assert.equal(absent.rowCount, 0);

    const attempts = await Promise.all([
      post(sessions.author, input),
      post(sessions.author, input),
    ]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);
    const original = attempts.find(({ status }) => status === 201).json;
    id = original.id;
    assert.equal(original.status, 'draft');
    assert.ok(Number.isSafeInteger(original.revision));
    assert.deepEqual((await post(sessions.author, get)).json, original);
    assert.deepEqual((await post(sessions.editor, get)).json, original);
    const outside = await post(sessions.author, { command: 'get', slug: 'native-foreign' });
    assert.equal(outside.status, 404);
    assert.equal(
      (await post(sessions.administrator, { command: 'get', slug: 'native-own' })).status,
      404,
    );

    const other = await post(sessions.editor, { ...input, slug: 'managed-other-ci' });
    assert.equal(other.status, 201);
    otherId = other.json.id;
    assert.equal(
      (await post(sessions.author, { command: 'get', slug: 'managed-other-ci' })).status,
      404,
    );
    assert.equal(
      (
        await post(sessions.author, {
          command: 'update',
          id: otherId,
          revision: other.json.revision,
          title: 'Alteração não autorizada',
          summary: '',
        })
      ).status,
      404,
    );
    const update = {
      command: 'update',
      id,
      revision: original.revision,
      title: 'Título revisado',
      summary: 'Resumo revisado',
    };
    const updates = await Promise.all([
      post(sessions.author, update),
      post(sessions.editor, { ...update, title: 'Revisão concorrente' }),
    ]);
    assert.deepEqual(updates.map(({ status }) => status).sort(), [200, 409]);
    const winner = updates.find(({ status }) => status === 200).json;
    assert.ok(winner.revision > original.revision);
    assert.equal((await post(sessions.author, update)).status, 409);
    const persisted = await payload.findByID({
      collection: 'entries',
      id,
      draft: true,
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(persisted.title, winner.title);
    assert.equal(persisted.owner, sessions.owners.author);
    assert.equal(persisted._status, 'draft');
    const versions = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(versions.totalDocs, 2);
    assert.ok(versions.docs.some((item) => item.version.title === original.title));
    assert.ok(versions.docs.some((item) => item.version.title === winner.title));

    await assert.rejects(
      service.authorize(token, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, {
          ...update,
          revision: winner.revision,
          title: 'Revisão que deve ser desfeita',
        });
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.author, get)).json, winner);

    // Mesmo limite de retenção configurado em entries. Nunca promover uma versão.
    let current = winner;
    for (let index = 0; index < 10; index += 1) {
      const next = await post(sessions.author, {
        ...update,
        revision: current.revision,
        title: 'Revisão de retenção ' + index,
      });
      assert.equal(next.status, 200);
      current = next.json;
    }
    const retained = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(retained.totalDocs, 10);
    assert.ok(retained.docs.every((item) => item.version._status === 'draft'));
    assert.deepEqual((await post(sessions.author, get)).json, current);

    // A coleção nativa nunca ganha acesso de escrita genérico.
    assert.equal(
      (
        await request('/api/entries/' + id, {
          method: 'PATCH',
          headers: { Cookie: sessions.administrator },
          data: { _status: 'published' },
        })
      ).status,
      404,
    );
    console.log('OK: rascunho nativo, revisão concorrente única e rollback de auditoria.');
  } finally {
    if (id) await payload.delete({ collection: 'entries', id, overrideAccess: true });
    if (otherId) await payload.delete({ collection: 'entries', id: otherId, overrideAccess: true });
    const remaining = await payload.db.pool.query(
      'SELECT count(*)::int AS n FROM ntc_security.draft_heads',
    );
    assert.equal(remaining.rows[0].n, 0);
  }
}
