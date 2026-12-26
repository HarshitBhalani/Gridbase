-- AlterTable
ALTER TABLE "field" ADD COLUMN     "width" INTEGER NOT NULL DEFAULT 200;

-- Deleted records stay in the trash for a while, so deleting can be undone.
DO $$
DECLARE
    table_id TEXT;
BEGIN
    FOR table_id IN SELECT "id" FROM "table" LOOP
        EXECUTE format('ALTER TABLE "data".%I ADD COLUMN "deleted_at" timestamptz', table_id);
    END LOOP;
END $$;
