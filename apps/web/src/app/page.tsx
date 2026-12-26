import Link from 'next/link';
import type { ReactNode } from 'react';
import { AccountLinks } from '@/components/landing/account-links';
import { LiveDemo } from '@/components/landing/live-demo';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const GITHUB = 'https://github.com/HarshitBhalani/Gridbase';
const API_DOCS = '/api/v1/docs';

const band = 'px-[max(1rem,5vw)]';
const inner = 'mx-auto w-full max-w-6xl';
const textLink = 'underline-offset-4 hover:underline';

const REQUEST = `curl "$GRIDBASE_URL/api/v1/bases/$BASE_ID/tables/$TABLE_ID/records" \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"records": [{"values": {"Name": "Website", "Price": 1250}}]}'`;

const RUN = `git clone ${GITHUB}.git
cd Gridbase
pnpm install
pnpm dev`;

export default function Home() {
  return (
    <>
      <header className={cn(band, 'border-b')}>
        <div className={cn(inner, 'flex h-16 items-center justify-between gap-4')}>
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo />
            Gridbase
          </Link>
          <nav aria-label="Main" className="hidden gap-7 text-sm md:flex">
            <a href="#features" className={textLink}>
              Features
            </a>
            <a href="#api" className={textLink}>
              API
            </a>
            <a href="#open-source" className={textLink}>
              Open source
            </a>
            <a href={GITHUB} className={textLink}>
              GitHub
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <AccountLinks />
          </div>
        </div>
      </header>

      <main>
        <section
          className={cn(
            band,
            // The blue ends behind the demo.
            'bg-linear-to-b from-blue-700 from-[calc(100%-9rem)] to-background to-[calc(100%-9rem)] pt-14 pb-12 text-white sm:pt-20',
          )}
        >
          <div className={inner}>
            <h1 className="max-w-3xl text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl">
              Edit data in a table. Use it in your app.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-blue-50">
              Gridbase is an open-source data workspace for developers. You work in a fast grid, and
              your code reads and writes the same records over a REST API.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className={cn(
                  buttonVariants(),
                  'h-11 bg-white px-5 text-base text-blue-800 hover:bg-blue-50',
                )}
              >
                Create an account
              </Link>
              <a
                href={GITHUB}
                className={cn(
                  buttonVariants(),
                  'h-11 border-white/50 bg-transparent px-5 text-base text-white hover:bg-white/10',
                )}
              >
                View on GitHub
              </a>
            </div>
            <div className="mt-12">
              <LiveDemo />
            </div>
          </div>
        </section>

        <section id="features" className={cn(band, 'py-16 sm:py-24')}>
          <div className={cn(inner, 'grid gap-16 sm:gap-24')}>
            <Feature
              title="Find what you need in a big table"
              text="Search every field, combine filters and sort by up to five fields. Save the result as a view and come back to it later. The grid has been tested with 100,000 records in one table."
            >
              <ul className="grid gap-2.5 text-sm">
                <Condition field="Status" operator="is" value="Active" />
                <Condition field="Price" operator="at least" value="1,000" />
                <Condition field="Due" operator="before" value="31 Dec" />
              </ul>
            </Feature>
            <Feature
              title="Bring your spreadsheet along"
              text="Import a CSV file and Gridbase suggests a type for each column. Copy and paste cells between Gridbase and a spreadsheet, and export the records you see as CSV whenever you like."
            >
              <div className="overflow-x-auto font-mono text-sm leading-7">
                <p className="font-semibold">Name,Due,Price,Paid</p>
                <p>Bakery website,2026-11-02,1250,no</p>
                <p>Clinic bookings,2026-09-18,3400,yes</p>
              </div>
              <p className="mt-4 flex flex-wrap gap-2 border-t pt-4 text-sm">
                {['Text', 'Date', 'Number', 'Checkbox'].map((type) => (
                  <span key={type} className="rounded-md bg-secondary px-2.5 py-1">
                    {type}
                  </span>
                ))}
              </p>
            </Feature>
            <Feature
              title="Give every app its own key"
              text="A key can be limited to reading, can expire and can be revoked at any time. Rate limits protect your data from a runaway script, and the request log shows what each key did."
            >
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                <Limit value="10" label="requests per second for each key" />
                <Limit value="10,000" label="requests per day for each workspace" />
              </dl>
              <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">
                These are the defaults. On your own server you choose the limits.
              </p>
            </Feature>
          </div>
        </section>

        <section id="api" className={cn(band, 'bg-muted py-16 sm:py-24')}>
          <div className={inner}>
            <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              From a new table to the first API request
            </h2>
            <ol className="mt-8 grid gap-6 md:grid-cols-3">
              <Step title="1. Create a table">Add your fields, or import a CSV file.</Step>
              <Step title="2. Create a key">Open the base, choose API and copy the key.</Step>
              <Step title="3. Send a request">Use field names, just as you see them.</Step>
            </ol>
            <Code>{REQUEST}</Code>
            <p className="mt-6">
              <a href={API_DOCS} className="font-medium underline underline-offset-4">
                Read the API reference
              </a>
            </p>
          </div>
        </section>

        <section id="open-source" className={cn(band, 'py-16 sm:py-24')}>
          <div className={cn(inner, 'grid items-start gap-x-16 gap-y-2 lg:grid-cols-2')}>
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Run it on your own server
              </h2>
              <p className="mt-5 max-w-lg text-lg text-muted-foreground">
                Gridbase is free under the MIT license. Every table you create is a real table in
                PostgreSQL, so you can always get to your data without Gridbase.
              </p>
              <p className="mt-5 max-w-lg text-muted-foreground">
                It is still in early development, so do not keep important data in it yet.
              </p>
            </div>
            <Code>{RUN}</Code>
          </div>
        </section>
      </main>

      <footer className={cn(band, 'border-t py-10 text-sm')}>
        <div className={cn(inner, 'flex flex-wrap items-center justify-between gap-x-8 gap-y-5')}>
          <p className="flex items-center gap-2.5">
            <Logo />
            Gridbase, open source under the MIT license
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3">
            <a href={API_DOCS} className={textLink}>
              API reference
            </a>
            <a href={GITHUB} className={textLink}>
              GitHub
            </a>
            <a href={`${GITHUB}/blob/main/docs/deploy.md`} className={textLink}>
              Deploy guide
            </a>
            <a href={`${GITHUB}/blob/main/SECURITY.md`} className={textLink}>
              Security
            </a>
          </nav>
        </div>
      </footer>
    </>
  );
}

/** Same drawing as icon.svg, in the colours of the page. */
function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="size-7 shrink-0">
      <rect width="32" height="32" rx="7" className="fill-foreground" />
      <path d="M8 8h7v7H8zM17 8h7v7h-7zM8 17h7v7H8z" className="fill-background" />
      <path d="M17 17h7v7h-7z" className="fill-background" opacity=".45" />
    </svg>
  );
}

function Feature({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="grid items-center gap-x-16 gap-y-7 lg:grid-cols-2">
      <div>
        <h2 className="text-3xl font-semibold tracking-tight text-balance">{title}</h2>
        <p className="mt-4 max-w-lg text-lg text-muted-foreground">{text}</p>
      </div>
      <div className="min-w-0 rounded-xl border bg-card p-5 sm:p-7">{children}</div>
    </div>
  );
}

function Condition(props: { field: string; operator: string; value: string }) {
  return (
    <li className="grid grid-cols-3 gap-2 *:truncate *:rounded-lg *:border *:px-3 *:py-2">
      <span>{props.field}</span>
      <span className="text-muted-foreground">{props.operator}</span>
      <span>{props.value}</span>
    </li>
  );
}

function Limit({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-1 text-sm text-muted-foreground">{label}</dt>
      <dd className="text-4xl font-semibold tracking-tight tabular-nums">{value}</dd>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </li>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre
      tabIndex={0}
      className="mt-8 min-w-0 overflow-x-auto rounded-xl bg-neutral-900 p-5 font-mono text-sm leading-7 text-neutral-100 lg:mt-0 [ol+&]:mt-8"
    >
      {children}
    </pre>
  );
}
