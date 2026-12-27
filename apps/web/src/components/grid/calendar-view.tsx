import {
  isComputed,
  parseCell,
  timeText,
  valueTypeOf,
  type Field,
  type TableRecord,
} from '@gridbase/shared';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { addMonths, formatDay, today } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { MissingField } from './missing-field';
import {
  addAndOpen,
  NotAllRecords,
  OpenedRecord,
  useAllRecords,
  ViewFooter,
  type OpenView,
} from './open-view';
import { RecordChip } from './record-card';

/** How many records of a day fit. The others are one click away. */
const PER_DAY = 3;

interface CalendarViewProps {
  view: OpenView;
  /** Like 2026-12 */
  month: string;
  /** All days on the page, which include some of the months around it. */
  days: string[];
  onMonth: (month: string) => void;
}

/** The records of a month, each on the day of its date, to drag to other days. */
export function CalendarView({ view, ...props }: CalendarViewProps) {
  const field = view.table.fields.find(({ id }) => id === view.layout.dateBy);
  if (field) return <Month view={view} field={field} {...props} />;
  return (
    <MissingField
      view={view}
      text="A calendar needs a date field, which says on which day a record belongs."
      field={{ name: 'Date', type: 'DATE', choices: [] }}
    />
  );
}

function Month({ view, field, month, days, onMonth }: CalendarViewProps & { field: Field }) {
  const { table, records, layout, editor, can } = view;
  useAllRecords(view);
  const [dragged, setDragged] = useState<TableRecord>();
  const [over, setOver] = useState<string>();
  const hasTime = valueTypeOf(field) === 'DATETIME';
  const canChange = can.edit && !isComputed(field.type);
  const byDay = useMemo(
    () =>
      Map.groupBy(records, ({ values }) => {
        const value = values[field.id];
        // A moment belongs to the day that it is on where the user is.
        return hasTime && typeof value === 'string' ? timeText(value).slice(0, 10) : value;
      }),
    [field, hasTime, records],
  );
  const placed = days.flatMap((day) => byDay.get(day) ?? []);
  const colorField = table.fields.find(({ id }) => id === layout.colorBy);
  const now = today();

  function endDrag() {
    setDragged(undefined);
    setOver(undefined);
  }
  /** With a time, the day begins at midnight. */
  const dayValue = (day: string) => (hasTime ? parseCell(field, day) : day);
  function drop(day: string) {
    if (dragged) {
      const before = dragged.values[field.id] ?? null;
      const [oldDay, time] =
        hasTime && typeof before === 'string' ? timeText(before, true).split(' ') : [before];
      // The time of day stays the same.
      const after = time ? parseCell(field, `${day} ${time}`) : dayValue(day);
      if (oldDay !== day && after !== undefined) {
        void editor.apply({ changes: [{ id: dragged.id, fieldId: field.id, before, after }] });
      }
    }
    endDrag();
  }
  const chip = (record: TableRecord) => (
    <RecordChip
      key={record.id}
      record={record}
      fields={table.fields}
      colorField={colorField}
      canDrag={canChange}
      dragged={record.id === dragged?.id}
      onOpen={() => view.setOpenedId(record.id)}
      onDragStart={() => setDragged(record)}
      onDragEnd={endDrag}
    />
  );

  return (
    <>
      <div className="flex items-center gap-1 px-3 py-2">
        <h2 aria-live="polite" className="mr-2 min-w-40 text-lg font-semibold tracking-tight">
          {formatDay(`${month}-01`, { month: 'long', year: 'numeric' })}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous month"
          onClick={() => onMonth(addMonths(month, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next month"
          onClick={() => onMonth(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
        <Button variant="outline" size="sm" onClick={() => onMonth(now.slice(0, 7))}>
          Today
        </Button>
      </div>
      <NotAllRecords {...view} />
      <div className="min-h-0 flex-1 overflow-auto border-t">
        <div className="flex min-h-full min-w-176 flex-col">
          <div aria-hidden className="grid grid-cols-7 border-b bg-muted text-xs font-medium">
            {days.slice(0, 7).map((day) => (
              <p key={day} className="border-r px-2 py-1.5 text-muted-foreground last:border-r-0">
                {formatDay(day, { weekday: 'short' })}
              </p>
            ))}
          </div>
          <div className="grid flex-1 auto-rows-fr grid-cols-7">
            {days.map((day) => {
              const items = byDay.get(day) ?? [];
              const label = formatDay(day, { dateStyle: 'full' });
              return (
                <div
                  key={day}
                  role="group"
                  aria-label={label}
                  className={cn(
                    'group/day flex min-h-27 min-w-0 flex-col gap-1 border-r border-b p-1.5 nth-[7n]:border-r-0',
                    !day.startsWith(month) && 'bg-muted/50 text-muted-foreground',
                    dragged && over === day && 'bg-blue-500/10',
                  )}
                  onDragOver={(event) => {
                    if (!dragged) return;
                    event.preventDefault();
                    if (over !== day) setOver(day);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    drop(day);
                  }}
                >
                  <div className="flex h-6 items-center justify-between">
                    <span
                      className={cn(
                        'grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums',
                        day === now && 'bg-blue-600 font-semibold text-white',
                      )}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {canChange && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Add a record on ${label}`}
                        className="size-6 text-muted-foreground group-hover/day:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0"
                        onClick={() => void addAndOpen(view, { [field.id]: dayValue(day) ?? day })}
                      >
                        <Plus />
                      </Button>
                    )}
                  </div>
                  {items.slice(0, items.length > PER_DAY ? PER_DAY - 1 : PER_DAY).map(chip)}
                  {items.length > PER_DAY && (
                    <Popover>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="ghost"
                            className="h-5.5 justify-start px-2 text-xs text-muted-foreground"
                          />
                        }
                      >
                        {items.length - PER_DAY + 1} more
                      </PopoverTrigger>
                      <PopoverContent aria-label={label} className="max-h-80 w-64 gap-1.5">
                        <p className="font-medium">{label}</p>
                        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
                          {items.map(chip)}
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* The server also finds those of the days around, because it does not know the time zone. */}
      <ViewFooter view={view.query.hasNextPage ? view : { ...view, total: placed.length }} />
      <OpenedRecord view={view} records={placed} />
    </>
  );
}
