import type { prisma } from "./client.js";

type SchemaReader = Pick<typeof prisma, "$queryRaw">;

const requiredColumns = {
  DeletionJob: ["id", "status", "attempts", "subjectId", "nextAttemptAt", "completedAt", "evidenceRef"],
  FamilyAuthority: ["learnerIds"],
  PaidOrderDispatch: ["orderId", "programEnrollmentIds", "attempts", "nextAttemptAt", "emailSentAt", "completedAt"],
  SupportDeadlineAlert: ["ticketId", "kind", "attempts", "nextAttemptAt", "deliveredAt"],
  SupportTicket: ["requestType", "acknowledgedAt", "acknowledgeDueAt", "resolutionDueAt", "outerDueAt"],
} as const;

export async function missingWorkerSchema(db: SchemaReader): Promise<string[]> {
  const columns = await db.$queryRaw<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name IN ('DeletionJob', 'FamilyAuthority', 'PaidOrderDispatch', 'SupportDeadlineAlert', 'SupportTicket')
  `;
  return Object.entries(requiredColumns).flatMap(([table, names]) => {
    const present = new Set(columns.filter(row => row.table_name === table).map(row => row.column_name));
    if (!present.size) return [table];
    return names.filter(name => !present.has(name)).map(name => table + "." + name);
  });
}

// Keep connection URLs, query parameters and database messages out of job logs.
export function workerErrorCode(error: unknown): string {
  const err = error as { code?: unknown; meta?: { code?: unknown } } | null;
  const sqlState = err?.meta?.code;
  if (typeof sqlState === "string" && /^[0-9A-Z]{5}$/.test(sqlState)) return sqlState;
  const code = err?.code;
  return typeof code === "string" && /^P\d{4}$/.test(code) ? code : "unknown";
}
