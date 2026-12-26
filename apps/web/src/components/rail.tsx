'use client';

import { BookOpen, House, Search } from 'lucide-react';
import Link from 'next/link';
import { AccountMenu } from '@/components/account';
import { useSearch } from '@/components/home/search-dialog';
import { Logo } from '@/components/logo';
import { Button, buttonVariants } from '@/components/ui/button';

/** The way out of a base, on the left edge. Phones have it in the header instead. */
export function Rail() {
  const openSearch = useSearch();
  const link = buttonVariants({ variant: 'ghost', size: 'icon-lg' });
  return (
    <aside className="hidden w-14 shrink-0 flex-col items-center gap-2 border-r py-3 sm:flex">
      <Logo className="mb-2 size-7" />
      <Link href="/app" aria-label="Home" title="Home" className={link}>
        <House />
      </Link>
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label="Search"
        title="Search (Ctrl+K)"
        onClick={openSearch}
      >
        <Search />
      </Button>
      <span className="grow" />
      <a
        href="/api/v1/docs"
        target="_blank"
        aria-label="API reference"
        title="API reference"
        className={link}
      >
        <BookOpen />
      </a>
      <AccountMenu side="right" />
    </aside>
  );
}
