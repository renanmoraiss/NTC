import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeNextMfaContext } from './native-next-environment.mjs';
import { runDraftCommand } from './native-drafts.mjs';
import {
  DRAFT_STRUCTURE_MAX_BYTES,
  DRAFT_REQUEST_MAX_BYTES,
  DRAFT_MAX_BLOCKS,
  draftJsonBytes,
  validDraftStructure,
} from './native-draft-structure-contract.mjs';

const path = '/api/ntc/admin/drafts';

function withoutNativeIds(value) {
  if (Array.isArray(value)) return value.map(withoutNativeIds);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !['id', 'blockName'].includes(key))
      .map(([key, item]) => [key, withoutNativeIds(item)]),
  );
}

function structureOf(document) {
  return {
    body: withoutNativeIds(document.body ?? []),
    categories: document.categories ?? [],
  };
}

export async function proveStructuredDrafts({
  payload,
  authority,
  request,
  sessions,
  category,
  foreignCategory,
}) {
  const post = (cookie, data) => request(path, { headers: { Cookie: cookie }, data });
  const pool = payload.db.pool;
  let id;
  let media;
  let replacementMedia;
  const catalogIds = [];
  let stage = 'preparação de referências sintéticas';
  const run = { text: 'Texto sintético', format: 'strong', href: '/sobre/' };
  try {
    // Referência sintética de catálogo; nenhum upload ou arquivo real.
    const result = await pool.query(
      `INSERT INTO public.media
        (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
      VALUES ($1, 'Mídia sintética', 'Alternativa', 'authorized', 'published',
        'structured-ci.png', 'image/png', 128, 1, 1) RETURNING id`,
      [sessions.owners.author],
    );
    media = result.rows[0].id;
    const structure = {
      body: [
        { blockType: 'heading', text: 'Seção', level: 'h2' },
        { blockType: 'paragraph', runs: [run] },
        { blockType: 'list', style: 'ordered', items: [{ runs: [run] }] },
        { blockType: 'image', media, alt: 'Alternativa', caption: 'Legenda' },
      ],
      categories: [category],
    };
    assert.equal(validDraftStructure(structure), true);
    const input = {
      command: 'create',
      slug: 'managed-structured-ci',
      kind: 'page',
      title: 'Rascunho estruturado',
      summary: 'Prova sintética',
      ...structure,
    };
    stage = 'recusa de tipos, links e referências inválidos';
    const paragraph = (text) => ({
      blockType: 'paragraph',
      runs: [{ text, format: 'plain', href: '' }],
    });
    const oversized = {
      body: Array.from({ length: 15 }, () => paragraph('a'.repeat(540))),
      categories: [],
    };
    assert.ok(draftJsonBytes(oversized) > DRAFT_STRUCTURE_MAX_BYTES);
    assert.ok(draftJsonBytes({ ...input, ...oversized }) < DRAFT_REQUEST_MAX_BYTES);
    assert.equal(validDraftStructure(oversized), false);
    assert.equal((await post(sessions.author, { ...input, ...oversized })).status, 400);
    assert.equal((await post(sessions.author, { ...input, body: Array.from({ length: DRAFT_MAX_BLOCKS + 1 }, () => paragraph('a')) })).status, 400);
    assert.equal((await post(sessions.author, { ...input, summary: 'a'.repeat(DRAFT_REQUEST_MAX_BYTES) })).status, 413);
    assert.equal((await post(sessions.author, { command: 'get', slug: 'a'.repeat(4097) })).status, 413);
    const multibyte = { body: [paragraph('é'.repeat(540))], categories: [] };
    assert.equal(draftJsonBytes(multibyte), Buffer.byteLength(JSON.stringify(multibyte), 'utf8'));
    assert.equal(validDraftStructure(multibyte), true);
    for (const invalid of [
      { ...input, categories: [foreignCategory] },
      { ...input, categories: [category, category] },
      { ...input, body: [{ blockType: 'html', text: 'não permitido' }] },
      { ...input, body: [{ blockType: 'paragraph', runs: [{ ...run, href: 'javascript:x' }] }] },
    ]) {
      assert.equal((await post(sessions.author, invalid)).status, 400);
    }
    // A referência existe, mas não pertence ao responsável de outro rascunho.
    assert.equal((await post(sessions.editor, input)).status, 400);
    assert.equal((await post(sessions.editor, { ...input, categories: [] })).status, 400);
    await pool.query("UPDATE public.media SET rights = 'restricted' WHERE id = $1", [media]);
    assert.equal((await post(sessions.author, input)).status, 400);
    await pool.query("UPDATE public.media SET rights = 'authorized' WHERE id = $1", [media]);
    stage = 'criação e releitura HTTP';
    const created = await post(sessions.author, input);
    assert.equal(created.status, 201);
    const original = created.json;
    id = original.id;
    assert.deepEqual(structureOf(original), structure);
    const get = { command: 'get', slug: input.slug };
    assert.deepEqual((await post(sessions.author, get)).json, original);
    stage = 'biblioteca de mídia autorizada e paginação';
    const catalog = await pool.query(
      `INSERT INTO public.media
        (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
      SELECT $1, 'Imagem de catálogo ' || n, 'Alternativa ' || n, 'authorized', 'published',
        'catalog-ci-' || n || '.png', 'image/png', 128, 1, 1
      FROM generate_series(1, 20) AS n RETURNING id, title, alt`,
      [sessions.owners.author],
    );
    catalogIds.push(...catalog.rows.map((item) => item.id));
    const excluded = await pool.query(
      `INSERT INTO public.media
        (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
      VALUES
        ($1, 'Restrita', 'Alternativa', 'restricted', 'published',
          'catalog-restricted.png', 'image/png', 128, 1, 1),
        ($2, 'Alheia', 'Alternativa', 'authorized', 'published',
          'catalog-foreign.png', 'image/png', 128, 1, 1),
        ($1, 'Não publicada', 'Alternativa', 'authorized', 'draft',
          'catalog-draft.png', 'image/png', 128, 1, 1)
      RETURNING id`,
      [sessions.owners.author, sessions.owners.editor],
    );
    catalogIds.push(...excluded.rows.map((item) => item.id));
    const library = { command: 'media', id, revision: original.revision, round: 0, after: 0 };
    assert.equal((await post(sessions.password, library)).status, 403);
    assert.equal((await post(sessions.author, { ...library, after: -1 })).status, 400);
    assert.equal((await post(sessions.author, { ...library, owner: 1 })).status, 400);
    assert.equal((await post(sessions.author, { ...library, round: 1 })).status, 409);
    const expected = [{ id: media, title: 'Mídia sintética', alt: 'Alternativa' }, ...catalog.rows];
    expected.sort((a, b) => a.id - b.id);
    for (const cookie of [sessions.author, sessions.editor, sessions.administrator]) {
      const first = await post(cookie, library);
      assert.equal(first.status, 200);
      assert.match(first.headers['cache-control'] ?? '', /private, no-store/i);
      assert.deepEqual(first.json, {
        id,
        revision: original.revision,
        round: 0,
        docs: expected.slice(0, 20),
        next: expected[19].id,
      });
      const last = await post(cookie, { ...library, after: first.json.next });
      assert.equal(last.status, 200);
      assert.deepEqual(last.json, { ...first.json, docs: expected.slice(20), next: null });
    }
    const revoked = catalogIds[0];
    await pool.query("UPDATE public.media SET rights = 'restricted' WHERE id = $1", [revoked]);
    const refreshed = await post(sessions.author, library);
    assert.equal(refreshed.status, 200);
    const remaining = expected.filter((item) => item.id !== revoked);
    assert.deepEqual(refreshed.json.docs, remaining);
    assert.equal(refreshed.json.next, null);
    for (const rejectedMedia of [catalogIds[0], ...excluded.rows.map((item) => item.id)]) {
      const attempted = await post(sessions.editor, {
        command: 'update',
        id,
        revision: original.revision,
        title: original.title,
        summary: original.summary,
        categories: original.categories,
        body: [
          ...original.body,
          { blockType: 'image', media: rejectedMedia, alt: 'Alternativa', caption: '' },
        ],
      });
      assert.equal(attempted.status, 400);
      assert.deepEqual(attempted.json, { error: 'invalid_reference' });
    }
    assert.deepEqual((await post(sessions.author, get)).json, original);
    console.log('OK: biblioteca paginada por proprietário, direitos e estado editorial.');

    stage = 'caminhos físicos dos blocos e relações';
    const paths = await pool.query(
      `SELECT
        (SELECT _path FROM public.entries_blocks_heading WHERE _parent_id = $1) AS base_block,
        (SELECT _path FROM public._entries_v_blocks_heading WHERE _parent_id = $2) AS version_block,
        (SELECT path FROM public.entries_rels WHERE parent_id = $1) AS base_relation,
        (SELECT path FROM public._entries_v_rels WHERE parent_id = $2) AS version_relation`,
      [id, original.revision],
    );
    assert.deepEqual(paths.rows[0], {
      base_block: 'body',
      version_block: 'version.body',
      base_relation: 'categories',
      version_relation: 'version.categories',
    });
    stage = 'releitura nativa do rascunho pelo Payload';
    const persisted = await payload.findByID({
      collection: 'entries',
      id,
      draft: true,
      overrideAccess: true,
      depth: 0,
    });
    assert.deepEqual(structureOf(persisted), structure);

    const update = {
      command: 'update',
      id,
      revision: original.revision,
      title: original.title,
      summary: original.summary,
      body: [structure.body[1], structure.body[0],
        ...Array.from({ length: 37 }, (_, index) => paragraph('é'.repeat(65) + String(index)))],
      categories: [],
    };
    assert.equal(update.body.length, 39);
    assert.ok(draftJsonBytes(structureOf(update)) > 6230);
    assert.ok(draftJsonBytes(update) > 4096 && draftJsonBytes(update) < DRAFT_REQUEST_MAX_BYTES);
    assert.equal(validDraftStructure(structureOf(update)), true);
    stage = 'rollback da alteração estruturada';
    const service = createNativeMfaService(authority, readNativeNextMfaContext());
    const token = sessions.author.slice(sessions.author.indexOf('=') + 1);
    await assert.rejects(
      service.authorize(token, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, update);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.author, get)).json, original);
    stage = 'revisão concorrente e atualização escalar';
    const concurrent = await Promise.all([
      post(sessions.author, update),
      post(sessions.editor, update),
    ]);
    assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 409]);
    const revised = concurrent.find(({ status }) => status === 200).json;
    assert.deepEqual(structureOf(revised), structureOf(update));
    assert.deepEqual((await post(sessions.author, get)).json, revised);
    console.log('OK: atualização HTTP de 39 blocos multibyte, releitura integral e concorrência.');
    const legacy = {
      command: 'update',
      id,
      revision: revised.revision,
      title: revised.title,
      summary: revised.summary,
    };
    const preserved = await post(sessions.author, legacy);
    assert.equal(preserved.status, 200);
    assert.deepEqual(structureOf(preserved.json), structureOf(update));
    stage = 'comparação de versões estruturadas e direitos atuais';
    const compare = {
      command: 'compare',
      id,
      revision: preserved.json.revision,
      target: original.revision,
    };
    const comparison = await post(sessions.author, compare);
    assert.equal(comparison.status, 200);
    assert.deepEqual(comparison.json, { current: preserved.json, previous: original });
    await pool.query("UPDATE public.media SET rights = 'restricted' WHERE id = $1", [media]);
    assert.equal((await post(sessions.author, compare)).status, 404);
    assert.equal((await post(sessions.editor, compare)).status, 404);
    const restore = { ...compare, command: 'restore' };
    assert.equal((await post(sessions.author, restore)).status, 404);
    assert.equal((await post(sessions.editor, restore)).status, 404);
    await pool.query("UPDATE public.media SET rights = 'authorized' WHERE id = $1", [media]);
    assert.deepEqual((await post(sessions.author, get)).json, preserved.json);
    stage = 'releitura nativa das versões preservadas';
    const versions = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(versions.totalDocs, 3);
    const firstVersion = versions.docs.find((doc) => doc.id === original.revision);
    const lastVersion = versions.docs.find((doc) => doc.id === revised.revision);
    assert.ok(firstVersion && lastVersion);
    assert.deepEqual(structureOf(firstVersion.version), structure);
    assert.deepEqual(structureOf(lastVersion.version), structureOf(update));
    stage = 'restauração transacional de versão histórica';
    await assert.rejects(
      service.authorize(token, 'admin.access', undefined, async (client, actor) => {
        await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
        return runDraftCommand(client, actor, restore);
      }),
      { code: 'P0001' },
    );
    assert.deepEqual((await post(sessions.author, get)).json, preserved.json);
    const attempts = await Promise.all([
      post(sessions.author, restore),
      post(sessions.editor, restore),
    ]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
    const restored = attempts.find(({ status }) => status === 200).json;
    assert.ok(restored.revision > preserved.json.revision);
    assert.deepEqual(restored, { ...original, revision: restored.revision });
    assert.deepEqual((await post(sessions.author, get)).json, restored);
    const retained = await payload.findVersions({
      collection: 'entries',
      where: { parent: { equals: id } },
      overrideAccess: true,
      depth: 0,
    });
    assert.equal(retained.totalDocs, 4);
    assert.ok(retained.docs.every((item) => item.version._status === 'draft'));
    const oldCurrent = retained.docs.find((item) => item.id === preserved.json.revision);
    assert.ok(oldCurrent);
    assert.deepEqual(structureOf(oldCurrent.version), structureOf(update));
    const submit = { command: 'submit', id, revision: restored.revision, round: 0 };
    await pool.query("UPDATE public.media SET rights = 'restricted' WHERE id = $1", [media]);
    assert.equal((await post(sessions.author, submit)).status, 404);
    await pool.query("UPDATE public.media SET rights = 'authorized' WHERE id = $1", [media]);
    assert.deepEqual((await post(sessions.author, get)).json, restored);
    assert.equal((await post(sessions.author, submit)).status, 200);
    const frozenLibrary = { ...library, revision: restored.revision, round: 1 };
    assert.equal((await post(sessions.editor, frozenLibrary)).status, 409);
    const approve = { ...submit, command: 'decide', decision: 'approve', round: 1 };
    await pool.query("UPDATE public.media SET rights = 'restricted' WHERE id = $1", [media]);
    assert.equal((await post(sessions.editor, approve)).status, 404);
    const preview = { command: 'preview', id, revision: restored.revision, round: 1 };
    assert.equal((await post(sessions.author, preview)).status, 404);
    assert.equal((await post(sessions.editor, preview)).status, 404);
    const reject = { ...approve, decision: 'reject' };
    assert.equal((await post(sessions.editor, reject)).status, 200);
    await pool.query("UPDATE public.media SET rights = 'authorized' WHERE id = $1", [media]);
    const rejected = { ...restored, reviewState: 'rejected', reviewRound: 1 };
    assert.deepEqual((await post(sessions.author, get)).json, rejected);
    const visible = await post(sessions.author, preview);
    assert.equal(visible.status, 200);
    assert.deepEqual(visible.json, rejected);
    const edited = await post(sessions.author, {
      command: 'update',
      id,
      revision: restored.revision,
      title: restored.title,
      summary: restored.summary,
    });
    assert.equal(edited.status, 200);
    assert.ok(edited.json.revision > restored.revision);
    assert.deepEqual(edited.json, {
      ...restored,
      revision: edited.json.revision,
      reviewRound: 1,
    });
    const nextSubmit = { ...submit, revision: edited.json.revision, round: 1 };
    assert.equal((await post(sessions.author, nextSubmit)).status, 200);
    const nextApprove = { ...approve, revision: edited.json.revision, round: 2 };
    assert.equal((await post(sessions.editor, nextApprove)).status, 409);
    const legacyCheck = { command: 'publish-check', slug: get.slug };
    assert.equal((await post(sessions.editor, legacyCheck)).status, 409);
    assert.equal((await post(sessions.author, get)).json.reviewState, 'submitted');
    // Fixture de compatibilidade: o código anterior aceitava aprovação sem digest.
    // Não contar esta preparação direta como nova decisão do serviço.
    const legacyApproval = await pool.query(
      `UPDATE ntc_security.draft_heads SET review_state = 'approved'
      WHERE entry_id = $1 AND review_state = 'submitted' AND approval_media IS NULL`,
      [id],
    );
    assert.equal(legacyApproval.rowCount, 1);
    const returnCheck = { command: 'return-check', slug: get.slug };
    const returnPlan = await post(sessions.editor, returnCheck);
    assert.equal(returnPlan.status, 200);
    const { slug: returnSlug, ...returnTarget } = returnPlan.json;
    assert.equal(returnSlug, get.slug);
    const returned = await post(sessions.editor, {
      command: 'return',
      confirmed: true,
      ...returnTarget,
    });
    assert.equal(returned.status, 200);
    const editable = await post(sessions.author, get);
    assert.equal(editable.status, 200);
    assert.equal(editable.json.reviewState, 'editing');
    assert.deepEqual(editable.json.body, structure.body);
    const submitAfterReturn = { ...nextSubmit, round: 2 };
    assert.equal((await post(sessions.author, submitAfterReturn)).status, 200);
    const repairCheck = { command: 'repair-check', slug: get.slug };
    assert.equal((await post(sessions.author, repairCheck)).status, 404);
    const plan = await post(sessions.editor, repairCheck);
    assert.equal(plan.status, 200);
    assert.deepEqual(plan.json, {
      id,
      revision: edited.json.revision,
      round: 3,
      positions: [4],
      categoryPositions: [],
    });
    // Simular a mudança de elegibilidade entre plano e confirmação.
    await pool.query("UPDATE public.categories SET _status = 'draft' WHERE id = $1", [category]);
    try {
      const repair = { command: 'repair', confirmed: true, ...plan.json };
      assert.equal((await post(sessions.editor, repair)).status, 409);
      const combined = await post(sessions.editor, repairCheck);
      assert.equal(combined.status, 200);
      assert.deepEqual(combined.json, { ...plan.json, categoryPositions: [1] });
      const corrected = { ...repair, categoryPositions: [1] };
      assert.equal((await post(sessions.author, corrected)).status, 404);
      const reviewer = sessions.editor.slice(sessions.editor.indexOf('=') + 1);
      await assert.rejects(
        service.authorize(reviewer, 'admin.access', undefined, async (client, actor) => {
          await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
          return runDraftCommand(client, actor, corrected);
        }),
        { code: 'P0001' },
      );
      assert.deepEqual((await post(sessions.editor, repairCheck)).json, combined.json);
      const fixed = await post(sessions.editor, corrected);
      assert.equal(fixed.status, 200);
      assert.deepEqual(fixed.json.body, structure.body.slice(0, 3));
      assert.deepEqual(fixed.json.categories, []);
      assert.equal(fixed.json.reviewState, 'editing');
      assert.equal(fixed.json.title, restored.title);
      assert.equal((await post(sessions.editor, nextApprove)).status, 409);
      assert.equal((await post(sessions.editor, legacyCheck)).status, 409);
      // Nova revisão com apenas categoria indisponível, preservando os blocos.
      await pool.query("UPDATE public.categories SET _status = 'published' WHERE id = $1", [
        category,
      ]);
      const categoryEdit = await post(sessions.author, {
        command: 'update',
        id,
        revision: fixed.json.revision,
        title: fixed.json.title,
        summary: fixed.json.summary,
        body: fixed.json.body,
        categories: [category],
      });
      assert.equal(categoryEdit.status, 200);
      await pool.query("UPDATE public.categories SET _status = 'draft' WHERE id = $1", [category]);
      const categoryPlan = await post(sessions.author, repairCheck);
      assert.equal(categoryPlan.status, 200);
      assert.deepEqual(categoryPlan.json.positions, []);
      assert.deepEqual(categoryPlan.json.categoryPositions, [1]);
      const categoryRepair = await post(sessions.author, {
        command: 'repair',
        confirmed: true,
        ...categoryPlan.json,
      });
      assert.equal(categoryRepair.status, 200);
      assert.deepEqual(categoryRepair.json.body, fixed.json.body);
      assert.deepEqual(categoryRepair.json.categories, []);
      const replacement = await sharp({
        create: { width: 4, height: 3, channels: 3, background: '#526783' },
      })
        .png()
        .toBuffer();
      const uploaded = await request('/api/ntc/admin/media/upload', {
        raw: replacement,
        headers: {
          Cookie: sessions.author,
          'Content-Type': 'application/octet-stream',
          'X-NTC-Media-Title': 'Imagem%20substituta',
          'X-NTC-Media-Alt': 'Alternativa',
        },
      });
      assert.equal(uploaded.status, 201);
      replacementMedia = uploaded.json.id;
      const replaced = await post(sessions.author, {
        command: 'update',
        id,
        revision: categoryRepair.json.revision,
        title: categoryRepair.json.title,
        summary: categoryRepair.json.summary,
        categories: [],
        body: [...categoryRepair.json.body, { ...structure.body[3], media: replacementMedia }],
      });
      assert.equal(replaced.status, 200);
      assert.deepEqual(replaced.json.body.slice(0, 3), structure.body.slice(0, 3));
      const replacementSubmit = {
        command: 'submit',
        id,
        revision: replaced.json.revision,
        round: 3,
      };
      assert.equal((await post(sessions.author, replacementSubmit)).status, 200);
      const replacementApprove = {
        ...replacementSubmit,
        command: 'decide',
        round: 4,
        decision: 'approve',
      };
      assert.equal((await post(sessions.editor, replacementApprove)).status, 200);
      const ready = await post(sessions.editor, legacyCheck);
      assert.equal(ready.status, 200);
      assert.equal(ready.json.revision, replaced.json.revision);
      assert.equal(ready.json.round, 4);
    } finally {
      await pool.query("UPDATE public.categories SET _status = 'published' WHERE id = $1", [
        category,
      ]);
    }
    console.log('OK: metadados sem binário não podem ser aprovados nem publicados.');
    console.log(
      'OK: reparo de categoria isolada e de referências combinadas, rollback e conflito.',
    );
    console.log('OK: mídia indisponível impede aprovação, mas não rejeição.');
    console.log('OK: restauração em nova revisão, concorrência, direitos e rollback.');
    console.log('OK: blocos e relações nativos, versões, revisão concorrente e rollback.');
  } catch (error) {
    // Apenas rótulo fixo de etapa; não divulgar dados, IDs ou credenciais.
    console.error('Falha na prova estruturada: ' + stage);
    throw error;
  } finally {
    if (id) await payload.delete({ collection: 'entries', id, overrideAccess: true });
    if (media) await pool.query('DELETE FROM public.media WHERE id = $1', [media]);
    if (replacementMedia) {
      await pool.query('DELETE FROM public.media WHERE id = $1', [replacementMedia]);
    }
    if (catalogIds.length) {
      await pool.query('DELETE FROM public.media WHERE id = ANY($1::integer[])', [catalogIds]);
    }
  }
}
