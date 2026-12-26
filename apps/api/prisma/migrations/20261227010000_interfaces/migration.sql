-- CreateTable
CREATE TABLE "interface" (
    "id" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shareToken" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interface_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "page" (
    "id" TEXT NOT NULL,
    "interfaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "page_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "interface_shareToken_key" ON "interface"("shareToken");

-- CreateIndex
CREATE INDEX "interface_baseId_idx" ON "interface"("baseId");

-- CreateIndex
CREATE INDEX "page_interfaceId_idx" ON "page"("interfaceId");

-- AddForeignKey
ALTER TABLE "interface" ADD CONSTRAINT "interface_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page" ADD CONSTRAINT "page_interfaceId_fkey" FOREIGN KEY ("interfaceId") REFERENCES "interface"("id") ON DELETE CASCADE ON UPDATE CASCADE;
