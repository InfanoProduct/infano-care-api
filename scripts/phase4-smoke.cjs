// Run from the API root with PGlite available. Uses a disposable in-memory database.
const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE "Order" (id text PRIMARY KEY, "paymentStatus" text);
      INSERT INTO "Order" VALUES ('fixture-order','PENDING');`);
    await db.exec(readFileSync("prisma/migrations/20261215190000_shop_payment_integrity/migration.sql","utf8"));
    await db.exec(`BEGIN;
      UPDATE "Order" SET "paymentStatus"='COMPLETED' WHERE id='fixture-order';
      INSERT INTO "PaidOrderDispatch" ("orderId") VALUES ('fixture-order');
      ROLLBACK;`);
    assert.equal((await db.query('SELECT * FROM "PaidOrderDispatch"')).rows.length,0);
    assert.equal((await db.query('SELECT "paymentStatus" FROM "Order"')).rows[0].paymentStatus,"PENDING");
    await db.exec(`BEGIN;
      UPDATE "Order" SET "paymentStatus"='COMPLETED' WHERE id='fixture-order';
      INSERT INTO "PaidOrderDispatch" ("orderId") VALUES ('fixture-order');
      COMMIT;
      INSERT INTO "PaidOrderDispatch" ("orderId") VALUES ('fixture-order') ON CONFLICT ("orderId") DO NOTHING;`);
    assert.equal((await db.query('SELECT * FROM "PaidOrderDispatch"')).rows.length,1);
    console.log("PASS migration, atomic rollback and duplicate dispatch");
  } finally { await db.close(); }
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
