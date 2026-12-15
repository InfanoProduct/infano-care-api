// Run from the API root with @electric-sql/pglite available. Never opens DATABASE_URL.
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'), assert=require('node:assert/strict'),ts=require('typescript');
const get=p=>fs.readFileSync(p,'utf8');
async function main(){
  const db=new PGlite();
  const schema=require('node:child_process').execFileSync(process.execPath,[
    'node_modules/prisma/build/index.js','migrate','diff','--from-empty',
    '--to-schema-datamodel','prisma/schema.prisma','--script'],{encoding:'utf8',windowsHide:true});
  const migration=get('prisma/migrations/20261214200000_private_deletion/migration.sql');
  const before=schema.split(';').filter(stmt=>!stmt.includes('"DeletionJob"') &&
    !(/ADD CONSTRAINT/.test(stmt) && /"(childId|learnerId)"/.test(stmt) &&
      migration.includes(stmt.match(/ADD CONSTRAINT "([^"]+)"/)?.[1] ?? '??'))).join(';');
  await db.exec(before);
  await db.exec(migration);
  await db.exec(`
    INSERT INTO "User"(id,"updatedAt") VALUES ('p',now());
    INSERT INTO "Order"(id,"invoiceId","userId",subtotal,"totalAmount","paymentMethod","updatedAt")
      VALUES ('order','receipt','p',100,100,'COD',now());
    INSERT INTO "LearnerProfile"(id,"parentId",name,age,"updatedAt") VALUES
      ('a','p','A','9-11',now()),('b','p','B','12-14',now());
    INSERT INTO "ParentConcern"(id,"userId","learnerId",message) VALUES ('safety','p','a','review');
    INSERT INTO "LearnerJournalEntry"(id,"learnerId",text,"updatedAt") VALUES
      ('ja','a','private-marker',now()),('jb','b','sibling',now());
    INSERT INTO "LearningEvent"(id,"childId",type,"occurredAt","localDate",payload)
      VALUES ('e','a','demo',now(),'test','{"text":"private-marker"}');
    INSERT INTO "ChildBadge"("childId","badgeId") VALUES ('a','badge'),('b','badge');
    INSERT INTO "ChildEntitlement"("childId","offeringKey","updatedAt") VALUES ('a','test',now());
    DELETE FROM "LearnerProfile" WHERE id='a';
  `);
  const rows=async sql=>(await db.query(sql)).rows;
  const check=async()=>{
    assert.deepEqual(await rows('SELECT "learnerId" FROM "LearnerJournalEntry"'),[{learnerId:'b'}]);
    assert.deepEqual(await rows('SELECT "childId" FROM "ChildBadge"'),[{childId:'b'}]);
    assert.deepEqual(await rows('SELECT "invoiceId" FROM "Order"'),[{invoiceId:'receipt'}]);
    assert.deepEqual(await rows('SELECT id FROM "LearningEvent"'),[]);
    assert.deepEqual(await rows('SELECT "childId" FROM "ChildEntitlement"'),[]);
    assert.deepEqual(await rows('SELECT "learnerId" FROM "ParentConcern"'),[{learnerId:null}]);
  };
  await check();
  await assert.rejects(db.exec(`INSERT INTO "ChildBadge"("childId","badgeId") VALUES ('a','late')`));
  await assert.rejects(db.exec(`INSERT INTO "LearnerProfile"(id,"parentId",name,age,"updatedAt") VALUES ('a','p','A','9-11',now())`));
  const logs=[];
  const mod={};
  const js=ts.transpileModule(get('src/jobs/deletion.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','exports',js)(()=>({logger:{warn:m=>logs.push(m)}}),mod);
  const run=async(strings,...args)=>(await db.query(strings.reduce((s,x,i)=>s+(i?'$'+i:'')+x,''),args)).rows;
  const store={$queryRaw:run,$executeRaw:run};
  await mod.processDeletion(store,async()=>{throw new Error('private-marker');});
  assert.doesNotMatch(JSON.stringify(logs),/private-marker/);
  const status=async()=> (await rows('SELECT status FROM "DeletionJob"'))[0].status;
  assert.equal(await status(),'RETRY');
  await db.exec('UPDATE "DeletionJob" SET "nextAttemptAt"=now()');
  await mod.processDeletion(store,async()=>null);
  assert.equal(await status(),'REVIEW');
  await assert.rejects(db.exec(`UPDATE "DeletionJob" SET status='COMPLETE'`));
  await db.exec(`UPDATE "DeletionJob" SET status='RETRY',"nextAttemptAt"=now()`);
  await mod.processDeletion(store,async()=>'receipt_123');
  assert.equal(await status(),'COMPLETE');
  // Simulate a snapshot predating deletion and replay an independent tombstone.
  await db.exec(`DELETE FROM "DeletionJob";
    INSERT INTO "LearnerProfile"(id,"parentId",name,age,"updatedAt") VALUES ('a','p','A','9-11',now());
    INSERT INTO "ChildBadge"("childId","badgeId") VALUES ('a','old');
    CREATE TEMP TABLE restore_deletions("subjectId" text PRIMARY KEY,"ownerId" text NOT NULL);
    INSERT INTO restore_deletions VALUES ('a','p');`);
  await db.exec(get('scripts/phase3-restore.sql'));
  await check();
  assert.equal(await status(),'PENDING');
  await db.close();
  console.log('PASS migration, deletion, late writes, sibling, invoice, retry, review, receipt and restore');
}
main().catch(e=>{console.error(e.message,e.stack?.split('\n').filter(l=>l.includes('phase3-smoke')).join('\n'));process.exitCode=1;});
