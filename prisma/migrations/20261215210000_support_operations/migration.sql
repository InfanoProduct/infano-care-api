ALTER TABLE "SupportTicket"
  ADD COLUMN "requestType" TEXT NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN "trackingHash" TEXT,
  ADD COLUMN "intakeKey" TEXT,
  ADD COLUMN "acknowledgedAt" TIMESTAMP(3),
  ADD COLUMN "acknowledgeDueAt" TIMESTAMP(3),
  ADD COLUMN "resolutionDueAt" TIMESTAMP(3),
  ADD COLUMN "outerDueAt" TIMESTAMP(3);

UPDATE "SupportTicket" SET "requestType"=CASE
  WHEN category IN ('SAFETY_CONCERN','GRIEVANCE_SAFETY','SAFEGUARDING') OR source='PARENT_CONCERN' THEN 'SAFETY'
  WHEN category IN ('GRIEVANCE_DATA','PRIVACY','DATA_REQUEST') THEN 'PRIVACY'
  WHEN category IN ('GRIEVANCE_ORDER','PAYMENT_INVOICE') OR source IN ('REFUND','DIGITAL_PRODUCT','PHYSICAL_PRODUCT') THEN 'CONSUMER'
  ELSE 'GENERAL' END,
  "acknowledgedAt"="firstResponseAt";

CREATE UNIQUE INDEX "SupportTicket_intakeKey_key" ON "SupportTicket"("intakeKey");
CREATE INDEX "SupportTicket_requestType_status_idx" ON "SupportTicket"("requestType",status);

CREATE TABLE "SupportTicketEvent" (
  id TEXT PRIMARY KEY,
  "ticketId" TEXT NOT NULL REFERENCES "SupportTicket"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT,
  status TEXT NOT NULL,
  "assignedToId" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SupportTicketEvent_ticketId_createdAt_idx" ON "SupportTicketEvent"("ticketId","createdAt");

CREATE TABLE "SupportDeadlineAlert" (
  "ticketId" TEXT NOT NULL REFERENCES "SupportTicket"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  kind TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deliveredAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("ticketId",kind)
);
CREATE INDEX "SupportDeadlineAlert_deliveredAt_nextAttemptAt_idx" ON "SupportDeadlineAlert"("deliveredAt","nextAttemptAt");

CREATE TABLE "ChannelSuppression" (
  channel TEXT NOT NULL,
  "contactHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (channel,"contactHash")
);

CREATE FUNCTION record_support_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' OR ROW(OLD.status,OLD."assignedToId",OLD."acknowledgedAt",OLD."resolvedAt")
     IS DISTINCT FROM ROW(NEW.status,NEW."assignedToId",NEW."acknowledgedAt",NEW."resolvedAt") THEN
    INSERT INTO "SupportTicketEvent"(id,"ticketId","actorId",status,"assignedToId","acknowledgedAt","resolvedAt")
    VALUES (gen_random_uuid()::text,NEW.id,NULLIF(current_setting('infano.support_actor',true),''),
      NEW.status,NEW."assignedToId",NEW."acknowledgedAt",NEW."resolvedAt");
  END IF;
  IF TG_OP='INSERT' AND NEW."requestType"='SAFETY' THEN
    INSERT INTO "SupportDeadlineAlert"("ticketId",kind) VALUES (NEW.id,'SAFETY_NEW');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER record_support_workflow AFTER INSERT OR UPDATE ON "SupportTicket"
FOR EACH ROW EXECUTE FUNCTION record_support_workflow();

-- Recompute outstanding deadlines from the original receipt time.
UPDATE "SupportTicket" SET
  "acknowledgeDueAt"="createdAt"+CASE WHEN "requestType"='SAFETY' THEN interval '4 hours' ELSE interval '48 hours' END,
  "resolutionDueAt"="createdAt"+CASE WHEN "requestType"='SAFETY' THEN interval '24 hours' WHEN "requestType"='PRIVACY' THEN interval '7 days' ELSE interval '1 month' END,
  "outerDueAt"=CASE WHEN "requestType"='PRIVACY' THEN "createdAt"+interval '90 days' END
WHERE status NOT IN ('CLOSED','RESOLVED');
