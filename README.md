# Gridbase

Open-source data workspace for developers, built on PostgreSQL.

> Early development. Not ready for production use: email addresses are not confirmed yet.

- **Tables** with text, number, date, checkbox, select and file fields, in a fast grid that has
  been tested with 100,000 records
- **Search, filter, sort** and saved views, as a grid, kanban board or calendar
- **Interfaces**: pages with numbers, charts and lists, published for your team or with a public link
- **Forms** that anyone with the link can fill in, without an account
- **Automations** that send records to your other programs when they are added, changed or deleted,
  as signed webhooks
- **AI** with your own key for Claude: describe a base to get its tables, or fill in a field for many
  records
- **Teams**: invite people to a workspace with a link
- **CSV** import and export
- **Public REST API** for your own apps, with API keys, rate limits and a request log
- **Your data in PostgreSQL**, with one real table for each table you create

## Run locally

You need Node.js 22.18+, pnpm 9 and Docker.

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `.env`, starts PostgreSQL in Docker, updates the database and runs both apps:

- Web: http://localhost:3000
- API: http://localhost:4000/api/health

## Public API

Use the records of a base from your own app. Open a base, choose **API** and create a key:

```bash
curl "http://localhost:3000/api/v1/bases/BASE_ID/tables/TABLE_ID/records" \
  -H "Authorization: Bearer $API_KEY"
```

The reference for all requests is at http://localhost:3000/api/v1/docs. Keep keys on a server: a key
in a website or app can be read by anyone who opens it.

By default a key can send 10 requests per second and a workspace 10,000 per day. The `API_RATE_*`
settings in `.env` change this.

## AI

An owner of a workspace can enter a key for the [Claude API](https://platform.claude.com) under
**AI**. Then everyone in the workspace can describe a new base to get its tables, and choose **Fill in
with AI** in the menu of a field. Anthropic charges the owner of the key for this.

- Only what people write for Claude and the fields they choose are sent to Anthropic. Of each cell,
  Claude reads up to 10,000 characters. Anthropic keeps what is sent to Claude Opus 5.6 for 30 days.
- The key is encrypted with `BETTER_AUTH_SECRET`. After a change of that secret, it has to be entered
  again.

## Deploy

[docs/deploy.md](docs/deploy.md) explains how to put Gridbase online with the free plans of Neon,
Render and Vercel.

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

## Security

Found a security problem? See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
