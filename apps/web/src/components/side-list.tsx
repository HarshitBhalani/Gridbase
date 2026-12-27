import { ListPlus } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import type { useSidebar } from '@/lib/use-sidebar';
import { cn } from '@/lib/utils';

interface SideListProps {
  sidebar: ReturnType<typeof useSidebar>;
  /** What the list holds, such as "Forms". */
  label: string;
  items: { id: string; name: string; href: string; note?: string }[];
  currentId: string;
  createLabel: string;
  /** Not for people who can only look. */
  onCreate?: () => void;
}

/** Everything of one kind in a base, beside the one that is open. */
export function SideList(props: SideListProps) {
  const { sidebar, label, items, currentId, createLabel, onCreate } = props;
  return (
    <div {...sidebar.props}>
      <aside className="flex w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-background p-2">
        {onCreate && (
          <Button
            variant="ghost"
            className="h-9 justify-start gap-2.5 px-2 font-normal"
            onClick={onCreate}
          >
            <ListPlus />
            {createLabel}
          </Button>
        )}
        <nav aria-label={label} className="flex flex-col gap-0.5">
          {items.map(({ id, name, href, note }) => (
            <Link
              key={id}
              href={href}
              aria-current={id === currentId ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-md px-2 py-2 text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
                id === currentId && 'bg-accent font-medium',
              )}
            >
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {note && <span className="text-xs font-normal text-muted-foreground">{note}</span>}
            </Link>
          ))}
        </nav>
      </aside>
    </div>
  );
}
