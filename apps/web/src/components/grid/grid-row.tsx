import { formatCell, type Field, type TableRecord } from '@gridbase/shared';
import { Check } from 'lucide-react';
import { memo } from 'react';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';

export const ROW_HEIGHT = 36;
export const GUTTER_WIDTH = 56;

interface GridRowProps {
  record: TableRecord;
  index: number;
  fields: Field[];
  /** Selected columns, or -1 when the row is not part of the selection. */
  selectedFrom: number;
  selectedTo: number;
  activeCol: number;
}

/** Memoised, so moving the selection only redraws the rows it touches. */
export const GridRow = memo(function GridRow({
  record,
  index,
  fields,
  selectedFrom,
  selectedTo,
  activeCol,
}: GridRowProps) {
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      className="absolute left-0 flex border-b bg-background"
      style={{ height: ROW_HEIGHT, transform: `translateY(${index * ROW_HEIGHT}px)` }}
    >
      <div
        role="rowheader"
        data-row={index}
        data-col={-1}
        className={cn(
          'sticky left-0 z-10 grid shrink-0 cursor-pointer place-items-center border-r bg-background text-xs text-muted-foreground tabular-nums',
          selectedFrom >= 0 && 'bg-muted font-medium text-foreground',
        )}
        style={{ width: GUTTER_WIDTH }}
      >
        {index + 1}
      </div>
      {fields.map((field, col) => (
        <div
          key={field.id}
          role="gridcell"
          aria-colindex={col + 2}
          aria-selected={col >= selectedFrom && col <= selectedTo}
          data-row={index}
          data-col={col}
          className={cn(
            'flex shrink-0 items-center border-r px-3 text-sm whitespace-pre',
            field.type === 'NUMBER' && 'justify-end tabular-nums',
            col >= selectedFrom && col <= selectedTo && 'bg-blue-500/10',
            col === activeCol && 'outline-2 -outline-offset-2 outline-blue-600',
          )}
          style={{ width: field.width }}
        >
          <CellContent field={field} record={record} />
        </div>
      ))}
    </div>
  );
});

function CellContent({ field, record }: { field: Field; record: TableRecord }) {
  const value = record.values[field.id] ?? null;
  if (field.type === 'CHECKBOX') {
    return (
      <span
        data-toggle
        role="img"
        aria-label={value === true ? 'Checked' : 'Not checked'}
        className={cn(
          'grid size-4 cursor-pointer place-items-center rounded border border-foreground/40',
          value === true && 'border-blue-600 bg-blue-600 text-white',
        )}
      >
        {value === true && <Check className="size-3" strokeWidth={3} />}
      </span>
    );
  }
  const text = formatCell(field, value);
  if (field.type === 'SELECT') {
    const choice = field.choices.findIndex(({ id }) => id === value);
    return (
      text && (
        <span className={cn('truncate rounded-full px-2.5 py-0.5 text-[0.8rem]', tintAt(choice))}>
          {text}
        </span>
      )
    );
  }
  return <span className="truncate">{text}</span>;
}
