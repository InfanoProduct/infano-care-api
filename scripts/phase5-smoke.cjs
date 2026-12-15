// Run from the API root with PGlite available. Uses a disposable database.
const {PGlite}=require("@electric-sql/pglite");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const ts=require("typescript");

async function main() {
  const db=new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "SupportTicket"(id text primary key,category text,source text,status text,
        "firstResponseAt" timestamp,"assignedToId" text,"resolvedAt" timestamp,"createdAt" timestamp default now());
      INSERT INTO "SupportTicket"(id,category,source,status,"createdAt")
      VALUES ('legacy','GRIEVANCE_ORDER','CONTACT_FORM','OPEN',now()-interval '49 hours'),
             ('legacy-safety','GRIEVANCE_SAFETY','LANDING_ENQUIRY','OPEN',now()-interval '1 day');`);
    await db.exec(readFileSync("prisma/migrations/20261215210000_support_operations/migration.sql","utf8"));
    await db.exec(`
      INSERT INTO "SupportTicket"(id,"requestType",status) VALUES ('privacy','PRIVACY','OPEN'),('safety','SAFETY','OPEN');
      BEGIN;
      SELECT set_config('infano.support_actor','staff-test',true);
      UPDATE "SupportTicket" SET "assignedToId"='staff-test',"acknowledgedAt"=now(),status='IN_PROGRESS' WHERE id='privacy';
      UPDATE "SupportTicket" SET "resolvedAt"=now(),status='RESOLVED' WHERE id='privacy';
      COMMIT;
      INSERT INTO "ChannelSuppression"(channel,"contactHash") VALUES ('WHATSAPP','opaque-hash') ON CONFLICT DO NOTHING;
      INSERT INTO "ChannelSuppression"(channel,"contactHash") VALUES ('WHATSAPP','opaque-hash') ON CONFLICT DO NOTHING;`);
    const rows=async sql=>(await db.query(sql)).rows;
    assert.equal((await rows(`SELECT "requestType" FROM "SupportTicket" WHERE id='legacy-safety'`))[0].requestType,"SAFETY");
    const history=await rows(`SELECT status,"actorId" FROM "SupportTicketEvent" WHERE "ticketId"='privacy'`);
    assert.deepEqual(history.map(row=>row.status).sort(),["IN_PROGRESS","OPEN","RESOLVED"]);
    assert.equal(history.find(row=>row.status==="RESOLVED").actorId,"staff-test");
    assert.equal((await rows('SELECT * FROM "ChannelSuppression"')).length,1);

    const moduleExports={};
    const js=ts.transpileModule(readFileSync("src/jobs/support-alerts.ts","utf8"),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
    }).outputText;
    new Function("require","exports",js)(()=>({prisma:{$executeRaw:sql=>db.exec(sql.join(""))}}),moduleExports);
    await moduleExports.queueSupportDeadlines();
    await moduleExports.queueSupportDeadlines();
    assert.deepEqual(await rows(`SELECT kind FROM "SupportDeadlineAlert" WHERE "ticketId"='legacy' ORDER BY kind`),[
      {kind:"ACK_OVERDUE"},{kind:"ACK_SOON"},
    ]);
    assert.deepEqual(await rows(`SELECT kind FROM "SupportDeadlineAlert" WHERE "ticketId"='safety'`),[{kind:"SAFETY_NEW"}]);
    assert.equal((await rows(`SELECT kind FROM "SupportDeadlineAlert" WHERE "ticketId"='privacy'`)).length,0);
    console.log("PASS migration, safety classification, acknowledgement, closure history, overdue alerts and suppression deduplication");
  } finally {await db.close();}
}

main().catch(err=>{console.error(err.message);process.exitCode=1;});
