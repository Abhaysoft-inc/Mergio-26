-- AlterTable
ALTER TABLE "TeamCode" ADD COLUMN     "email" TEXT,
ADD COLUMN     "name" TEXT,
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sentCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "TeamCode_email_idx" ON "TeamCode"("email");
