import type { Field, TableRecord } from '@gridbase/shared';
import { Plus } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';
import {
  addAndOpen,
  NotAllRecords,
  OpenedRecord,
  useAllRecords,
  ViewFooter,
  type OpenView,
} from './open-view';
import { MissingField } from './missing-field';
import { RecordCard } from './record-card';

/** More cards of a column are only drawn when asked for. */
const CARDS = 50;
const START = ['To do', 'In progress', 'Done'];

/** One column for each choice of a field, with the records as cards to drag between them. */
export function KanbanView({ view }: { view: OpenView }) {
  const field = view.table.fields.find(({ id }) => id === view.layout.stackBy);
  if (field) return <Board key={field.id} view={view} field={field} />;
  return (
    <MissingField
      view={view}
      text="A kanban view needs a select field. Each of its choices becomes a column."
      field={{ name: 'Status', type: 'SELECT', choices: START.map((name) => ({ name })) }}
    />
  );
}

function Board({ view, field }: { view: OpenView; field: Field }) {
  const { table, records, layout, editor, can } = view;
  useAllRecords(view);
  const [dragged, setDragged] = useState<TableRecord>();
  /** The column that the dragged record is over. Null for records without a choice. */
  const [over, setOver] = useState<string | null>();

  const columns = useMemo(() => {
    const known = new Set(field.choices.map(({ id }) => id));
    const byChoice = Map.groupBy(records, ({ values }) => {
      const value = values[field.id];
      return typeof value === 'string' && known.has(value) ? value : null;
    });
    return [...field.choices, { id: null, name: `No ${field.name}` }].map((choice) => ({
      ...choice,
      records: byChoice.get(choice.id) ?? [],
    }));
  }, [field, records]);
  const shown = table.fields.filter(({ id }) => id !== field.id && !layout.hidden?.includes(id));
  const colorField = table.fields.find(({ id }) => id === layout.colorBy);

  function endDrag() {
    setDragged(undefined);
    setOver(undefined);
  }
  function drop(choice: string | null) {
    if (dragged) {
      const before = dragged.values[field.id] ?? null;
      const change = { id: dragged.id, fieldId: field.id, before, after: choice };
      if (before !== choice) void editor.apply({ changes: [change] });
    }
    endDrag();
  }

  return (
    <>
      <NotAllRecords {...view} />
      <div
        role="list"
        aria-label={table.name}
        className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto p-3"
      >
        {columns.map(({ id, name, records: cards }, index) => (
          <section
            key={id}
            role="listitem"
            aria-label={name}
            className={cn(
              'flex max-h-full w-72 shrink-0 flex-col rounded-xl bg-muted/60',
              dragged && over === id && 'outline-2 outline-blue-600',
            )}
            onDragOver={(event) => {
              if (!dragged) return;
              event.preventDefault();
              if (over !== id) setOver(id);
            }}
            onDrop={(event) => {
              event.preventDefault();
              drop(id);
            }}
          >
            <h2 className="flex items-center gap-2 px-3 pt-3 pb-2 text-sm">
              <span
                className={cn(
                  'truncate rounded-full px-2.5 py-0.5 text-[0.8rem] font-medium',
                  id === null ? 'bg-foreground/10' : tintAt(index),
                )}
              >
                {name}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {cards.length.toLocaleString()}
              </span>
            </h2>
            <Cards
              cards={cards}
              draw={(record) => (
                <RecordCard
                  key={record.id}
                  record={record}
                  fields={shown}
                  colorField={colorField}
                  canDrag={can.edit}
                  dragged={record.id === dragged?.id}
                  onOpen={() => view.setOpenedId(record.id)}
                  onDragStart={() => setDragged(record)}
                  onDragEnd={endDrag}
                />
              )}
            />
            {can.edit && (
              <Button
                variant="ghost"
                className="m-2 justify-start text-muted-foreground"
                aria-label={`Add a record to ${name}`}
                onClick={() => void addAndOpen(view, id === null ? {} : { [field.id]: id })}
              >
                <Plus />
                Add record
              </Button>
            )}
          </section>
        ))}
      </div>
      <ViewFooter view={view} />
      <OpenedRecord view={view} records={columns.flatMap((column) => column.records)} />
    </>
  );
}

interface CardsProps {
  cards: TableRecord[];
  draw: (record: TableRecord) => ReactNode;
}

function Cards({ cards, draw }: CardsProps) {
  const [limit, setLimit] = useState(CARDS);
  if (cards.length === 0) return null;
  return (
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-2 py-1">
      {cards.slice(0, limit).map(draw)}
      {cards.length > limit && (
        <Button variant="outline" size="sm" onClick={() => setLimit(limit + CARDS)}>
          Show more
        </Button>
      )}
    </div>
  );
}
