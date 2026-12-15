import { workerErrorCode } from "../db/worker-schema.js";
import { prisma } from "../db/client.js";
import { logger } from "../config/logger.js";

type Job = {id:string; subjectId:string; attempts:number};
type Store = Pick<typeof prisma,"$queryRaw" | "$executeRaw">;
type Review = (job:Job)=>Promise<string | null>;

// External processors must deduplicate requests by job.id. Return a receipt only
// after all processors, safety holds and restore controls have been checked.
export async function processDeletion(db:Store, review:Review) {
  const [job] = await db.$queryRaw<Job[]>`
    UPDATE "DeletionJob" SET attempts=attempts+1, "nextAttemptAt"=now()+interval '10 minutes'
    WHERE id=(SELECT id FROM "DeletionJob"
      WHERE status IN ('PENDING','RETRY') AND "nextAttemptAt"<=now()
      ORDER BY "nextAttemptAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id,"subjectId",attempts`;
  if (!job) return false;
  try {
    const [result] = await db.$queryRaw<{removed:boolean}[]>`
      SELECT NOT EXISTS (SELECT FROM "LearnerProfile" WHERE id=${job.subjectId})
        AND NOT EXISTS (SELECT FROM "FamilyAuthority" WHERE ${job.subjectId}=ANY("learnerIds"))
        AS removed`;
    if (!result?.removed) throw new Error("Pending local cleanup");
    const receipt = await review(job);
    if (receipt !== null && !/^[a-zA-Z0-9_-]{8,100}$/.test(receipt)) throw new Error("Invalid evidence");
    await db.$executeRaw`
      UPDATE "DeletionJob" SET status=${receipt ? "COMPLETE":"REVIEW"}, "evidenceRef"=${receipt},
        "completedAt"=CASE WHEN ${Boolean(receipt)} THEN now() ELSE NULL END
      WHERE id=${job.id} AND attempts=${job.attempts} AND status IN ('PENDING','RETRY')`;
  } catch {
    const minutes = Math.min(2 ** Math.min(job.attempts,10),720);
    await db.$executeRaw`
      UPDATE "DeletionJob" SET status='RETRY',"nextAttemptAt"=now()+${minutes} * interval '1 minute'
      WHERE id=${job.id} AND attempts=${job.attempts} AND status IN ('PENDING','RETRY')`;
    logger.warn("Learner cleanup pending retry");
  }
  return true;
}

export function initDeletionJobs() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      // No approved vendor connector yet. Leave every job for operator review.
      for (let i=0; i<25 && await processDeletion(prisma,async()=>null); i++) {}
    } catch (error) {
      logger.error("Deletion queue unavailable (" + workerErrorCode(error) + ")");
    } finally { running=false; }
  };
  setInterval(run,60000).unref();
  void run();
}
