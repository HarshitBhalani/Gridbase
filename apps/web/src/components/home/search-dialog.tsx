'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { createContext, use, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Tile } from '@/components/tile';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { baseLink, useBases } from '@/lib/bases';

const MAX_RESULTS = 20;

const SearchContext = createContext<() => void>(() => {});

/** Opens the search from anywhere in the app. */
export const useSearch = () => use(SearchContext);

/** Finds bases and tables by name. Also opens with Ctrl+K. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <SearchContext value={() => setOpen(true)}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-24 translate-y-0 gap-0 p-0 sm:max-w-lg"
        >
          <DialogTitle className="sr-only">Search</DialogTitle>
          <Results onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </SearchContext>
  );
}

function Results({ onDone }: { onDone: () => void }) {
  const { data: bases = [] } = useBases().query;
  const [text, setText] = useState('');
  const matches = (name: string) => name.toLowerCase().includes(text.trim().toLowerCase());
  const results = bases
    .flatMap((base) => [
      ...(matches(base.name)
        ? [{ id: base.id, name: base.name, place: 'Base', href: baseLink(base), table: false }]
        : []),
      ...base.tables
        .filter(({ name }) => text.trim() && matches(name))
        .map(({ id, name }) => ({
          id,
          name,
          place: base.name,
          href: `/app/tables/${id}`,
          table: true,
        })),
    ])
    .slice(0, MAX_RESULTS);

  /** The arrow keys move between the field and the results. */
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, a')];
    const index = stops.indexOf(document.activeElement as HTMLElement);
    if (step) stops[Math.max(0, Math.min(index + step, stops.length - 1))]?.focus();
    else if (event.key === 'Enter' && index === 0) stops[1]?.click();
    else return;
    event.preventDefault();
  }

  return (
    <div onKeyDown={onKeyDown}>
      <label className="flex h-13 items-center gap-3 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          type="search"
          aria-label="Search bases and tables"
          placeholder="Search bases and tables"
          className="h-full w-full bg-transparent text-base outline-none"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <ul className="max-h-80 overflow-y-auto p-2">
        {results.map(({ id, name, place, href, table }) => (
          <li key={id}>
            <Link
              href={href}
              onClick={onDone}
              className="flex h-11 items-center gap-3 rounded-lg px-2 text-sm outline-none hover:bg-accent focus:bg-accent"
            >
              <Tile id={id} name={name} table={table} size="sm" />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="max-w-40 truncate text-xs text-muted-foreground">{place}</span>
            </Link>
          </li>
        ))}
        {results.length === 0 && (
          <li className="px-2 py-6 text-center text-sm text-muted-foreground">Nothing found.</li>
        )}
      </ul>
    </div>
  );
}
