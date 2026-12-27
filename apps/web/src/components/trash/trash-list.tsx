import { TRASH_DAYS, type TrashItemInput } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Columns3, LayoutGrid, Rows3, Table2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/dates';

const DAY = 86_400_000;

export interface TrashEntry {
  item: TrashItemInput;
  name: string;
  /** What it was part of. */
  place?: string;
  deletedAt: string;
  deletedBy: string | null;
  /** Where it can be seen once it is back. */
  href: string;
}

const kinds: Record<TrashItemInput['kind'], { name: string; icon: LucideIcon; lost: string }> = {
  base: { name: 'Base', icon: LayoutGrid, lost: 'Everything in it is removed right away.' },
  table: { name: 'Table', icon: Table2, lost: 'All records in it are removed right away.' },
  field: { name: 'Field', icon: Columns3, lost: 'All values in it are removed right away.' },
  record: { name: 'Record', icon: Rows3, lost: 'It is removed right away, with its comments.' },
};

function timeLeft(deletedAt: string, now: number) {
  const days = Math.ceil((Date.parse(deletedAt) - now) / DAY + TRASH_DAYS);
  return days > 1 ? `${days} days left` : 'Last day';
}

interface TrashListProps {
  entries: TrashEntry[];
  /** When they were loaded. */
  now: number;
  empty: string;
  /** When someone goes to what is back. */
  onOpen?: () => void;
}

/** What was deleted, with ways to bring it back or to remove it for good. */
export function TrashList({ entries, now, empty, onOpen }: TrashListProps) {
  const queryClient = useQueryClient();
  const [doomed, setDoomed] = useState<TrashEntry>();
  const [asking, setAsking] = useState(false);
  // Something that is back can show up in many places.
  const reload = () => queryClient.invalidateQueries();
  const restore = useMutation({
    mutationFn: ({ item }: TrashEntry) => api.restore(item),
    onSuccess: reload,
  });
  const remove = useMutation({
    mutationFn: ({ item }: TrashEntry) => api.removeForGood(item),
    onSuccess: async () => {
      setAsking(false);
      await reload();
    },
  });
  const back = restore.isSuccess ? restore.variables : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div role="status" className="empty:hidden">
        {back && (
          <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
            “{back.name}” is back.{' '}
            <Link
              href={back.href}
              onClick={onOpen}
              className="font-medium underline underline-offset-4"
            >
              Open the {back.item.kind === 'base' ? 'base' : 'table'}
            </Link>
          </p>
        )}
      </div>
      {restore.error && (
        <p role="alert" className="text-sm text-destructive">
          {restore.error.message}
        </p>
      )}
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed px-6 py-10 text-center text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul aria-label="Trash" className="divide-y rounded-xl border bg-card">
          {entries.map((entry) => {
            const { item, name, place, deletedAt, deletedBy } = entry;
            const { name: kind, icon: Icon } = kinds[item.kind];
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-40 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-xs text-muted-foreground">
                    {kind}
                    {place && ` in ${place}`} · Deleted {timeAgo(deletedAt, now)}
                    {deletedBy && ` by ${deletedBy}`} · {timeLeft(deletedAt, now)}
                  </p>
                </div>
                <div className="ml-auto flex gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Restore ${name}`}
                    disabled={restore.isPending}
                    onClick={() => restore.mutate(entry)}
                  >
                    Restore
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Delete ${name} forever`}
                    onClick={() => {
                      remove.reset();
                      setDoomed(entry);
                      setAsking(true);
                    }}
                  >
                    Delete forever
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{doomed?.name}” forever?</AlertDialogTitle>
            <AlertDialogDescription>
              {doomed && kinds[doomed.item.kind].lost} This is final and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.error && (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => doomed && remove.mutate(doomed)}
            >
              Delete forever
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
