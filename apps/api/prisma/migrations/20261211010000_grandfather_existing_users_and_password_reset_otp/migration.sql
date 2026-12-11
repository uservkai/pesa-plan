-- AlterEnum
ALTER TYPE "EmailVerificationPurpose" ADD VALUE IF NOT EXISTS 'PASSWORD_RESET';

-- Grandfather existing database users as verified using their account creation timestamp.
-- Newly registered accounts after this migration start with emailVerifiedAt = NULL and must verify via OTP.
UPDATE "User"
SET "emailVerifiedAt" = COALESCE("createdAt", CURRENT_TIMESTAMP)
WHERE "emailVerifiedAt" IS NULL;
