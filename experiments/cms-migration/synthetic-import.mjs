// Prova sintética; não é importador de dados institucionais.
function fixtureRecords() {
  return [
    { collection: 'categories', slug: 'import-proof-category', title: 'Synthetic category' },
    {
      collection: 'entries',
      slug: 'import-proof-entry',
      title: 'Synthetic entry',
      kind: 'post',
      body: [{ blockType: 'paragraph', runs: [{ text: 'Synthetic content', format: 'plain' }] }],
    },
  ];
}

export async function runSyntheticImport(payload, owner, { failAfterFirst = false } = {}) {
  const validId = (id) =>
    (Number.isSafeInteger(id) && id > 0) ||
    (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id));
  if (!validId(owner)) throw new Error('Invalid synthetic owner');
  const transactionID = await payload.db.beginTransaction();
  if (transactionID == null) throw new Error('Transactions required');
  const req = { transactionID };
  const readOptions = { depth: 0, overrideAccess: true, draft: true };
  const options = { ...readOptions, req };
  const records = fixtureRecords();
  const result = { created: 0, unchanged: 0 };
  const expectedIds = [];
  let categoryId;
  const relationId = (value) => (value && typeof value === 'object' ? value.id : value);
  const sameBody = (body) =>
    Array.isArray(body) &&
    body.length === 1 &&
    body[0].blockType === 'paragraph' &&
    Array.isArray(body[0].runs) &&
    body[0].runs.length === 1 &&
    body[0].runs[0].text === 'Synthetic content' &&
    body[0].runs[0].format === 'plain' &&
    !body[0].runs[0].href;
  const matches = (doc, record) =>
    doc &&
    validId(doc.id) &&
    doc.slug === record.slug &&
    doc.title === record.title &&
    relationId(doc.owner) === owner &&
    doc._status === 'draft' &&
    (record.collection !== 'entries' ||
      (doc.kind === 'post' &&
        Array.isArray(doc.categories) &&
        doc.categories.length === 1 &&
        relationId(doc.categories[0]) === categoryId &&
        sameBody(doc.body)));
  const lookup = async (record, opts) => {
    const found = await payload.find({
      ...opts,
      collection: record.collection,
      where: { slug: { equals: record.slug } },
      limit: 2,
    });
    if (
      !Array.isArray(found.docs) ||
      found.totalDocs > 1 ||
      found.docs.length > 1 ||
      found.totalDocs !== found.docs.length
    )
      throw new Error('Ambiguous synthetic identity');
    return found.docs[0];
  };
  // Only fixed fixtures are accepted. No updates, deletes or automatic retry.
  try {
    const actor = await payload.findByID({
      collection: 'users',
      id: owner,
      req,
      depth: 0,
      overrideAccess: true,
    });
    if (
      actor.id !== owner ||
      actor.email !== 'import-proof@example.invalid' ||
      actor.role !== 'author' ||
      actor.status !== 'active'
    ) {
      throw new Error('Synthetic owner mismatch');
    }
    for (const [index, record] of records.entries()) {
      const { collection, ...data } = record;
      if (collection === 'entries') data.categories = [categoryId];
      let doc = await lookup(record, options);
      if (doc) {
        if (!matches(doc, record)) throw new Error('Synthetic record conflict');
        result.unchanged++;
      } else {
        doc = await payload.create({
          ...options,
          collection,
          data: { ...data, owner, _status: 'draft' },
        });
        if (!matches(doc, record)) throw new Error('Synthetic creation mismatch');
        result.created++;
      }
      expectedIds.push(doc.id);
      if (collection === 'categories') categoryId = doc.id;
      if (index === 0 && failAfterFirst) throw new Error('Injected synthetic failure');
    }
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(transactionID);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Transaction or rollback failed');
    }
    throw error;
  }
  try {
    await payload.db.commitTransaction(transactionID);
  } catch (error) {
    // A failed acknowledgement cannot establish whether the server committed.
    // Best effort cleanup, never claim rollback or retry on this path.
    try {
      await payload.db.rollbackTransaction(transactionID);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Commit outcome unknown; cleanup failed');
    }
    throw new Error('Commit outcome unknown; reconcile before retry', { cause: error });
  }
  // A resolved commit call is not sufficient evidence of persistence.
  try {
    for (const [index, record] of records.entries()) {
      const doc = await lookup(record, readOptions);
      if (!matches(doc, record) || doc.id !== expectedIds[index]) {
        throw new Error('Persisted synthetic identity or content mismatch');
      }
    }
  } catch (error) {
    throw new Error('Commit not independently confirmed; reconcile before retry', { cause: error });
  }
  return result;
}
