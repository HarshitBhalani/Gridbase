-- AlterEnum
ALTER TYPE "FieldType" ADD VALUE 'FILES';

-- CreateTable
CREATE TABLE "file" (
    "id" TEXT NOT NULL,
    "tableId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unusedSince" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "file_tableId_idx" ON "file"("tableId");

-- AddForeignKey
ALTER TABLE "file" ADD CONSTRAINT "file_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "table"("id") ON DELETE SET NULL ON UPDATE CASCADE;

