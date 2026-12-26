import Link from 'next/link';
import type { ReactNode } from 'react';

interface ItemListProps<T> {
  items: T[];
  empty: string;
  href: (item: T) => string;
  menu: (item: T) => ReactNode;
}

export function ItemList<T extends { id: string; name: string }>({
  items,
  empty,
  href,
  menu,
}: ItemListProps<T>) {
  if (items.length === 0) return <p className="py-8 text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-2 pr-2 hover:bg-muted/50">
          <Link href={href(item)} className="min-w-0 flex-1 truncate px-4 py-3 font-medium">
            {item.name}
          </Link>
          {menu(item)}
        </li>
      ))}
    </ul>
  );
}
