-- CreateTable
CREATE TABLE "ai_connection" (
    "workspaceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_connection_pkey" PRIMARY KEY ("workspaceId")
);

-- AddForeignKey
ALTER TABLE "ai_connection" ADD CONSTRAINT "ai_connection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

