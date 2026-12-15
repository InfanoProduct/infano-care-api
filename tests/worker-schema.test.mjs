import { strict as assert } from "node:assert";
import { test } from "node:test";
import { missingWorkerSchema, workerErrorCode } from "../src/db/worker-schema.ts";

test("worker schema check reports missing tables and partial migrations", async () => {
  const missing = await missingWorkerSchema({
    $queryRaw: async () => [{ table_name: "DeletionJob", column_name: "id" }],
  });
  assert.ok(missing.includes("PaidOrderDispatch"));
  assert.ok(missing.includes("SupportDeadlineAlert"));
  assert.ok(missing.includes("DeletionJob.subjectId"));
  assert.ok(!missing.includes("DeletionJob.id"));
});

test("job diagnostics preserve a safe database code without leaking the message", () => {
  assert.equal(workerErrorCode({ code: "P2010", meta: { code: "42P01" } }), "42P01");
  assert.equal(workerErrorCode({ code: "P1001" }), "P1001");
  assert.equal(workerErrorCode({ code: "raw query", meta: { code: "private parameter" } }), "unknown");
});
