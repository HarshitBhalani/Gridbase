import {
  showCell,
  valueTypeOf,
  type ElementData,
  type Field,
  type TableRecord,
  type ViewElement,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { CellContent } from '@/components/grid/grid-row';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Chart } from './chart';
import { heightClasses } from './elements';

export interface OpenedRecord {
  /** The table to save changes in. Null when the record can only be read. */
  editIn: string | null;
  fields: Field[];
  records: TableRecord[];
  index: number;
}

interface ElementCardProps {
  element: ViewElement;
  /** Undefined while the page is being built. */
  onOpen?: (opened: OpenedRecord) => void;
  loadMore: (cursor: string) => Promise<ElementData>;
}

const card = 'flex h-full min-w-0 flex-col rounded-xl border bg-card';

/** One element of a page, the same for builders and visitors. */
export function ElementCard({ element, onOpen, loadMore }: ElementCardProps) {
  const { title } = element;
  if (element.type === 'text') {
    return (
      <div className="flex flex-col gap-1.5 px-1 py-2">
        {title && <h2 className="text-xl font-semibold tracking-tight">{title}</h2>}
        {element.text && (
          <p className="wrap-anywhere whitespace-pre-wrap text-foreground/80">{element.text}</p>
        )}
      </div>
    );
  }
  const { data } = element;
  const heading = title && <h2 className="truncate text-sm font-medium">{title}</h2>;
  if (data.kind === 'number') {
    const text = formatNumber(data.value, data.options);
    // A long amount gets smaller instead of losing its last digits.
    const fontSize = `clamp(1.125rem, ${160 / text.length}cqi, 2.25rem)`;
    return (
      <div className={cn(card, '@container justify-between gap-3 p-5')}>
        {heading}
        <p className="truncate leading-10 font-semibold tracking-tight" style={{ fontSize }}>
          {text}
        </p>
      </div>
    );
  }

  const height = element.type === 'number' ? undefined : heightClasses[element.height];
  if (data.kind === 'broken') {
    return (
      <div className={cn(card, height, 'gap-3 p-5')}>
        {heading}
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <TriangleAlert className="size-4 shrink-0" />
          {data.reason}
        </p>
      </div>
    );
  }
  if (data.kind === 'chart') {
    return (
      <div className={cn(card, height, 'gap-4 p-5')}>
        {heading}
        <Chart
          shape={element.type === 'chart' ? element.shape : 'column'}
          title={title}
          groups={data.groups}
          options={data.options}
        />
        {data.more && (
          <p className="text-xs text-muted-foreground">
            There are more groups than fit. Only {data.groups.length} are shown.
          </p>
        )}
      </div>
    );
  }
  if (element.type !== 'grid' && element.type !== 'list') return null;
  return (
    <Records element={element} heading={heading} data={data} onOpen={onOpen} loadMore={loadMore} />
  );
}

interface RecordsProps extends Pick<ElementCardProps, 'onOpen' | 'loadMore'> {
  element: Extract<ViewElement, { type: 'grid' | 'list' }>;
  heading: ReactNode;
  data: Extract<ElementData, { kind: 'records' }>;
}

function Records({ element, heading, data: { fields, page }, onOpen, loadMore }: RecordsProps) {
  // Records loaded later belong to one first page, and go when that changes.
  const [added, setAdded] = useState<{
    to: typeof page;
    records: TableRecord[];
    next: string | null;
  }>();
  const more = added?.to === page ? added : { to: page, records: [], next: page.nextCursor };
  const load = useMutation({
    mutationFn: async (cursor: string) => {
      const result = await loadMore(cursor);
      if (result.kind !== 'records') throw new Error('These records are no longer available.');
      setAdded({
        to: page,
        records: [...more.records, ...result.page.records],
        next: result.page.nextCursor,
      });
    },
  });
  const records = [...page.records, ...more.records];
  const total = page.total ?? records.length;
  const isGrid = element.type === 'grid';
  const cell = cn(
    'truncate px-3',
    isGrid ? 'h-9 border-r border-b last:border-r-0' : 'h-11 border-b',
  );

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        heightClasses[element.height],
        isGrid && 'overflow-hidden rounded-xl border bg-card',
      )}
    >
      {heading && <div className={cn(isGrid ? 'border-b px-4 py-3' : 'px-3 pb-2')}>{heading}</div>}
      <div className={cn('min-h-0 flex-1 overflow-auto', isGrid && 'bg-muted/60')}>
        <table className="w-max min-w-full table-fixed border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10">
            <tr>
              {isGrid && <th className={cn(cell, 'w-11 bg-muted')} aria-label="Row" />}
              {fields.map((field) => (
                <th
                  key={field.id}
                  scope="col"
                  style={{ width: field.width }}
                  className={cn(
                    cell,
                    'text-left font-medium',
                    isGrid ? 'bg-muted' : 'h-9 bg-background text-xs text-muted-foreground',
                    valueTypeOf(field) === 'NUMBER' && 'text-right',
                  )}
                >
                  <span className="inline-flex max-w-full items-center gap-2">
                    {isGrid && <FieldIcon field={field} />}
                    <span className="truncate">{field.name}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {records.map((record, index) => (
              <tr key={record.id} className="relative bg-card hover:bg-muted">
                {isGrid && (
                  <td
                    className={cn(cell, 'text-center text-xs text-muted-foreground tabular-nums')}
                  >
                    {index + 1}
                  </td>
                )}
                {fields.map((field, column) => (
                  <td
                    key={field.id}
                    className={cn(
                      cell,
                      valueTypeOf(field) === 'NUMBER' && 'text-right tabular-nums',
                    )}
                  >
                    {column === 0 && onOpen && (
                      <button
                        type="button"
                        aria-label={`Open ${showCell(field, record.values[field.id] ?? null) || 'record'}`}
                        className="absolute inset-0 cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                        onClick={() => onOpen({ editIn: element.editIn, fields, records, index })}
                      />
                    )}
                    <CellContent field={field} value={record.values[field.id] ?? null} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {records.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">No records to show.</p>
        )}
        {more.next && (
          <div className="sticky left-0 flex w-fit items-center gap-3 p-2">
            <Button
              variant="outline"
              size="sm"
              disabled={load.isPending}
              onClick={() => load.mutate(more.next!)}
            >
              {load.isPending ? 'Loading…' : 'Show more'}
            </Button>
            {load.error && (
              <p role="alert" className="text-sm text-destructive">
                {load.error.message}
              </p>
            )}
          </div>
        )}
      </div>
      <p className={cn('px-3 py-2 text-xs text-muted-foreground', isGrid && 'border-t bg-card')}>
        {total === 1 ? '1 record' : `${total.toLocaleString()} records`}
      </p>
    </div>
  );
}
