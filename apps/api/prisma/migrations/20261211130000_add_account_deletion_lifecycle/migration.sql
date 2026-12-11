-- AlterEnum
ALTER TYPE "UserStatus" ADD VALUE IF NOT EXISTS 'PENDING_DELETION';
ALTER TYPE "UserStatus" ADD VALUE IF NOT EXISTS 'DELETED';

-- AlterTable
ALTER TABLE "User"
ADD COLUMN "deletionRequestedAt" TIMESTAMPTZ(3),
ADD COLUMN "deletionScheduledFor" TIMESTAMPTZ(3),
ADD COLUMN "deletionCancelledAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "User_status_deletionScheduledFor_idx" ON "User"("status", "deletionScheduledFor");
