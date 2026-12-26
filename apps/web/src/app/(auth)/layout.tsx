import Image from 'next/image';
import Link from 'next/link';
import grid from '@/components/landing/grid.webp';
import { Logo } from '@/components/logo';

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-dvh">
      <main className="flex flex-1 flex-col px-6 py-8 sm:px-10">
        <Link href="/" aria-label="Gridbase" className="self-start">
          <Logo className="size-9" />
        </Link>
        <div className="mx-auto my-auto w-full max-w-md py-10">{children}</div>
      </main>
      <aside className="hidden w-[42%] max-w-3xl p-4 lg:block">
        <div className="flex h-full flex-col justify-between gap-12 overflow-hidden rounded-3xl bg-sky-100 pt-14 pl-14 text-sky-950 dark:bg-sky-400/15 dark:text-sky-50">
          <div className="flex flex-col gap-3 pr-14">
            <p className="text-3xl leading-tight font-semibold tracking-tight text-balance xl:text-4xl">
              A table for you, an API for your app
            </p>
            <p className="max-w-md text-lg opacity-80">
              Edit your data here and read it from your own code, with one key.
            </p>
          </div>
          <Image
            src={grid}
            alt=""
            priority
            sizes="900px"
            className="min-h-0 flex-1 rounded-tl-xl border-t border-l object-cover object-left-top shadow-xl"
          />
        </div>
      </aside>
    </div>
  );
}
