-- CreateEnum
CREATE TYPE "FieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'CHECKBOX', 'SELECT');

-- CreateTable
CREATE TABLE "field" (
    "id" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FieldType" NOT NULL,
    "choices" JSONB NOT NULL DEFAULT '[]',
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "field_tableId_name_key" ON "field"("tableId", "name");

-- AddForeignKey
ALTER TABLE "field" ADD CONSTRAINT "field_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "table"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Records live here, one Postgres table per Gridbase table.
CREATE SCHEMA "data";

-- Tables made before this migration get their record storage now.
DO $$
DECLARE
    table_id TEXT;
BEGIN
    FOR table_id IN SELECT "id" FROM "table" LOOP
        EXECUTE format(
            'CREATE TABLE "data".%I ('
            '"id" text PRIMARY KEY, '
            '"seq" bigint GENERATED ALWAYS AS IDENTITY UNIQUE, '
            '"created_at" timestamptz NOT NULL DEFAULT now(), '
            '"updated_at" timestamptz NOT NULL DEFAULT now())',
            table_id
        );
    END LOOP;
END $$;
