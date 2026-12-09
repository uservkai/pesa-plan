-- CreateEnum
CREATE TYPE "OfficialPosition" AS ENUM ('CHAIRPERSON', 'TREASURER', 'SECRETARY', 'AUDITOR');

-- AlterTable
ALTER TABLE "GroupMembership" ADD COLUMN     "officialPosition" "OfficialPosition";
