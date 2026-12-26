-- AlterTable
ALTER TABLE "view" ADD COLUMN     "layout" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "base_use" (
    "userId" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3),
    "starred" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "base_use_pkey" PRIMARY KEY ("userId","baseId")
);

-- CreateIndex
CREATE INDEX "base_use_baseId_idx" ON "base_use"("baseId");

-- AddForeignKey
ALTER TABLE "base_use" ADD CONSTRAINT "base_use_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "base_use" ADD CONSTRAINT "base_use_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE CASCADE ON UPDATE CASCADE;
