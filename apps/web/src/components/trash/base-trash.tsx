import { TRASH_DAYS, TRASH_RECORDS_PER_TABLE, type BaseTrash } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { QueryState } from '@/components/query-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { TrashList, type TrashEntry } from './trash-list';

interface BaseTrashDialogProps {
  baseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BaseTrashDialog({ baseId, open, onOpenChange }: BaseTrashDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Trash</DialogTitle>
          <DialogDescription>
            What is deleted stays here for {TRASH_DAYS} days. Of each table, you see the{' '}
            {TRASH_RECORDS_PER_TABLE} records that were deleted last.
          </DialogDescription>
        </DialogHeader>
        <Content baseId={baseId} onOpen={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Content({ baseId, onOpen }: { baseId: string; onOpen: () => void }) {
  const query = useQuery({
    queryKey: ['trash', baseId],
    queryFn: () => api.getTrash(baseId),
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <QueryState query={query}>
      {(trash) => (
        <TrashList
          entries={toEntries(trash)}
          now={query.dataUpdatedAt}
          empty="Nothing was deleted from this base."
          onOpen={onOpen}
        />
      )}
    </QueryState>
  );
}

const toEntries = ({ tables, fields, records }: BaseTrash): TrashEntry[] =>
  [
    ...tables.map(({ id, ...table }) => ({
      ...table,
      item: { kind: 'table' as const, id },
      href: `/app/tables/${id}`,
    })),
    ...fields.map(({ id, tableId, table, ...field }) => ({
      ...field,
      place: table,
      item: { kind: 'field' as const, id },
      href: `/app/tables/${tableId}`,
    })),
    ...records.map(({ id, tableId, table, name, ...record }) => ({
      ...record,
      name: name || 'Unnamed record',
      place: table,
      item: { kind: 'record' as const, id, tableId },
      href: `/app/tables/${tableId}`,
    })),
  ].toSorted((a, b) => b.deletedAt.localeCompare(a.deletedAt));
