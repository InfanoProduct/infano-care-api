-- Applies only to future awards. Existing flags need separate provenance review.
ALTER TABLE "ChildBadge" ALTER COLUMN "sharedWithParent" SET DEFAULT false;
