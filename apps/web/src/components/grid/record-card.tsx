import { showCell, type Field, type TableRecord } from '@gridbase/shared';
import type { DragEvent, KeyboardEvent } from 'react';
import { barAt, tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';
import { FieldIcon } from './field-icon';
import { CellContent } from './grid-row';

interface RecordProps {
  record: TableRecord;
  /** The first field says what the record is. */
  fields: Field[];
  /** The SELECT field that records get their colour from. */
  colorField: Field | undefined;
  canDrag: boolean;
  dragged: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}

const colorOf = ({ values }: TableRecord, field: Field | undefined) =>
  field ? field.choices.findIndex(({ id }) => id === values[field.id]) : -1;

const nameOf = (record: TableRecord, [first]: Field[]) =>
  (first && showCell(first, record.values[first.id] ?? null)) || 'Unnamed record';

/** Not a button element, which some browsers do not let people drag. */
function handles(name: string, { canDrag, onOpen, onDragStart, onDragEnd }: RecordProps) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': `Open ${name}`,
    draggable: canDrag,
    onClick: onOpen,
    onKeyDown: (event: KeyboardEvent) => {
      // Links inside have keys of their own.
      if (event.target !== event.currentTarget) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onOpen();
    },
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', name);
      onDragStart();
    },
    onDragEnd,
  };
}

/** A record in a kanban view, with its fields that are not empty. */
export function RecordCard(props: RecordProps) {
  const { record, fields, colorField, dragged } = props;
  const name = nameOf(record, fields);
  const color = colorOf(record, colorField);
  const filled = fields.slice(1).filter(({ id }) => {
    const value = record.values[id];
    return value !== null && value !== undefined && value !== '' && value !== false;
  });
  return (
    <div
      {...handles(name, props)}
      className={cn(
        'relative flex shrink-0 cursor-pointer flex-col gap-2 overflow-hidden rounded-lg border bg-card p-3 text-sm shadow-xs outline-none hover:border-foreground/25 focus-visible:ring-3 focus-visible:ring-ring/50',
        color >= 0 && 'pl-4',
        dragged && 'opacity-50',
      )}
    >
      {color >= 0 && <span className={cn('absolute inset-y-0 left-0 w-1', barAt(color))} />}
      <p className="line-clamp-3 font-medium wrap-anywhere">{name}</p>
      {filled.map((field) => (
        <div
          key={field.id}
          title={field.name}
          className="flex min-w-0 items-center gap-2 text-[0.8rem] text-foreground/80"
        >
          <FieldIcon field={field} />
          <CellContent field={field} value={record.values[field.id] ?? null} lines={2} />
        </div>
      ))}
    </div>
  );
}

/** A record in a calendar: only its name. */
export function RecordChip(props: RecordProps) {
  const { record, fields, colorField, dragged } = props;
  const name = nameOf(record, fields);
  const color = colorOf(record, colorField);
  return (
    <div
      {...handles(name, props)}
      title={name}
      className={cn(
        'shrink-0 cursor-pointer truncate rounded-md px-2 py-0.5 text-xs/4.5 font-medium outline-none hover:brightness-95 focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:brightness-110',
        color >= 0 ? tintAt(color) : 'bg-muted text-foreground',
        dragged && 'opacity-50',
      )}
    >
      {name}
    </div>
  );
}
