# Gridbase

Open-source data workspace for developers, built on PostgreSQL.

> Early development. Not ready for production use.

## Run locally

You need Node.js 22.18+, pnpm 9 and Docker.

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `.env`, starts PostgreSQL in Docker, and runs both apps:

- Web: http://localhost:3000
- API: http://localhost:4000/api/health

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e   # needs PostgreSQL: pnpm db:up
```

## Structure

| Path       | What it is     |
| ---------- | -------------- |
| `apps/web` | Next.js web UI |
| `apps/api` | NestJS API     |

## License

[MIT](LICENSE)
