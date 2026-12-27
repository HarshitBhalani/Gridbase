import {
  DEFAULT_RATING,
  numberOptionsOf,
  showCell,
  valueTypeOf,
  type CellValue,
  type Field,
  type Reference,
  type TableRecord,
} from '@gridbase/shared';
import { Check, Maximize2 } from 'lucide-react';
import { memo, type CSSProperties } from 'react';
import { FileChips, filesOf } from '@/components/records/files';
import {
  ChoiceChip,
  Chips,
  OpenAddress,
  outside,
  Person,
  RecordName,
  Stars,
} from '@/components/records/values';
import { safeAddress } from '@/lib/addresses';
import { formatNumber } from '@/lib/format';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';

/** Of the header, and of short rows. */
export const ROW_HEIGHT = 36;
export const GROUP_HEIGHT = 44;
export const GUTTER_WIDTH = 56;

interface GridRowProps {
  record: TableRecord;
  index: number;
  fields: Field[];
  /** Selected columns, or -1 when the row is not part of the selection. */
  selectedFrom: number;
  selectedTo: number;
  activeCol: number;
  top: number;
  height: number;
  /** Colour class of the mark in front of the row. */
  bar: string | undefined;
  canEdit: boolean;
}

/** Numbers are easier to compare with their ends below each other. */
export const isRightAligned = (field: Field) =>
  valueTypeOf(field) === 'NUMBER' && numberOptionsOf(field).format !== 'rating';

/** Memoised, so moving the selection only redraws the rows it touches. */
export const GridRow = memo(function GridRow({
  record,
  index,
  fields,
  selectedFrom,
  selectedTo,
  activeCol,
  top,
  height,
  bar,
  canEdit,
}: GridRowProps) {
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      className="group/row absolute left-0 flex border-b bg-background hover:bg-muted"
      style={{ height, transform: `translateY(${top}px)` }}
    >
      <div
        role="rowheader"
        data-row={index}
        data-col={-1}
        className={cn(
          'sticky left-0 z-10 grid shrink-0 cursor-pointer place-items-center border-r bg-background text-xs text-muted-foreground tabular-nums group-hover/row:bg-muted',
          selectedFrom >= 0 && 'bg-muted font-medium text-foreground',
        )}
        style={{ width: GUTTER_WIDTH }}
      >
        {bar && <span className={cn('absolute inset-y-1 left-1 w-1 rounded-full', bar)} />}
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
            'relative flex shrink-0 border-r px-3 text-sm',
            height > ROW_HEIGHT ? 'items-start py-2' : 'items-center whitespace-pre',
            isRightAligned(field) && 'justify-end tabular-nums',
            col >= selectedFrom && col <= selectedTo && 'bg-blue-500/10',
            col === activeCol && 'outline-2 -outline-offset-2 outline-blue-600',
          )}
          style={{ width: field.width }}
        >
          <CellContent
            field={field}
            value={record.values[field.id] ?? null}
            lines={Math.floor(height / 24)}
            canToggle={canEdit}
            // The keyboard gets to links in the opened record.
            tabIndex={-1}
          />
          {col === 0 && (
            <button
              type="button"
              // The keyboard has the space key for this.
              tabIndex={-1}
              data-open-record
              aria-label={`Open record ${index + 1}`}
              title="Open record (Space)"
              className="absolute top-1.5 right-1.5 grid size-6 cursor-pointer place-items-center rounded-md border bg-background text-muted-foreground group-hover/row:opacity-100 hover:text-foreground pointer-fine:opacity-0"
            >
              <Maximize2 className="size-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
});

interface CellContentProps {
  field: Field;
  value: CellValue;
  /** How many lines of text fit. */
  lines?: number;
  /** Whether a click on a checkbox changes it. */
  canToggle?: boolean;
  /** Of the links in the cell. */
  tabIndex?: number;
}

export function CellContent({
  field,
  value,
  lines = 1,
  canToggle = false,
  tabIndex,
}: CellContentProps) {
  const type = valueTypeOf(field);
  if (type === 'CHECKBOX') {
    const checked = value === true;
    const toggles = canToggle && field.type === 'CHECKBOX';
    return (
      <span
        data-toggle={toggles || undefined}
        role="img"
        aria-label={checked ? 'Checked' : 'Not checked'}
        className={cn(
          'grid size-4 place-items-center rounded border border-foreground/40',
          toggles && 'cursor-pointer',
          checked && 'border-blue-600 bg-blue-600 text-white',
        )}
      >
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
    );
  }
  if (value === null) return null;
  switch (type) {
    case 'SELECT':
    case 'MULTISELECT': {
      const chosen = [value as string | string[]].flat().flatMap((id) => {
        const index = field.choices.findIndex((choice) => choice.id === id);
        const choice = field.choices[index];
        return choice ? { ...choice, tint: tintAt(index) } : [];
      });
      if (type === 'SELECT') return chosen[0] ? <ChoiceChip {...chosen[0]} /> : null;
      return (
        <Chips
          items={chosen}
          lines={lines}
          draw={({ id, name, tint }) => <ChoiceChip key={id} name={name} tint={tint} />}
        />
      );
    }
    case 'REFERENCE':
      return Array.isArray(value) ? (
        <Chips
          items={value as Reference[]}
          lines={lines}
          draw={({ id, name }) => <RecordName key={id} name={name} />}
        />
      ) : (
        <Person person={value as Reference} />
      );
    case 'FILES':
      return <FileChips files={filesOf(value)} />;
    case 'BUTTON': {
      const href = safeAddress(String(value as string));
      return (
        href && (
          <a
            {...outside}
            href={href}
            tabIndex={tabIndex}
            className="relative inline-block h-6 max-w-full truncate rounded-md border bg-background px-2 align-middle text-xs leading-5.5 font-medium outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {field.options.label}
          </a>
        )
      );
    }
  }

  const options = numberOptionsOf(field);
  if (typeof value === 'number' && options.format === 'rating') {
    const { max = DEFAULT_RATING } = options;
    // An average of ratings can lie between two stars.
    return Number.isInteger(value) && value >= 0 && value <= max ? (
      <Stars value={value} max={max} />
    ) : (
      <span className="truncate">{formatNumber(value)}</span>
    );
  }
  const text = showCell(field, value);
  const shown =
    lines === 1 ? (
      <span className="truncate">{text}</span>
    ) : (
      <span
        className="line-clamp-(--lines) wrap-anywhere whitespace-pre-wrap"
        style={{ '--lines': lines } as CSSProperties}
      >
        {text}
      </span>
    );
  // Only texts can be addresses. The formats of numbers mean something else.
  if (field.type !== 'TEXT' || !options.format || options.format === 'barcode') return shown;
  return (
    <span className="flex max-w-full min-w-0 items-center gap-1">
      {shown}
      <OpenAddress format={options.format} text={text} tabIndex={tabIndex} />
    </span>
  );
}
