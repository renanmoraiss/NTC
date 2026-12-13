import assert from 'node:assert/strict';
import test from 'node:test';
import { runSyntheticImport } from './synthetic-import.mjs';

function fakePayload({ disabled = false, rollbackFails = false } = {}) {
  let committed = [];
  let working;
  let id = 0;
  const calls = [];
  const check = (options) => {
    if (!working || options.req?.transactionID !== 'tx' || options.overrideAccess !== true) {
      throw new Error('Operation outside transaction');
    }
  };
  return {
    calls,
    rows: () => committed,
    db: {
      async beginTransaction() {
        calls.push('begin');
        if (disabled) return null;
        working = JSON.parse(JSON.stringify(committed));
        return 'tx';
      },
      async commitTransaction(tx) {
        if (tx !== 'tx') throw new Error('Wrong transaction');
        calls.push('commit');
        committed = working;
        working = undefined;
      },
      async rollbackTransaction(tx) {
        if (tx !== 'tx') throw new Error('Wrong transaction');
        calls.push('rollback');
        working = undefined;
        if (rollbackFails) throw new Error('Rollback failed');
      },
    },
    async findByID(options) {
      check(options);
      return { id: 1, email: 'import-proof@example.invalid', role: 'author', status: 'active' };
    },
    async find(options) {
      check(options);
      if (options.draft !== true) throw new Error('Draft required');
      const docs = working.filter((row) => row.collection === options.collection &&
        row.slug === options.where.slug.equals);
      return { docs, totalDocs: docs.length };
    },
    async create(options) {
      check(options);
      if (options.draft !== true || options.data._status !== 'draft') throw new Error('Draft required');
      const row = { ...options.data, collection: options.collection, id: ++id };
      working.push(row);
      calls.push('create');
      return row;
    },
  };
}

test("cria dois rascunhos e resolve a relação dentro da transação", async () =>{
   const p=fakePayload();
   const r=await runSyntheticImport(p,1);
   assert.equal(r.created,2);
   assert.equal(p.rows()[1].categories[0],p.rows()[0].id);
   assert.equal(p.rows()[1]._status,'draft');
   assert.equal(p.calls.at(-1),'commit');
 });

test("repetição idêntica não cria documentos nem chama atualização", async () =>{
   const p=fakePayload();
   await runSyntheticImport(p,1);
   const before=JSON.stringify(p.rows());
   const result=await runSyntheticImport(p,1);
   assert.equal(result.created,0);
   assert.equal(result.unchanged,2);
   assert.equal(JSON.stringify(p.rows()),before);
   assert.equal(p.calls.filter(x=>x==='create').length,2);
 });

test("falha após primeira escrita reverte todo o lote simulado", async () =>{
   const p=fakePayload();
   await assert.rejects(()=>runSyntheticImport(p,1,{failAfterFirst:true}),/Injected/);
   assert.equal(p.rows().length,0);
   assert.equal(p.calls.at(-1),'rollback');
   assert.equal((await runSyntheticImport(p,1)).created,2);
 });

test("divergência existente não é sobrescrita", async () =>{
   const p=fakePayload();
   await runSyntheticImport(p,1);
   p.rows()[1].title='Edited';
   await assert.rejects(()=>runSyntheticImport(p,1),/conflict/);
   assert.equal(p.rows()[1].title,'Edited');
   assert.equal(p.calls.at(-1),'rollback');
 });

test("transação desabilitada impede qualquer escrita", async () =>{
   const p=fakePayload({disabled:true});
   await assert.rejects(()=>runSyntheticImport(p,1),/Transactions required/);
   assert.equal(p.rows().length,0);
 });

test("identidade incorreta e falha no rollback não são ocultadas", async () =>{
   const p=fakePayload();
   await assert.rejects(()=>runSyntheticImport(p,2),/owner mismatch/);
   assert.equal(p.rows().length,0);
   const q=fakePayload({rollbackFails:true});
   await assert.rejects(()=>runSyntheticImport(q,1,{failAfterFirst:true}),/rollback failed/);
 });
