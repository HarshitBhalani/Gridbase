import type { StaticImageData } from 'next/image';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AccountLinks } from '@/components/landing/account-links';
import { CodeExample } from '@/components/landing/code-example';
import { LiveDemo } from '@/components/landing/live-demo';
import filterShot from '@/components/landing/filter.webp';
import importShot from '@/components/landing/import.webp';
import keysShot from '@/components/landing/keys.webp';
import { Logo } from '@/components/logo';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const GITHUB = 'https://github.com/HarshitBhalani/Gridbase';
const API_DOCS = '/api/v1/docs';

const band = 'px-[max(1rem,4vw)]';
const inner = 'mx-auto w-full max-w-7xl';
const textLink = 'underline-offset-4 hover:underline';
const bigButton = 'h-12 px-6 text-base';
const heading = 'text-3xl font-medium tracking-tight text-balance sm:text-4xl';

export default function Home() {
  return (
    <>
      <header className={cn(band, 'sticky top-0 z-40 border-b bg-background')}>
        <div className={cn(inner, 'flex h-16 items-center gap-8')}>
          <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <Logo className="size-7" />
            Gridbase
          </Link>
          <nav aria-label="Main" className="hidden gap-6 text-[0.95rem] md:flex">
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
          <div className="ml-auto flex items-center gap-2">
            <AccountLinks />
          </div>
        </div>
      </header>

      <main>
        <section className={cn(band, 'pt-14 pb-10 text-center sm:pt-20')}>
          <h1 className="mx-auto max-w-3xl text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-6xl">
            The table your app can read and write
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
            Gridbase is an open-source data workspace for developers. Edit records in a fast grid,
            and use the same records from your code over a REST API.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className={cn(buttonVariants(), bigButton)}>
              Create an account
            </Link>
            <a href={GITHUB} className={cn(buttonVariants({ variant: 'outline' }), bigButton)}>
              View on GitHub
            </a>
          </div>
        </section>

        <section aria-label="Try it" className={band}>
          <div className="mx-auto max-w-7xl rounded-3xl bg-emerald-100 p-3 sm:p-8 lg:p-12 dark:bg-secondary">
            <LiveDemo />
          </div>
        </section>

        <section id="features" className={cn(band, 'scroll-mt-16 py-20 sm:py-28')}>
          <div className="mx-auto max-w-7xl">
            <h2 className={cn(heading, 'max-w-2xl')}>Made for tables that keep growing</h2>
            <div className="mt-10 grid gap-5 lg:grid-cols-2">
              <Panel
                wide
                color="bg-amber-100 dark:bg-secondary"
                title="Find any record"
                image={filterShot}
                alt="A table of projects with the filter menu open: status is Active and price is at least 1000."
              >
                Search every field, combine filters and sort by up to five fields. Save what you see
                as a view and open it again later. Tested with 100,000 records in one table.
              </Panel>
              <Panel
                color="bg-sky-100 dark:bg-secondary"
                title="Start from a CSV file"
                image={importShot}
                alt="The import dialog, with a field type chosen for each column of a CSV file."
              >
                Gridbase suggests a type for every column. You can also paste cells straight from a
                spreadsheet, and export what you see.
              </Panel>
              <Panel
                color="bg-rose-100 dark:bg-secondary"
                title="A separate key for every app"
                image={keysShot}
                alt="The API page of a base, with two keys and the latest requests."
              >
                Keys can be read-only, expire and be revoked. Rate limits stop a runaway script, and
                the log shows what each key did.
              </Panel>
            </div>
          </div>
        </section>

        <section id="api" className={cn(band, 'scroll-mt-16 border-y bg-muted py-20 sm:py-28')}>
          <div className={cn(inner, 'grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]')}>
            <div>
              <h2 className={heading}>From a new table to the first request</h2>
              <ol className="mt-8 grid gap-6">
                <Step number={1} title="Create a table">
                  Add your fields, or import a CSV file.
                </Step>
                <Step number={2} title="Create a key">
                  Open the base, choose API and copy the key.
                </Step>
                <Step number={3} title="Send a request">
                  Use the field names just as you see them.
                </Step>
              </ol>
              <a
                href={API_DOCS}
                className="mt-8 inline-block font-medium underline underline-offset-4"
              >
                Read the API reference
              </a>
            </div>
            <CodeExample />
          </div>
        </section>

        <section id="open-source" className={cn(band, 'scroll-mt-16 py-20 text-center sm:py-28')}>
          <h2 className={cn(heading, 'mx-auto max-w-2xl')}>Open source, on your own PostgreSQL</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-pretty text-muted-foreground">
            Gridbase is free under the MIT license. Each table you create is a real table in
            PostgreSQL, so you can always reach your data without Gridbase.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href={`${GITHUB}#run-locally`} className={cn(buttonVariants(), bigButton)}>
              Run it yourself
            </a>
            <a
              href={`${GITHUB}/blob/main/docs/deploy.md`}
              className={cn(buttonVariants({ variant: 'outline' }), bigButton)}
            >
              Deploy guide
            </a>
          </div>
          <p className="mx-auto mt-8 max-w-xl text-sm text-muted-foreground">
            Gridbase is in early development. Do not keep important data in it yet.
          </p>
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
            <a href={`${GITHUB}/blob/main/SECURITY.md`} className={textLink}>
              Security
            </a>
          </nav>
        </div>
      </footer>
    </>
  );
}

interface PanelProps {
  title: string;
  color: string;
  image: StaticImageData;
  alt: string;
  wide?: boolean;
  children: ReactNode;
}

/** A picture of the app that runs off the edge of a coloured panel. */
function Panel({ title, color, image, alt, wide, children }: PanelProps) {
  return (
    <article
      className={cn(
        'grid min-w-0 gap-8 overflow-hidden rounded-3xl pt-8 pl-6 sm:pt-10 sm:pl-10',
        color,
        wide && 'lg:col-span-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12',
      )}
    >
      <div className={cn('pr-6 sm:pr-10', wide && 'lg:pr-0 lg:pb-10')}>
        <h3 className="text-2xl font-medium tracking-tight">{title}</h3>
        <p className="mt-3 max-w-md text-foreground/75">{children}</p>
      </div>
      <Image
        src={image}
        alt={alt}
        sizes={wide ? '(min-width: 1024px) 800px, 100vw' : '(min-width: 1024px) 600px, 100vw'}
        className={cn(
          'w-full self-end rounded-tl-xl border-t border-l border-black/10 object-cover object-left-top shadow-xl shadow-black/5',
          wide ? 'h-64 sm:h-84' : 'h-64 sm:h-90',
        )}
      />
    </article>
  );
}

function Step(props: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full border bg-background text-sm font-medium"
      >
        {props.number}
      </span>
      <div>
        <h3 className="font-medium">{props.title}</h3>
        <p className="mt-0.5 text-muted-foreground">{props.children}</p>
      </div>
    </li>
  );
}
