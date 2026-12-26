import type { PageSummary } from '@gridbase/shared';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { tintOf } from '@/lib/tints';
import { cn } from '@/lib/utils';

interface InterfaceFrameProps {
  id: string;
  name: string;
  pages: PageSummary[];
  pageId: string | undefined;
  href: (pageId: string) => string;
  children: ReactNode;
}

/** The pages of an interface beside the open one. In a narrow place, above it. */
export function InterfaceFrame({ id, name, pages, pageId, href, children }: InterfaceFrameProps) {
  const [open, setOpen] = useState(true);
  return (
    <div className="@container h-full min-h-0">
      <div className="flex h-full min-h-0 flex-col @3xl:flex-row">
        <div
          className={cn(
            'flex shrink-0 flex-col gap-3 p-3 @3xl:gap-4',
            tintOf(id),
            open ? '@3xl:w-56' : '@3xl:w-12 @3xl:items-center',
          )}
        >
          {open && (
            <>
              <p className="truncate px-2 pt-1 text-lg font-semibold tracking-tight">{name}</p>
              <nav
                aria-label="Pages of this interface"
                className="flex gap-0.5 overflow-auto @3xl:min-h-0 @3xl:flex-1 @3xl:flex-col"
              >
                {pages.map((page) => (
                  <Link
                    key={page.id}
                    href={href(page.id)}
                    aria-current={page.id === pageId ? 'page' : undefined}
                    className={cn(
                      'max-w-52 shrink-0 truncate rounded-md px-2 py-1.5 text-sm outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50',
                      page.id === pageId && 'bg-foreground/10 font-medium hover:bg-foreground/10',
                    )}
                  >
                    {page.name}
                  </Link>
                ))}
              </nav>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden hover:bg-foreground/5 @3xl:inline-flex"
            aria-label={open ? 'Hide the pages' : 'Show the pages'}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronsLeft /> : <ChevronsRight />}
          </Button>
        </div>
        <div className="@container min-h-0 min-w-0 flex-1 overflow-y-auto bg-background p-4 @3xl:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}
