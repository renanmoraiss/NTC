// Prova sintética; não é importador de dados institucionais.
function fixtureRecords() {
  return [
    { collection: 'categories', slug: 'import-proof-category', title: 'Synthetic category' },
    { collection: 'entries', slug: 'import-proof-entry', title: 'Synthetic entry', kind: 'post',
      body: [{ blockType: 'paragraph', runs: [{ text: 'Synthetic content', format: 'plain' }] }] },
  ];
}

export async function runSyntheticImport(payload, owner, { failAfterFirst = false } = {}) {
  // Fixed synthetic records only. No input plan, external source or update/delete operation.
  const validId = (id) => (Number.isSafeInteger(id) && id > 0) ||
    (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id));
  if (!validId(owner)) throw new Error('Invalid synthetic owner');
  const transactionID = await payload.db.beginTransaction();
  if (transactionID == null) throw new Error('Transactions required');
  const req = { transactionID };
  const options = { req, depth: 0, overrideAccess: true, draft: true };
  const records = fixtureRecords();
  const result = { created: 0, unchanged: 0 };
  let categoryId;
  const relationId = (value) => value && typeof value === 'object' ? value.id : value;
  const sameBody = (body) => Array.isArray(body) && body.length === 1 &&
    body[0].blockType === 'paragraph' && Array.isArray(body[0].runs) &&
    body[0].runs.length === 1 && body[0].runs[0].text === 'Synthetic content' &&
    body[0].runs[0].format === 'plain' && !body[0].runs[0].href;
  try {
    const actor = await payload.findByID({ collection: 'users', id: owner,
      req, depth: 0, overrideAccess: true });
    if (actor.id !== owner || actor.email !== 'import-proof@example.invalid' ||
        actor.role !== 'author' || actor.status !== 'active') {
      throw new Error('Synthetic owner mismatch');
    }
    for (const [index, record] of records.entries()) {
      const { collection, ...data } = record;
      if (collection === 'entries') data.categories = [categoryId];
      const found = await payload.find({ ...options, collection,
        where: { slug: { equals: record.slug } }, limit: 2 });
      if (found.totalDocs > 1 || found.docs.length > 1 ||
          found.totalDocs !== found.docs.length) throw new Error('Ambiguous synthetic identity');
      let doc = found.docs[0];
      if (doc) {
        if (doc.slug !== record.slug || doc.title !== record.title ||
            relationId(doc.owner) !== owner || doc._status !== 'draft' ||
            (collection === 'entries' && (doc.kind !== 'post' ||
              !Array.isArray(doc.categories) || doc.categories.length !== 1 ||
              relationId(doc.categories[0]) !== categoryId || !sameBody(doc.body)))) {
          throw new Error('Synthetic record conflict');
        }
        result.unchanged++;
      } else {
        doc = await payload.create({ ...options, collection,
          data: { ...data, owner, _status: 'draft' } });
        if (doc._status !== 'draft') throw new Error('Synthetic record not a draft');
        result.created++;
      }
      if (!validId(doc.id)) throw new Error('Invalid persisted identifier');
      if (collection === 'categories') categoryId = doc.id;
      if (index === 0 && failAfterFirst) throw new Error('Injected synthetic failure');
    }
    await payload.db.commitTransaction(transactionID);
    return result;
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(transactionID);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Transaction or rollback failed');
    }
    throw error;
  }
}
