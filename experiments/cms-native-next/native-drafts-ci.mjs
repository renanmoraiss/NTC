import assert from 'node:assert/strict';
import { createNativeMfaService } from './native-mfa-service.mts';
import { readNativeNextMfaContext } from './native-next-environment.mts';
import { runDraftCommand } from './native-drafts.mts';

const path = '/api/ntc/admin/drafts';

export async function proveNativeDrafts({ payload, authority, request, sessions }) {
  const post = (cookie, data, extra = {}) =>
    request(path, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...extra }, data });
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
  let stage = 'criação, histórico, comparação e submissão';
  try {
    assert.equal((await post(null, input)).status, 401);
    assert.equal((await post(sessions.password, input)).status, 403);
    const sessionCheck = { command: 'session-check' };
    assert.equal((await post(null, sessionCheck)).status, 401);
    assert.equal((await post(sessions.password, sessionCheck)).status, 403);
    assert.equal((await post(sessions.author, { ...sessionCheck, slug: input.slug })).status, 400);
    const authorBinding = await post(sessions.author, sessionCheck);
    const editorBinding = await post(sessions.editor, sessionCheck);
    assert.equal(authorBinding.status, 200);
    assert.equal(editorBinding.status, 200);
    assert.deepEqual(Object.keys(authorBinding.json), ['binding']);
    assert.match(authorBinding.json.binding, /^[a-f0-9]{64}$/);
    assert.notEqual(authorBinding.json.binding, editorBinding.json.binding);
    const bindingHeader = { 'X-NTC-Draft-Session': authorBinding.json.binding };
    assert.deepEqual((await post(sessions.author, sessionCheck, bindingHeader)).json, authorBinding.json);
    assert.equal((await post(sessions.editor, sessionCheck, bindingHeader)).status, 403);
    assert.equal((await post(null, sessionCheck, bindingHeader)).status, 401);
    assert.equal((await post(sessions.password, sessionCheck, bindingHeader)).status, 403);
    assert.equal((await post(sessions.author, sessionCheck, { 'X-NTC-Draft-Session': 'invalid' })).status, 403);
    assert.equal((await post(sessions.editor, { ...input, slug: 'managed-binding-denied-ci' }, bindingHeader)).status, 403);
    const rejectedBindingWrite = await payload.db.pool.query(
      'SELECT id FROM public.entries WHERE slug = $1',
      ['managed-binding-denied-ci'],
    );
    assert.equal(rejectedBindingWrite.rowCount, 0);
    console.log('OK: vínculo editorial de sessão, MFA obrigatório e escrita cruzada recusada.');
    for (const data of [
      { ...input, owner: sessions.owners.editor },
      { ...input, _status: 'published' },
      { ...input, slug: 'api' },
      { ...input, slug: '880-2' },
      { ...input, slug: 'como-solicitar-servicos' },
      { ...input, slug: 'gestao-da-qualidade' },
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
    const boundRead = await post(sessions.author, get, bindingHeader);
    assert.deepEqual(boundRead.json, original);
    assert.equal(boundRead.headers['x-ntc-draft-session'], authorBinding.json.binding);
    const deniedBoundRead = await post(sessions.editor, get, bindingHeader);
    assert.equal(deniedBoundRead.status, 403);
    assert.equal(deniedBoundRead.headers['x-ntc-draft-session'], undefined);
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
    const library = { command: 'media', id, revision: original.revision, round: 0, after: 0 };
    assert.equal((await post(null, library)).status, 401);
    const foreignLibrary = { ...library, id: otherId, revision: other.json.revision };
    assert.equal((await post(sessions.author, foreignLibrary)).status, 404);
    const history = { command: 'history', id, revision: original.revision };
    assert.equal((await post(null, history)).status, 401);
    assert.equal((await post(sessions.password, history)).status, 403);
    assert.equal((await post(sessions.author, { ...history, id: otherId })).status, 404);
    assert.equal((await post(sessions.author, { ...history, owner: 1 })).status, 400);
    assert.equal((await post(sessions.author, { ...history, revision: 0 })).status, 400);
    const initialHistory = {
      id,
      revision: original.revision,
      reviewState: 'editing',
      reviewRound: 0,
      reviewAllowed: false,
      versions: [{ revision: original.revision, title: original.title }],
    };
    assert.deepEqual((await post(sessions.author, history)).json, initialHistory);
    assert.deepEqual((await post(sessions.editor, history)).json, initialHistory);
    assert.deepEqual((await post(sessions.administrator, history)).json, initialHistory);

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
    assert.equal((await post(sessions.author, history)).status, 409);
    const revisedHistory = await post(sessions.author, {
      ...history,
      revision: winner.revision,
    });
    assert.equal(revisedHistory.status, 200);
    assert.deepEqual(revisedHistory.json, {
      id,
      revision: winner.revision,
      reviewState: 'editing',
      reviewRound: 0,
      reviewAllowed: false,
      versions: [
        { revision: winner.revision, title: winner.title },
        { revision: original.revision, title: original.title },
      ],
    });
    const compare = {
      command: 'compare',
      id,
      revision: winner.revision,
      target: original.revision,
    };
    assert.equal((await post(null, compare)).status, 401);
    assert.equal((await post(sessions.password, compare)).status, 403);
    assert.equal((await post(sessions.author, { ...compare, id: otherId })).status, 404);
    const foreignTarget = { ...compare, target: other.json.revision };
    const currentTarget = { ...compare, target: winner.revision };
    assert.equal((await post(sessions.author, foreignTarget)).status, 404);
    assert.equal((await post(sessions.author, currentTarget)).status, 400);
    assert.equal((await post(sessions.author, { ...compare, target: 0 })).status, 400);
    assert.equal((await post(sessions.author, { ...compare, owner: 1 })).status, 400);
    for (const cookie of [sessions.author, sessions.editor, sessions.administrator]) {
      const comparison = await post(cookie, compare);
      assert.equal(comparison.status, 200);
      assert.deepEqual(comparison.json, { current: winner, previous: original });
    }
    const restore = { ...compare, command: 'restore' };
    assert.equal((await post(null, restore)).status, 401);
    assert.equal((await post(sessions.password, restore)).status, 403);
    assert.equal((await post(sessions.author, { ...restore, id: otherId })).status, 404);
    const foreignRestore = { ...foreignTarget, command: 'restore' };
    assert.equal((await post(sessions.author, foreignRestore)).status, 404);
    assert.equal((await post(sessions.author, { ...restore, title: 'Injeção' })).status, 400);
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
    const finalHistory = await post(sessions.author, { ...history, revision: current.revision });
    assert.equal(finalHistory.status, 200);
    assert.deepEqual(
      finalHistory.json.versions,
      retained.docs
        .map((item) => ({ revision: item.id, title: item.version.title }))
        .sort((a, b) => b.revision - a.revision),
    );
    assert.equal(finalHistory.json.versions.length, 10);
    assert.equal((await post(sessions.author, compare)).status, 409);
    assert.equal(
      (await post(sessions.author, { ...compare, revision: current.revision })).status,
      404,
    );
    assert.equal((await post(sessions.author, restore)).status, 409);
    const expiredRestore = { ...restore, revision: current.revision };
    assert.equal((await post(sessions.author, expiredRestore)).status, 404);
    console.log('OK: comparação autorizada, revisão obsoleta e versão expirada recusadas.');
    assert.deepEqual((await post(sessions.author, get)).json, current);
    console.log('OK: histórico editorial autorizado, retenção e revisão obsoleta recusada.');

    // A submissão congela a revisão atual, sem alterar o documento nem o histórico.
    const submit = { command: 'submit', id, revision: current.revision, round: 0 };
    assert.equal((await post(null, submit)).status, 401);
    assert.equal((await post(sessions.password, submit)).status, 403);
    assert.equal((await post(sessions.author, { ...submit, id: otherId })).status, 404);
    assert.equal((await post(sessions.author, { ...submit, title: 'Injeção' })).status, 400);
    const staleSubmit = { ...submit, revision: winner.revision };
    assert.equal((await post(sessions.author, staleSubmit)).status, 409);
    await assert.rejects(
      service.authorize(token, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, submit);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.author, get)).json, current);
    const submissions = await Promise.all([
      post(sessions.author, submit),
      post(sessions.editor, submit),
    ]);
    assert.deepEqual(submissions.map(({ status }) => status).sort(), [200, 409]);
    const submitted = { ...current, reviewState: 'submitted', reviewRound: 1 };
    const winnerIndex = submissions.findIndex(({ status }) => status === 200);
    const reviewer = { ...submitted, reviewAllowed: true };
    assert.deepEqual(submissions[winnerIndex].json, winnerIndex === 0 ? submitted : reviewer);
    assert.deepEqual((await post(sessions.editor, get)).json, reviewer);
    assert.equal((await post(sessions.author, submit)).status, 409);
    const blockedUpdate = { ...update, revision: current.revision };
    assert.equal((await post(sessions.editor, blockedUpdate)).status, 409);
    const lastTarget = finalHistory.json.versions[1].revision;
    const blockedRestore = {
      command: 'restore',
      id,
      revision: current.revision,
      target: lastTarget,
    };
    assert.equal((await post(sessions.administrator, blockedRestore)).status, 409);
    const readAfterSubmit = await post(sessions.author, {
      command: 'history',
      id,
      revision: current.revision,
    });
    assert.deepEqual(readAfterSubmit.json, {
      ...finalHistory.json,
      reviewState: 'submitted',
      reviewRound: 1,
    });
    assert.deepEqual((await post(sessions.author, get)).json, submitted);
    console.log('OK: submissão editorial única, revisão congelada e rollback.');

    stage = 'autorização e validação da decisão';
    const reject = { ...submit, command: 'decide', decision: 'reject', round: 1 };
    const approve = { ...reject, decision: 'approve' };
    assert.equal((await post(null, reject)).status, 401);
    assert.equal((await post(sessions.password, reject)).status, 403);
    assert.equal((await post(sessions.author, reject)).status, 404);
    assert.equal((await post(sessions.editor, { ...reject, decision: 'publish' })).status, 400);
    assert.equal((await post(sessions.editor, { ...reject, round: 2 })).status, 409);
    stage = 'rollback da rejeição';
    const editorToken = sessions.editor.slice(sessions.editor.indexOf('=') + 1);
    await assert.rejects(
      service.authorize(editorToken, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, reject);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.editor, get)).json, reviewer);
    stage = 'rejeição concorrente e releitura';
    const rejections = await Promise.all([
      post(sessions.editor, reject),
      post(sessions.administrator, reject),
    ]);
    assert.deepEqual(rejections.map(({ status }) => status).sort(), [200, 409]);
    const rejected = { ...current, reviewState: 'rejected', reviewRound: 1 };
    assert.deepEqual((await post(sessions.author, get)).json, rejected);
    assert.equal((await post(sessions.author, submit)).status, 409);
    stage = 'ressubmissão e recusa do ciclo anterior';
    const resubmit = { ...submit, round: 1 };
    const repeated = await post(sessions.author, resubmit);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.json.reviewRound, 2);
    assert.equal((await post(sessions.editor, approve)).status, 409);
    stage = 'rollback da aprovação';
    const newApproval = { ...approve, round: 2 };
    await assert.rejects(
      service.authorize(editorToken, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, newApproval);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.author, get)).json, repeated.json);
    stage = 'aprovação concorrente e preservação das versões';
    const decisions = await Promise.all([
      post(sessions.editor, newApproval),
      post(sessions.administrator, newApproval),
    ]);
    assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409]);
    const approved = { ...current, reviewState: 'approved', reviewRound: 2 };
    assert.deepEqual((await post(sessions.author, get)).json, approved);
    assert.equal((await post(sessions.editor, blockedUpdate)).status, 409);
    assert.equal((await post(sessions.administrator, blockedRestore)).status, 409);
    assert.equal((await post(sessions.editor, { ...reject, round: 2 })).status, 409);
    assert.equal((await post(sessions.author, { ...submit, round: 2 })).status, 409);
    const afterDecision = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(afterDecision.totalDocs, 10);
    assert.ok(afterDecision.docs.every((item) => item.version._status === 'draft'));
    assert.deepEqual(
      afterDecision.docs.map((item) => item.id).sort((a, b) => a - b),
      retained.docs.map((item) => item.id).sort((a, b) => a - b),
    );
    console.log('OK: decisão editorial, rollback, concorrência e ciclo anterior recusado.');

    stage = 'prévia autenticada da revisão aprovada';
    const preview = { command: 'preview', id, revision: current.revision, round: 2 };
    assert.equal((await post(null, preview)).status, 401);
    assert.equal((await post(sessions.password, preview)).status, 403);
    assert.equal((await post(sessions.author, { ...preview, id: otherId })).status, 404);
    assert.equal((await post(sessions.author, { ...preview, round: 1 })).status, 409);
    const stalePreview = { ...preview, revision: winner.revision };
    assert.equal((await post(sessions.editor, stalePreview)).status, 409);
    assert.equal((await post(sessions.author, { ...preview, title: 'Injeção' })).status, 400);
    for (const cookie of [sessions.author, sessions.editor, sessions.administrator]) {
      const result = await post(cookie, preview);
      assert.equal(result.status, 200);
      assert.deepEqual(result.json, approved);
      assert.match(result.headers['cache-control'] ?? '', /private, no-store/i);
      assert.match(result.headers['x-robots-tag'] ?? '', /noindex/i);
      assert.ok(!result.headers['set-cookie']);
    }
    assert.deepEqual((await post(sessions.author, get)).json, approved);
    const versionsAfterPreview = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.deepEqual(versionsAfterPreview.docs, afterDecision.docs);
    console.log('OK: prévia autenticada sem alteração de conteúdo ou versões.');

    stage = 'recusa da escrita genérica';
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
    stage = 'publicação controlada da revisão aprovada';
    const check = { command: 'publish-check', slug: input.slug };
    const receipt = { command: 'publication', slug: input.slug };
    assert.equal((await post(sessions.author, check)).status, 404);
    assert.equal((await post(sessions.editor, receipt)).status, 404);
    const plan = await post(sessions.editor, check);
    assert.equal(plan.status, 200);
    assert.deepEqual(plan.json, { id, revision: current.revision, round: 2, slug: input.slug });
    const publish = {
      command: 'publish',
      confirmed: true,
      id,
      revision: current.revision,
      round: 2,
    };
    assert.equal((await post(sessions.author, publish)).status, 404);
    assert.equal((await post(sessions.editor, { ...publish, round: 1 })).status, 409);
    assert.equal((await post(sessions.editor, { ...publish, confirmed: false })).status, 400);
    const reviewerToken = sessions.editor.slice(sessions.editor.indexOf('=') + 1);
    // Uma revisão já aprovada não pode publicar em rota fixa, mesmo se o slug
    // persistido mudar por uma operação externa. Simulação integralmente revertida.
    const routeRollback = new Error('rollback occupied route fixture');
    await assert.rejects(
      service.authorize(reviewerToken, 'admin.access', undefined, async (client, actor) => {
        for (const occupied of ['880-2', 'como-solicitar-servicos', 'gestao-da-qualidade']) {
          const entry = await client.query('UPDATE public.entries SET slug = $2 WHERE id = $1', [id, occupied]);
          const versions = await client.query('UPDATE public._entries_v SET version_slug = $2 WHERE parent_id = $1', [id, occupied]);
          assert.equal(entry.rowCount, 1);
          assert.ok(versions.rowCount > 0);
          assert.equal((await runDraftCommand(client, actor, publish)).status, 409);
        }
        throw routeRollback;
      }),
      (error) => error === routeRollback,
    );
    assert.deepEqual((await post(sessions.editor, check)).json, plan.json);
    console.log('OK: rotas fixas e alias recusados na criação e publicação, sem escrita persistida.');
    const failPublication = async (client, actor) => {
      await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
      return runDraftCommand(client, actor, publish);
    };
    const failingWrite = service.authorize(
      reviewerToken,
      'admin.access',
      undefined,
      failPublication,
    );
    await assert.rejects(failingWrite, { code: 'P0001' });
    assert.deepEqual((await post(sessions.editor, check)).json, plan.json);
    assert.deepEqual((await post(sessions.author, get)).json, approved);
    const receipts = async () => (await payload.db.pool.query(
      `SELECT entry_id, round, approved_revision, published_revision, publisher_id,
        digest_profile, encode(content_digest, 'hex') AS digest, dependencies
      FROM ntc_security.publication_receipts WHERE entry_id = $1 ORDER BY round`,
      [id],
    )).rows;
    const withdrawalReceipts = async () => (await payload.db.pool.query(
      `SELECT entry_id, round, published_revision, reopened_revision, actor_id
      FROM ntc_security.publication_withdrawals WHERE entry_id = $1 ORDER BY round`,
      [id],
    )).rows;
    assert.deepEqual(await receipts(), []);
    const publications = await Promise.all([
      post(sessions.editor, publish),
      post(sessions.administrator, publish),
    ]);
    assert.deepEqual(publications.map((item) => item.status).sort(), [200, 404]);
    const published = publications.find((item) => item.status === 200).json;
    assert.ok(published.publishedRevision > current.revision);
    assert.deepEqual(published, {
      ...plan.json,
      publishedRevision: published.publishedRevision,
      status: 'published',
    });
    assert.deepEqual((await post(sessions.author, receipt)).json, published);
    const firstReceipts = await receipts();
    assert.equal(firstReceipts.length, 1);
    const firstReceipt = firstReceipts[0];
    assert.equal(firstReceipt.approved_revision, published.revision);
    assert.equal(firstReceipt.published_revision, published.publishedRevision);
    assert.equal(firstReceipt.round, published.round);
    assert.ok([sessions.owners.editor, sessions.owners.administrator].includes(firstReceipt.publisher_id));
    assert.equal(firstReceipt.digest_profile, 'ntc-publication-jsonb-v1');
    assert.match(firstReceipt.digest, /^[a-f0-9]{64}$/);
    assert.deepEqual(firstReceipt.dependencies, { categories: [], media: [] });
    const provenance = (target) => ({ command: 'publication-provenance', id, target });
    const publicationHistory = (before = 0) => ({ command: 'publication-history', id, before });
    const firstPage = await post(sessions.author, publicationHistory());
    assert.equal(firstPage.status, 200);
    assert.deepEqual(firstPage.json, { id, docs: [
      { publishedRevision: published.publishedRevision, classification: 'verified', current: true },
    ], next: null });
    assert.equal((await post(null, publicationHistory())).status, 401);
    assert.equal((await post(sessions.password, publicationHistory())).status, 403);
    assert.equal((await post(sessions.author, { ...publicationHistory(), id: otherId })).status, 404);
    for (const malformed of [{ before: -1 }, { before: '0' }, { before: 2147483648 }, { extra: true }]) {
      assert.equal((await post(sessions.author, { ...publicationHistory(), ...malformed })).status, 400);
    }
    const firstProof = { id, publishedRevision: published.publishedRevision, classification: 'verified' };
    assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    assert.equal((await post(null, provenance(published.publishedRevision))).status, 401);
    assert.equal((await post(sessions.password, provenance(published.publishedRevision))).status, 403);
    assert.equal((await post(sessions.author, { ...provenance(published.publishedRevision), id: otherId })).status, 404);
    assert.equal((await post(sessions.author, { ...provenance(published.publishedRevision), extra: true })).status, 400);
    assert.equal((await post(null, receipt)).status, 401);
    assert.equal((await post(sessions.author, get)).status, 404);
    const native = await payload.findByID({ collection: 'entries', id, overrideAccess: true });
    assert.equal(native._status, 'published');
    assert.equal(native.title, approved.title);
    assert.ok(native.publicationDate);
    const publishedVersions = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(publishedVersions.totalDocs, 10);
    const latest = publishedVersions.docs.find((item) => item.id === published.publishedRevision);
    assert.equal(latest.version._status, 'published');
    assert.equal(latest.version.title, approved.title);
    stage = 'retirada concorrente, histórico e republicação';
    const withdrawCheck = { command: 'unpublish-check', slug: input.slug };
    const withdrawPlan = await post(sessions.editor, withdrawCheck);
    assert.equal(withdrawPlan.status, 200);
    const { status: publishedStatus, ...expectedPlan } = published;
    assert.equal(publishedStatus, 'published');
    assert.deepEqual(withdrawPlan.json, expectedPlan);
    const withdraw = {
      command: 'unpublish',
      confirmed: true,
      id,
      revision: published.revision,
      publishedRevision: published.publishedRevision,
      round: published.round,
    };
    assert.equal((await post(null, withdrawCheck)).status, 401);
    assert.equal((await post(sessions.password, withdraw)).status, 403);
    assert.equal((await post(sessions.author, withdrawCheck)).status, 404);
    assert.equal((await post(sessions.author, withdraw)).status, 404);
    assert.equal((await post(sessions.editor, { ...withdraw, confirmed: false })).status, 400);
    assert.equal((await post(sessions.editor, { ...withdraw, round: 1 })).status, 409);
    const failWithdrawal = service.authorize(
      reviewerToken,
      'admin.access',
      undefined,
      async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, withdraw);
      },
    );
    await assert.rejects(failWithdrawal, { code: 'P0001' });
    assert.deepEqual((await post(sessions.editor, receipt)).json, published);
    assert.deepEqual(await withdrawalReceipts(), []);
    const withdrawals = await Promise.all([
      post(sessions.editor, withdraw),
      post(sessions.administrator, withdraw),
    ]);
    assert.deepEqual(withdrawals.map((item) => item.status).sort(), [200, 404]);
    const withdrawn = withdrawals.find((item) => item.status === 200).json;
    assert.ok(withdrawn.revision > published.publishedRevision);
    assert.deepEqual(withdrawn, {
      id,
      slug: input.slug,
      revision: withdrawn.revision,
      withdrawnRevision: published.publishedRevision,
      round: 2,
      status: 'draft',
    });
    assert.equal((await post(sessions.author, receipt)).status, 404);
    const retainedWithdrawals = await withdrawalReceipts();
    assert.equal(retainedWithdrawals.length, 1);
    assert.equal(retainedWithdrawals[0].round, published.round);
    assert.equal(retainedWithdrawals[0].published_revision, published.publishedRevision);
    assert.equal(retainedWithdrawals[0].reopened_revision, withdrawn.revision);
    assert.deepEqual(await receipts(), firstReceipts);
    assert.equal((await post(sessions.editor, check)).status, 409);
    const reopened = await post(sessions.author, get);
    assert.equal(reopened.status, 200);
    assert.deepEqual(reopened.json, {
      ...approved,
      revision: withdrawn.revision,
      reviewState: 'editing',
      reviewAllowed: false,
    });
    const retainedPublication = await payload.db.pool.query(
      'SELECT version__status, latest FROM public._entries_v WHERE id = $1 AND parent_id = $2',
      [published.publishedRevision, id],
    );
    assert.deepEqual(retainedPublication.rows, [{ version__status: 'published', latest: false }]);
    const draftHistory = await post(sessions.author, {
      command: 'history',
      id,
      revision: withdrawn.revision,
    });
    assert.equal(draftHistory.status, 200);
    assert.equal(draftHistory.json.versions.length, 10);
    const historyIds = draftHistory.json.versions.map((item) => item.revision);
    assert.ok(historyIds.includes(published.publishedRevision));
    assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    const historyTarget = { command: 'compare', id, revision: withdrawn.revision, target: published.publishedRevision };
    assert.equal((await post(sessions.author, historyTarget)).status, 200);
    // Alterações apenas dentro de transação de prova: restaurar tudo via rollback explícito.
    const rollbackProof = new Error('rollback provenance fixture');
    await assert.rejects(
      service.authorize(reviewerToken, 'admin.access', undefined, async (client, actor) => {
        const changed = await client.query(
          "UPDATE public._entries_v SET version_summary = 'Divergência sintética' WHERE id = $1",
          [published.publishedRevision],
        );
        assert.equal(changed.rowCount, 1);
        const divergent = await runDraftCommand(client, actor, provenance(published.publishedRevision));
        assert.deepEqual(divergent.body, { ...firstProof, classification: 'inconsistent' });
        assert.equal((await runDraftCommand(client, actor, historyTarget)).status, 404);
        assert.equal((await runDraftCommand(client, actor, { ...historyTarget, command: 'restore' })).status, 404);
        const relabelled = await client.query(
          "UPDATE public._entries_v SET version__status = 'draft', version_publication_date = NULL WHERE id = $1",
          [published.publishedRevision],
        );
        assert.equal(relabelled.rowCount, 1);
        const disguised = await runDraftCommand(client, actor, provenance(published.publishedRevision));
        assert.deepEqual(disguised.body, { ...firstProof, classification: 'inconsistent' });
        assert.equal((await runDraftCommand(client, actor, historyTarget)).status, 404);
        assert.equal((await runDraftCommand(client, actor, { ...historyTarget, command: 'restore' })).status, 404);
        const orphan = await client.query(
          `UPDATE public._entries_v SET version__status = 'published', version_publication_date = now()
          WHERE parent_id = $1 AND id = $2 AND version__status = 'draft' RETURNING id`,
          [id, published.revision],
        );
        assert.equal(orphan.rowCount, 1);
        const orphanTarget = provenance(published.revision);
        const unknown = await runDraftCommand(client, actor, orphanTarget);
        assert.deepEqual(unknown.body, { id, publishedRevision: published.revision, classification: 'indeterminate' });
        const page = await runDraftCommand(client, actor, publicationHistory());
        assert.deepEqual(page.body, { id, docs: [
          { publishedRevision: published.publishedRevision, classification: 'inconsistent', current: false },
          { publishedRevision: published.revision, classification: 'indeterminate', current: false },
        ], next: null });
        const orphanCompare = { ...historyTarget, target: published.revision };
        assert.equal((await runDraftCommand(client, actor, orphanCompare)).status, 404);
        assert.equal((await runDraftCommand(client, actor, { ...orphanCompare, command: 'restore' })).status, 404);
        throw rollbackProof;
      }),
      (error) => error === rollbackProof,
    );
    assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    console.log('OK: proveniência verificada, versão órfã indeterminada e divergência bloqueada, sem promover legado.');
    let revised = await post(sessions.author, {
      command: 'update',
      id,
      revision: withdrawn.revision,
      title: 'Conteúdo revisado após retirada',
      summary: reopened.json.summary,
    });
    assert.equal(revised.status, 200);
    stage = 'retenção de evidência após mais de dez novas revisões';
    const protectedIds = [published.revision, published.publishedRevision, withdrawn.revision];
    const discardedRevision = revised.json.revision;
    const recentIds = [];
    for (let index = 0; index < 11; index += 1) {
      const next = await post(sessions.author, {
        command: 'update', id, revision: revised.json.revision,
        title: 'Conteúdo revisado após retirada', summary: revised.json.summary,
      });
      assert.equal(next.status, 200);
      revised = next;
      recentIds.push(next.json.revision);
      if (index < 9) continue;
      const retainedRows = await payload.db.pool.query(
        'SELECT id FROM public._entries_v WHERE parent_id = $1 ORDER BY id DESC', [id],
      );
      assert.deepEqual(
        retainedRows.rows.map((item) => item.id),
        [...recentIds.slice(-10).reverse(), ...protectedIds.slice().reverse()],
      );
      assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    }
    stage = 'barreira SQL de exclusão de versões protegidas';
    const deletionClient = await payload.db.pool.connect();
    try {
      for (const target of [...protectedIds, revised.json.revision]) {
        await deletionClient.query('BEGIN');
        try {
          const deleted = await deletionClient.query(
            'DELETE FROM public._entries_v WHERE parent_id = $1 AND id = $2', [id, target],
          );
          assert.equal(deleted.rowCount, 1);
          await assert.rejects(deletionClient.query('COMMIT'), {
            code: '23514', constraint: 'ntc_protected_version_delete',
          });
        } finally {
          await deletionClient.query('ROLLBACK');
        }
        const preservedVersion = await deletionClient.query(
          'SELECT id FROM public._entries_v WHERE parent_id = $1 AND id = $2', [id, target],
        );
        assert.deepEqual(preservedVersion.rows, [{ id: target }]);
      }
      await deletionClient.query('BEGIN');
      try {
        // O banco não impede a exclusão de versão de trabalho sem vínculo protegido.
        const unprotected = await deletionClient.query(
          'DELETE FROM public._entries_v WHERE parent_id = $1 AND id = $2', [id, recentIds[1]],
        );
        assert.equal(unprotected.rowCount, 1);
        await deletionClient.query('SET CONSTRAINTS public.ntc_protected_version_delete IMMEDIATE');
      } finally {
        await deletionClient.query('ROLLBACK');
      }
    } finally {
      deletionClient.release();
    }
    assert.deepEqual((await post(sessions.author, get)).json, revised.json);
    assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    console.log('OK: PostgreSQL recusa commit de exclusão de quatro revisões protegidas e permite poda não vinculada.');
    const recentHistory = await post(sessions.author, { command: 'history', id, revision: revised.json.revision });
    assert.equal(recentHistory.status, 200);
    assert.deepEqual(recentHistory.json.versions.map((item) => item.revision), recentIds.slice(-10).reverse());
    const oldPublic = { command: 'compare', id, revision: revised.json.revision, target: published.publishedRevision };
    const oldComparison = await post(sessions.author, oldPublic);
    assert.equal(oldComparison.status, 200);
    assert.equal(oldComparison.json.previous.revision, published.publishedRevision);
    assert.equal(oldComparison.json.previous.title, approved.title);
    assert.equal((await post(sessions.author, { ...oldPublic, target: discardedRevision })).status, 404);
    assert.equal((await post(sessions.author, { ...oldPublic, target: published.revision })).status, 404);
    const retentionRollback = new Error('rollback retention fixture');
    await assert.rejects(
      service.authorize(reviewerToken, 'admin.access', undefined, async (client, actor) => {
        const restored = await runDraftCommand(client, actor, { ...oldPublic, command: 'restore' });
        assert.equal(restored.status, 200);
        assert.equal(restored.body.title, approved.title);
        assert.ok(restored.body.revision > revised.json.revision);
        assert.equal(restored.body.reviewState, 'editing');
        const retained = await client.query(
          'SELECT id FROM public._entries_v WHERE parent_id = $1 ORDER BY id DESC', [id],
        );
        assert.deepEqual(retained.rows.map((item) => item.id),
          [restored.body.revision, ...recentIds.slice(-9).reverse(), ...protectedIds.slice().reverse()]);
        throw retentionRollback;
      }),
      (error) => error === retentionRollback,
    );
    assert.deepEqual((await post(sessions.author, get)).json, revised.json);
    console.log('OK: retenção de snapshots por recibo, dez versões recentes, poda repetida e restauração histórica com rollback.');
    stage = 'republicação após retenção protegida';
    const submitAgain = { command: 'submit', id, revision: revised.json.revision, round: 2 };
    assert.equal((await post(sessions.author, submitAgain)).status, 200);
    const reapprove = { ...submitAgain, command: 'decide', round: 3, decision: 'approve' };
    assert.equal((await post(sessions.editor, reapprove)).status, 200);
    const returnCheck = { command: 'return-check', slug: input.slug };
    const returnPlan = await post(sessions.editor, returnCheck);
    assert.equal(returnPlan.status, 200);
    assert.equal((await post(sessions.author, returnCheck)).status, 404);
    const cancel = {
      command: 'return',
      confirmed: true,
      id,
      revision: revised.json.revision,
      round: 3,
    };
    assert.equal((await post(sessions.author, cancel)).status, 404);
    assert.equal((await post(sessions.editor, { ...cancel, confirmed: false })).status, 400);
    await assert.rejects(
      service.authorize(reviewerToken, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, cancel);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.editor, returnCheck)).json, returnPlan.json);
    const returned = await Promise.all([
      post(sessions.editor, cancel),
      post(sessions.administrator, cancel),
    ]);
    assert.deepEqual(returned.map((item) => item.status).sort(), [200, 409]);
    const returnedDraft = await post(sessions.author, get);
    assert.equal(returnedDraft.status, 200);
    assert.deepEqual(returnedDraft.json, {
      ...revised.json,
      reviewRound: 3,
      reviewState: 'editing',
    });
    const stalePublish = { ...cancel, command: 'publish' };
    assert.equal((await post(sessions.editor, stalePublish)).status, 409);
    assert.equal((await post(sessions.editor, reapprove)).status, 409);
    const finalSubmit = { ...submitAgain, round: 3 };
    assert.equal((await post(sessions.author, finalSubmit)).status, 200);
    const finalApprove = { ...reapprove, round: 4 };
    assert.equal((await post(sessions.editor, finalApprove)).status, 200);
    assert.equal((await post(sessions.editor, cancel)).status, 409);
    const republish = { ...publish, revision: revised.json.revision, round: 4 };
    const republished = await post(sessions.editor, republish);
    assert.equal(republished.status, 200);
    assert.ok(republished.json.publishedRevision > published.publishedRevision);
    assert.equal((await post(sessions.editor, withdraw)).status, 409);
    assert.deepEqual((await post(sessions.author, receipt)).json, republished.json);
    const finalReceipts = await receipts();
    assert.equal(finalReceipts.length, 2);
    assert.deepEqual(finalReceipts[0], firstReceipt);
    assert.equal(finalReceipts[1].round, 4);
    assert.equal(finalReceipts[1].approved_revision, revised.json.revision);
    assert.equal(finalReceipts[1].published_revision, republished.json.publishedRevision);
    assert.notEqual(finalReceipts[1].digest, firstReceipt.digest);
    assert.deepEqual((await post(sessions.author, provenance(republished.json.publishedRevision))).json,
      { id, publishedRevision: republished.json.publishedRevision, classification: 'verified' });
    assert.deepEqual((await post(sessions.author, provenance(published.publishedRevision))).json, firstProof);
    assert.deepEqual(await withdrawalReceipts(), retainedWithdrawals);
    for (const table of ['publication_receipts', 'publication_withdrawals']) {
      await assert.rejects(payload.db.pool.query('DELETE FROM ntc_security.' + table), { code: '42501' });
      await assert.rejects(payload.db.pool.query('TRUNCATE ntc_security.' + table), { code: '42501' });
    }
    const firstHistorical = { publishedRevision: published.publishedRevision, classification: 'verified', current: false };
    const secondHistorical = { publishedRevision: republished.json.publishedRevision, classification: 'verified', current: true };
    assert.deepEqual((await post(sessions.author, publicationHistory())).json,
      { id, docs: [secondHistorical, firstHistorical], next: null });
    assert.deepEqual((await post(sessions.author, publicationHistory(secondHistorical.publishedRevision))).json,
      { id, docs: [firstHistorical], next: null });
    assert.deepEqual((await post(sessions.author, publicationHistory(firstHistorical.publishedRevision))).json,
      { id, docs: [], next: null });
    // Produzir mais de uma página sem novos ciclos efetivos nem alterar auditoria.
    const paginationRollback = new Error('rollback publication pagination fixture');
    await assert.rejects(
      service.authorize(reviewerToken, 'admin.access', undefined, async (client, actor) => {
        const inserted = await client.query(
          `INSERT INTO public._entries_v (
            parent_id, version_owner_id, version_slug, version_title, version_kind,
            version_summary, version_created_at, version_updated_at, version_publication_date,
            version__status, latest
          ) SELECT parent_id, version_owner_id, version_slug, version_title, version_kind,
            version_summary, version_created_at, version_updated_at, version_publication_date,
            'published', false FROM public._entries_v CROSS JOIN generate_series(1, 6)
          WHERE id = $1 RETURNING id`, [published.publishedRevision],
        );
        assert.equal(inserted.rowCount, 6);
        const expected = inserted.rows.map(({ id }) => ({ publishedRevision: id, classification: 'indeterminate', current: false }))
          .sort((a, b) => b.publishedRevision - a.publishedRevision);
        const page1 = await runDraftCommand(client, actor, publicationHistory());
        assert.deepEqual(page1.body, { id, docs: expected.slice(0, 5), next: expected[4].publishedRevision });
        const page2 = await runDraftCommand(client, actor, publicationHistory(page1.body.next));
        assert.deepEqual(page2.body, { id, docs: [expected[5], secondHistorical, firstHistorical], next: null });
        throw paginationRollback;
      }),
      (error) => error === paginationRollback,
    );
    assert.deepEqual((await post(sessions.author, publicationHistory())).json,
      { id, docs: [secondHistorical, firstHistorical], next: null });
    console.log('OK: histórico de publicações paginado, acesso restrito, órfãos explícitos e cursor sem repetição.');
    console.log('OK: recibos imutáveis por ciclo, retirada vinculada e rollback transacional.');
    const finalEntry = await payload.findByID({ collection: 'entries', id, overrideAccess: true });
    assert.equal(finalEntry.title, revised.json.title);
    assert.equal(finalEntry._status, 'published');
    console.log('OK: retirada concorrente, rollback, histórico e republicação em novo ciclo.');
    console.log('OK: publicação nativa única, rollback e recibo privado da revisão aprovada.');
    console.log('OK: rascunho nativo, revisão concorrente única e rollback de auditoria.');
  } catch (error) {
    console.error('Falha na prova editorial: ' + stage);
    throw error;
  } finally {
    if (id) await payload.delete({ collection: 'entries', id, overrideAccess: true });
    if (otherId) await payload.delete({ collection: 'entries', id: otherId, overrideAccess: true });
    const remaining = await payload.db.pool.query(
      'SELECT count(*)::int AS n FROM ntc_security.draft_heads',
    );
    assert.equal(remaining.rows[0].n, 0);
  }
}
