# Gridbase

Open-source data workspace for developers, built on PostgreSQL.

> Early development. Not ready for production use.

## Run locally

You need Node.js 22.18+, pnpm 9 and Docker.

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `.env`, starts PostgreSQL in Docker, updates the database and runs both apps:

- Web: http://localhost:3000
- API: http://localhost:4000/api/health

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e       # API tests, need PostgreSQL (pnpm db:up)
pnpm test:browser   # full flow in Chrome, needs PostgreSQL and free ports 3000 and 4000
```

Tests use their own databases, so development data is not touched.

After changing `apps/api/prisma/schema.prisma`, create a migration:

```bash
pnpm --filter @gridbase/api db:migrate:new --name what_changed
```

## Structure

| Path              | What it is                 |
| ----------------- | -------------------------- |
| `apps/web`        | Next.js web UI             |
| `apps/api`        | NestJS API                 |
| `packages/shared` | Types and validation rules |

## License

[MIT](LICENSE)
