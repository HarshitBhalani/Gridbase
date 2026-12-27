-- AlterEnum: members could do everything but manage the workspace, which is now a role of its own.
ALTER TYPE "WorkspaceRole" RENAME VALUE 'MEMBER' TO 'CREATOR';
ALTER TYPE "WorkspaceRole" ADD VALUE 'EDITOR';
ALTER TYPE "WorkspaceRole" ADD VALUE 'COMMENTER';
ALTER TYPE "WorkspaceRole" ADD VALUE 'VIEWER';

-- AlterEnum
ALTER TYPE "FieldType" ADD VALUE 'DATETIME';
ALTER TYPE "FieldType" ADD VALUE 'MULTISELECT';
ALTER TYPE "FieldType" ADD VALUE 'USER';
ALTER TYPE "FieldType" ADD VALUE 'LINK';
ALTER TYPE "FieldType" ADD VALUE 'FORMULA';
ALTER TYPE "FieldType" ADD VALUE 'ROLLUP';
ALTER TYPE "FieldType" ADD VALUE 'LOOKUP';
ALTER TYPE "FieldType" ADD VALUE 'BUTTON';
ALTER TYPE "FieldType" ADD VALUE 'AUTONUMBER';
ALTER TYPE "FieldType" ADD VALUE 'CREATED_AT';
ALTER TYPE "FieldType" ADD VALUE 'UPDATED_AT';
ALTER TYPE "FieldType" ADD VALUE 'CREATED_BY';
ALTER TYPE "FieldType" ADD VALUE 'UPDATED_BY';

-- DropIndex
DROP INDEX "field_tableId_name_key";

-- AlterTable: links from before this migration keep what they were made for.
ALTER TABLE "invite" ADD COLUMN     "role" "WorkspaceRole" NOT NULL DEFAULT 'CREATOR';
ALTER TABLE "invite" ALTER COLUMN "role" DROP DEFAULT;

-- AlterTable
ALTER TABLE "base" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT;

-- AlterTable
ALTER TABLE "table" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT;

-- AlterTable
ALTER TABLE "field" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT,
ADD COLUMN     "options" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "comment" (
    "id" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),

    CONSTRAINT "comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_change" (
    "id" BIGSERIAL NOT NULL,
    "tableId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "by" TEXT,
    "cells" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comment_tableId_recordId_idx" ON "comment"("tableId", "recordId");

-- CreateIndex
CREATE INDEX "comment_userId_idx" ON "comment"("userId");

-- CreateIndex
CREATE INDEX "record_change_tableId_recordId_id_idx" ON "record_change"("tableId", "recordId", "id");

-- CreateIndex
CREATE INDEX "record_change_createdAt_idx" ON "record_change"("createdAt");

-- CreateIndex
CREATE INDEX "field_tableId_idx" ON "field"("tableId");

-- AddForeignKey
ALTER TABLE "comment" ADD CONSTRAINT "comment_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "table"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment" ADD CONSTRAINT "comment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_change" ADD CONSTRAINT "record_change_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "table"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Records keep who added, changed and deleted them: the ID of a person, an API key or a form.
DO $$
DECLARE
    table_id TEXT;
BEGIN
    FOR table_id IN SELECT "id" FROM "table" LOOP
        EXECUTE format(
            'ALTER TABLE "data".%I ADD COLUMN "created_by" text, '
            'ADD COLUMN "updated_by" text, ADD COLUMN "deleted_by" text',
            table_id
        );
    END LOOP;
END $$;

-- Whoever can change records, by ID.
CREATE VIEW "data"."actor" AS
    SELECT "id", "name" FROM "user"
    UNION ALL
    SELECT "id", "name" || ' (API)' FROM "api_key"
    UNION ALL
    SELECT "id", "name" || ' (form)' FROM "form";
