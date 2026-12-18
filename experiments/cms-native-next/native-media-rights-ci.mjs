import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createNativeMfaService } from './native-mfa-service.mts';
import { readNativeNextMfaContext } from './native-next-environment.mts';
import { runMediaRights } from './native-media-rights.mts';
import { runDraftCommand } from './native-drafts.mjs';

const path = '/api/ntc/admin/media/rights';
const drafts = '/api/ntc/admin/drafts';

export async function proveMediaRights({ payload, authority, request, sessions }) {
  const pool = payload.db.pool;
  const post = (cookie, data) => request(path, { headers: cookie ? { Cookie: cookie } : {}, data });
  const draft = (data) => request(drafts, { headers: { Cookie: sessions.author }, data });
  let mediaId;
  let draftId;
  let frozenId;
  let publishedId;
  let staleId;
  let stage = 'preparação da mídia privada';
  try {
    const image = await sharp({
      create: { width: 3, height: 2, channels: 3, background: '#346789' },
    })
      .png()
      .toBuffer();
    const uploaded = await request('/api/ntc/admin/media/upload', {
      raw: image,
      headers: {
        Cookie: sessions.author,
        'Content-Type': 'application/octet-stream',
        'X-NTC-Media-Title': 'M%C3%ADdia%20de%20direitos',
        'X-NTC-Media-Alt': 'Alternativa',
      },
    });
    assert.equal(uploaded.status, 201);
    mediaId = uploaded.json.id;
    const get = { command: 'get', id: mediaId };
    const own = await post(sessions.author, get);
    assert.equal(own.status, 200);
    assert.equal(own.json.rights, 'authorized');
    assert.equal(own.json.round, 0);
    assert.equal(own.json.decisionAllowed, false);
    assert.equal(own.json.sha256, uploaded.json.sha256);
    assert.match(own.headers['cache-control'], /private, no-store/i);
    assert.equal((await post(null, get)).status, 401);
    assert.equal((await post(sessions.password, get)).status, 403);
    const decision = {
      command: 'decide',
      id: mediaId,
      sha256: own.json.sha256,
      round: 0,
      confirmed: true,
      decision: 'revoke',
    };
    stage = 'recusas e rollback';
    assert.equal((await post(sessions.author, decision)).status, 403);
    for (const invalid of [
      { ...decision, evidence: '' },
      { ...decision, evidence: 'https://example.invalid' },
      { ...decision, confirmed: false },
      { ...decision, ownerId: sessions.owners.editor },
    ]) {
      assert.equal((await post(sessions.editor, invalid)).status, 400);
    }
    const wrong = { ...decision, sha256: '0'.repeat(64) };
    assert.equal((await post(sessions.editor, wrong)).status, 409);
    const mfa = createNativeMfaService(authority, readNativeNextMfaContext());
    const token = sessions.editor.slice(sessions.editor.indexOf('=') + 1);
    const rollback = async (client, actor) => {
      await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
      return runMediaRights(client, actor, decision);
    };
    await assert.rejects(mfa.authorize(token, 'admin.access', undefined, rollback), {
      code: 'P0001',
    });
    assert.deepEqual((await post(sessions.author, get)).json, own.json);

    stage = 'uso editorial imediatamente após upload sem aprovação adicional';
    const preserved = { blockType: 'heading', text: 'Seção preservada', level: 'h2' };
    const created = await draft({
      command: 'create',
      slug: 'managed-media-rights-ci',
      kind: 'page',
      title: 'Direitos sintéticos',
      summary: 'Preservar texto',
      body: [preserved, { blockType: 'image', media: mediaId, alt: 'Alternativa', caption: '' }],
      categories: [],
    });
    assert.equal(created.status, 201);
    draftId = created.json.id;
    const frozen = await draft({
      command: 'create',
      slug: 'managed-frozen-rights-ci',
      kind: 'page',
      title: 'Rascunho aprovado com imagem',
      summary: 'Preservar este resumo',
      body: [{ blockType: 'image', media: mediaId, alt: 'Alternativa', caption: '' }],
      categories: [],
    });
    assert.equal(frozen.status, 201);
    frozenId = frozen.json.id;
    const submit = {
      command: 'submit',
      id: frozenId,
      revision: frozen.json.revision,
      round: 0,
    };
    const submitted = await draft(submit);
    assert.equal(submitted.status, 200);
    const editorial = (cookie, data) => request(drafts, { headers: { Cookie: cookie }, data });
    const approve = { ...submit, command: 'decide', round: 1, decision: 'approve' };
    const approvedDraft = await editorial(sessions.editor, approve);
    assert.equal(approvedDraft.status, 200);
    assert.equal(approvedDraft.json.reviewState, 'approved');
    stage = 'publicação imediata de mídia gerenciada após revisão do conteúdo';
    const preparePublication = async (slug) => {
      const created = await draft({
        command: 'create',
        slug,
        kind: 'page',
        title: 'Publicação sintética com imagem',
        summary: '',
        body: [{ blockType: 'image', media: mediaId, alt: 'Alternativa', caption: '' }],
        categories: [],
      });
      assert.equal(created.status, 201);
      const target = { id: created.json.id, revision: created.json.revision };
      assert.equal((await draft({ command: 'submit', ...target, round: 0 })).status, 200);
      const approved = await editorial(sessions.editor, {
        command: 'decide',
        ...target,
        round: 1,
        decision: 'approve',
      });
      assert.equal(approved.status, 200);
      return { command: 'publish', confirmed: true, ...target, round: 1 };
    };
    const publish = await preparePublication('managed-published-rights-ci');
    publishedId = publish.id;
    const receipt = { command: 'publication', slug: 'managed-published-rights-ci' };
    const published = await editorial(sessions.editor, publish);
    assert.equal(published.status, 200);
    assert.deepEqual((await draft(receipt)).json, published.json);
    stage = 'proveniência estrutural e dependências da publicação';
    const provenance = { command: 'publication-provenance', id: publishedId, target: published.json.publishedRevision };
    const publicationHistory = { command: 'publication-history', id: publishedId, before: 0 };
    const verified = { id: publishedId, publishedRevision: published.json.publishedRevision, classification: 'verified' };
    assert.deepEqual((await draft(provenance)).json, verified);
    const publicationEvidenceRows = await pool.query(
      'SELECT dependencies FROM ntc_security.publication_receipts WHERE entry_id = $1 AND round = 1',
      [publishedId],
    );
    assert.deepEqual(publicationEvidenceRows.rows, [{ dependencies: { categories: [], media: [{ id: mediaId, sha256: own.json.sha256 }] } }]);
    const evidenceRollback = new Error('rollback structural provenance fixture');
    await assert.rejects(
      mfa.authorize(token, 'admin.access', undefined, async (client, actor) => {
        for (const [sql, target, classification] of [
          ["UPDATE public._entries_v_blocks_image SET alt = 'Alternativa divergente' WHERE _parent_id = $1", published.json.publishedRevision, 'inconsistent'],
          ["UPDATE public._entries_v_blocks_image SET caption = 'Legenda divergente' WHERE _parent_id = $1", published.json.revision, 'inconsistent'],
          ["UPDATE public._entries_v_blocks_image SET _order = 2 WHERE _parent_id = $1", published.json.publishedRevision, 'inconsistent'],
          ['DELETE FROM public._entries_v WHERE id = $1', published.json.revision, 'indeterminate'],
          ['DELETE FROM public._entries_v WHERE id = $1', published.json.publishedRevision, 'indeterminate'],
        ]) {
          await client.query('SAVEPOINT evidence_probe');
          const changed = await client.query(sql, [target]);
          assert.equal(changed.rowCount, 1);
          const proof = await runDraftCommand(client, actor, provenance);
          assert.equal(proof.status, 200);
          assert.deepEqual(proof.body, { ...verified, classification });
          const history = await runDraftCommand(client, actor, publicationHistory);
          assert.deepEqual(history.body, { id: publishedId, docs: [
            { publishedRevision: provenance.target, classification, current: true },
          ], next: null });
          await client.query('ROLLBACK TO SAVEPOINT evidence_probe');
          await client.query('RELEASE SAVEPOINT evidence_probe');
          assert.deepEqual((await runDraftCommand(client, actor, provenance)).body, verified);
        }
        throw evidenceRollback;
      }),
      (error) => error === evidenceRollback,
    );
    assert.deepEqual((await draft(provenance)).json, verified);
    assert.deepEqual((await draft(receipt)).json, published.json);
    console.log('OK: digest estrutural, dependências de mídia, snapshots ausentes e rollback de proveniência.');
    const stale = await preparePublication('managed-stale-rights-ci');
    staleId = stale.id;
    const library = {
      command: 'media',
      id: draftId,
      revision: created.json.revision,
      round: 0,
      after: 0,
    };
    const available = await draft(library);
    assert.equal(available.status, 200);
    const eligibleIds = available.json.docs.map((item) => item.id);
    assert.deepEqual(eligibleIds, [mediaId]);
    const preview = {
      command: 'preview',
      id: draftId,
      revision: created.json.revision,
      round: 0,
    };
    assert.equal((await draft(preview)).status, 200);
    const check = { command: 'repair-check', slug: 'managed-media-rights-ci' };
    assert.equal((await draft(check)).status, 409);

    stage = 'revogação concorrente e bloqueio editorial';
    const revoke = decision;
    const reversals = await Promise.all([
      post(sessions.editor, revoke),
      post(sessions.administrator, revoke),
    ]);
    assert.deepEqual(reversals.map((item) => item.status).sort(), [200, 409]);
    const current = await post(sessions.author, get);
    assert.equal(current.json.rights, 'restricted');
    assert.equal(current.json.round, 1);
    assert.equal((await post(sessions.editor, decision)).status, 409);
    // Metadados forjados não contornam a retirada manual registrada.
    await pool.query(
      "UPDATE public.media SET rights = 'authorized', _status = 'published' WHERE id = $1",
      [mediaId],
    );
    assert.equal((await post(sessions.editor, get)).status, 409);
    const forged = await draft({
      command: 'create',
      slug: 'managed-forged-rights-ci',
      kind: 'page',
      title: 'Prova de direitos inconsistentes',
      summary: '',
      body: [{ blockType: 'image', media: mediaId, alt: 'Alternativa', caption: '' }],
      categories: [],
    });
    assert.equal(forged.status, 400);
    await pool.query(
      "UPDATE public.media SET rights = 'restricted', _status = 'draft' WHERE id = $1",
      [mediaId],
    );
    assert.equal((await draft(preview)).status, 404);
    assert.equal((await draft(receipt)).status, 404);
    assert.deepEqual((await draft(provenance)).json, verified);
    assert.equal((await editorial(sessions.editor, stale)).status, 404);
    // A consulta do catálogo exige um rascunho válido sem referências revogadas.
    const clean = await draft({
      command: 'create',
      slug: 'managed-media-catalog-ci',
      kind: 'page',
      title: 'Catálogo sintético',
      summary: '',
    });
    assert.equal(clean.status, 201);
    try {
      const refreshed = await draft({
        ...library,
        id: clean.json.id,
        revision: clean.json.revision,
      });
      assert.equal(refreshed.status, 200);
      assert.deepEqual(refreshed.json.docs, []);
    } finally {
      await payload.delete({ collection: 'entries', id: clean.json.id, overrideAccess: true });
    }
    const deniedCreate = await draft({
      command: 'create',
      slug: 'managed-revoked-ci',
      kind: 'page',
      title: 'Referência revogada',
      summary: '',
      body: [{ blockType: 'image', media: mediaId, alt: 'Alternativa', caption: '' }],
      categories: [],
    });
    assert.equal(deniedCreate.status, 400);
    stage = 'recuperação explícita de rascunhos bloqueados';
    const plan = await draft(check);
    assert.equal(plan.status, 200);
    assert.deepEqual(plan.json, {
      id: draftId,
      revision: created.json.revision,
      round: 0,
      positions: [2],
      categoryPositions: [],
    });
    const repair = { command: 'repair', confirmed: true, ...plan.json };
    const invalid = { ...repair, positions: [1] };
    assert.equal((await draft(invalid)).status, 409);
    assert.equal((await draft({ ...repair, confirmed: false })).status, 400);
    const authorToken = sessions.author.slice(sessions.author.indexOf('=') + 1);
    const repairRollback = async (client, actor) => {
      await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
      return runDraftCommand(client, actor, repair);
    };
    await assert.rejects(mfa.authorize(authorToken, 'admin.access', undefined, repairRollback), {
      code: 'P0001',
    });
    assert.deepEqual((await draft(check)).json, plan.json);
    const repairs = await Promise.all([draft(repair), draft(repair)]);
    assert.deepEqual(repairs.map((item) => item.status).sort(), [200, 409]);
    const repaired = repairs.find((item) => item.status === 200).json;
    assert.ok(repaired.revision > created.json.revision);
    assert.equal(repaired.reviewState, 'editing');
    assert.equal(repaired.title, created.json.title);
    assert.equal(repaired.summary, created.json.summary);
    assert.deepEqual(repaired.body, [preserved]);
    assert.deepEqual(repaired.categories, created.json.categories);
    assert.equal((await draft(check)).status, 409);
    const oldPreview = await draft(preview);
    assert.equal(oldPreview.status, 409);
    const frozenCheck = { command: 'repair-check', slug: 'managed-frozen-rights-ci' };
    assert.equal((await draft(frozenCheck)).status, 404);
    const frozenPlan = await editorial(sessions.editor, frozenCheck);
    assert.equal(frozenPlan.status, 200);
    assert.equal(frozenPlan.json.round, 1);
    const frozenRepair = { command: 'repair', confirmed: true, ...frozenPlan.json };
    assert.equal((await draft(frozenRepair)).status, 404);
    const reopened = await editorial(sessions.editor, frozenRepair);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.json.reviewState, 'editing');
    assert.equal(reopened.json.reviewRound, 1);
    assert.ok(reopened.json.revision > frozen.json.revision);
    assert.equal(reopened.json.summary, frozen.json.summary);
    assert.deepEqual(reopened.json.body, []);
    assert.equal((await editorial(sessions.editor, approve)).status, 409);
    const heads = await pool.query(
      'SELECT review_revision, review_state FROM ntc_security.draft_heads WHERE entry_id = $1',
      [frozenId],
    );
    assert.deepEqual(heads.rows, [{ review_revision: null, review_state: 'editing' }]);
    const history = await pool.query(
      `SELECT round, owner_id, reviewer_id, decision, evidence, encode(digest, 'hex') AS sha256
      FROM ntc_security.media_rights_decisions WHERE media_id = $1 ORDER BY round`,
      [mediaId],
    );
    assert.equal(history.rowCount, 1);
    const decisions = history.rows.map((item) => item.decision);
    const rounds = history.rows.map((item) => item.round);
    const evidence = history.rows.map((item) => item.evidence);
    assert.deepEqual(decisions, ['revoke']);
    assert.deepEqual(rounds, [1]);
    assert.deepEqual(evidence, ['manual-availability']);
    const reviewers = [sessions.owners.editor, sessions.owners.administrator];
    for (const row of history.rows) {
      assert.equal(row.owner_id, sessions.owners.author);
      assert.ok(reviewers.includes(row.reviewer_id));
      assert.equal(row.sha256, own.json.sha256);
    }
    // Exercitar a restrição diretamente no PostgreSQL, sem depender da validação HTTP.
    const insertDecision = `INSERT INTO ntc_security.media_rights_decisions
      (media_id, round, owner_id, reviewer_id, digest, decision, evidence)
      VALUES ($1, 3, $2, $3, decode($4, 'hex'), 'authorize', $5)`;
    for (const invalid of ['AB', 'CI-DOC-003!', 'https://example.invalid', 'CI-DOC-003\n']) {
      const values = [mediaId, sessions.owners.author, reviewers[0], own.json.sha256, invalid];
      await assert.rejects(pool.query(insertDecision, values), { code: '23514' });
    }
    const persisted = await pool.query(
      'SELECT count(*)::int AS n FROM ntc_security.media_rights_decisions WHERE media_id = $1',
      [mediaId],
    );
    assert.equal(persisted.rows[0].n, 1);
    for (const sql of [
      'UPDATE ntc_security.media_rights_decisions SET evidence = evidence',
      'DELETE FROM ntc_security.media_rights_decisions',
      'TRUNCATE ntc_security.media_rights_decisions',
    ]) {
      await assert.rejects(pool.query(sql), { code: '42501' });
    }
    stage = 'restauração manual sem novo ciclo obrigatório de aprovação';
    const reauthorize = { ...decision, round: 1, decision: 'authorize' };
    assert.equal((await post(sessions.editor, reauthorize)).status, 200);
    assert.deepEqual((await draft(receipt)).json, published.json);
    const restoredPlan = await editorial(sessions.editor, {
      command: 'publish-check',
      slug: 'managed-stale-rights-ci',
    });
    assert.equal(restoredPlan.status, 200);
    const revokeAgain = { ...revoke, round: 2 };
    assert.equal((await post(sessions.editor, revokeAgain)).status, 200);
    assert.equal((await draft(receipt)).status, 404);
    stage = 'retirada de publicação com imagem indisponível';
    const blockedPlan = await editorial(sessions.editor, {
      command: 'unpublish-check',
      slug: receipt.slug,
    });
    assert.equal(blockedPlan.status, 200);
    const { slug: blockedSlug, ...blockedTarget } = blockedPlan.json;
    assert.equal(blockedSlug, receipt.slug);
    const blockedWithdrawal = await editorial(sessions.editor, {
      command: 'unpublish',
      confirmed: true,
      ...blockedTarget,
    });
    assert.equal(blockedWithdrawal.status, 200);
    assert.equal(blockedWithdrawal.json.status, 'draft');
    assert.deepEqual((await draft(provenance)).json, verified);
    assert.deepEqual((await draft(publicationHistory)).json, { id: publishedId, docs: [
      { publishedRevision: provenance.target, classification: 'verified', current: false },
    ], next: null });
    assert.equal((await draft(receipt)).status, 404);
    assert.equal((await draft({ command: 'get', slug: blockedSlug })).status, 404);
    const blockedRepairPlan = await draft({ command: 'repair-check', slug: blockedSlug });
    assert.equal(blockedRepairPlan.status, 200);
    const blockedRepair = await draft({
      command: 'repair',
      confirmed: true,
      ...blockedRepairPlan.json,
    });
    assert.equal(blockedRepair.status, 200);
    assert.deepEqual(blockedRepair.json.body, []);
    assert.equal(blockedRepair.json.reviewState, 'editing');
    console.log('OK: retirada de publicação indisponível e recuperação sem apagar histórico.');
    console.log('OK: restauração da mídia não exige nova aprovação do conteúdo inalterado.');
    console.log(
      'OK: direitos de mídia, concorrência, revogação, histórico e referência bloqueada.',
    );
  } catch (error) {
    console.error('Falha na prova de direitos: ' + stage);
    throw error;
  } finally {
    if (draftId) {
      await payload.delete({ collection: 'entries', id: draftId, overrideAccess: true });
    }
    if (frozenId) {
      await payload.delete({ collection: 'entries', id: frozenId, overrideAccess: true });
    }
    for (const id of [publishedId, staleId].filter(Boolean)) {
      await payload.delete({ collection: 'entries', id, overrideAccess: true });
    }
    if (mediaId) await pool.query('DELETE FROM public.media WHERE id = $1', [mediaId]);
  }
}
