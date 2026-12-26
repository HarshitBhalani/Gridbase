import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tile } from '@/components/tile';

interface ItemListProps<T> {
  items: T[];
  empty: string;
  href: (item: T) => string;
  menu: (item: T) => ReactNode;
  tables?: boolean;
}

export function ItemList<T extends { id: string; name: string }>({
  items,
  empty,
  href,
  menu,
  tables,
}: ItemListProps<T>) {
  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-14 text-center text-muted-foreground">
        {empty}
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => (
        <li
          key={item.id}
          className="relative flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3.5 transition-shadow focus-within:shadow-md hover:shadow-md dark:hover:bg-accent"
        >
          <Tile id={item.id} name={item.name} table={tables} />
          <Link
            href={href(item)}
            // The whole card can be clicked.
            className="min-w-0 flex-1 truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
          >
            {item.name}
          </Link>
          <div className="relative">{menu(item)}</div>
        </li>
      ))}
    </ul>
  );
}
