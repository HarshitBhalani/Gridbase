# Deploy

This puts Gridbase online with free plans: the database on [Neon](https://neon.com), the API on
[Render](https://render.com) and the web app on [Vercel](https://vercel.com).

```
browser or your app  →  Vercel (web)  →  Render (API)  →  Neon (PostgreSQL)
```

Only the web app is meant to be reached from outside. It adds a shared secret, `PROXY_SECRET`, to
the requests it forwards, and the API turns away requests without it.

## 1. Database: Neon

1. Create a project with **Postgres 17** in **AWS Asia Pacific (Singapore)**. The region cannot be
   changed later.
2. Choose **Connect**, turn **connection pooling off** and copy the connection string. The host
   must not contain `-pooler`, because database updates need a direct connection.

## 2. API: Render

1. Choose **New > Blueprint** and connect your copy of this repository. Render reads
   [`render.yaml`](../render.yaml).
2. Fill in:
   - `DATABASE_URL`: the connection string from Neon
   - `WEB_URL`: the address the web app will have, such as `https://your-project.vercel.app`,
     without a slash at the end
3. Deploy. The first start creates the tables.
4. Note the address of the service (`https://….onrender.com`) and, under **Environment**, the
   generated value of `PROXY_SECRET`.

## 3. Web app: Vercel

1. Import the same repository and set **Root Directory** to `apps/web`. The other settings come from
   [`vercel.json`](../apps/web/vercel.json).
2. Add two environment variables for **Production**:
   - `API_URL`: the address of the Render service, without a slash at the end
   - `PROXY_SECRET`: the value from Render, marked as sensitive
3. Deploy. If the address is not the one you gave Render, correct `WEB_URL` there. Login only works
   from that exact address, so it does not work on Vercel's preview addresses.

## 4. Check

- `https://your-project.vercel.app/api/health` shows `{"status":"ok","database":"up"}`.
- `https://….onrender.com/api/health` shows `403`. If it does not, `PROXY_SECRET` is missing.
- You can sign up, create a table and use an API key.

Then set `ALLOW_SIGN_UP` to `false` on Render if nobody else should create an account. Gridbase does
not confirm email addresses or reset passwords yet, so keep sign-up closed on a public address.

## Good to know

- **Slow first request.** Render's free plan stops the API after 15 minutes without requests, and
  the next one takes about a minute.
- **Limits.** Neon's free plan has 1 GB of storage for each project. Render's gives 750 hours a
  month and 512 MB of memory. Plans change, so check their sites.
- **Commercial use.** Vercel's [terms](https://vercel.com/legal/terms) allow the free Hobby plan
  only for personal or non-commercial use.
- **One API server.** The limit of requests per second is counted in memory. With several servers,
  each one counts for itself.
- **Updates.** A push to `main` goes live on Render once the checks on GitHub pass. Vercel does not
  wait for them.
- **Backups.** Export important tables as CSV, or use `pg_dump` with the connection string.

## Other hosts

Any host that runs Node.js 22 and PostgreSQL 17 works. Build with `pnpm build`, update the database
with `pnpm db:migrate`, then run `pnpm start` in `apps/api` and `apps/web`. The settings are explained
in [`.env.example`](../.env.example). Set `PROXY_SECRET` to the same random value of at least 32
characters for both apps if the API can be reached from the internet. The proxy in front of the web
app must set `X-Forwarded-For`.
