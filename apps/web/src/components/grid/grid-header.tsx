import {
  can,
  canSort,
  MAX_FIELD_WIDTH,
  MIN_FIELD_WIDTH,
  type Field,
  type FieldType,
} from '@gridbase/shared';
import { ArrowDown, ArrowUp, Plus, TriangleAlert } from 'lucide-react';
import { useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FieldIcon } from './field-icon';
import { FieldDialog } from './field-dialog';
import { GUTTER_WIDTH, ROW_HEIGHT } from './grid-row';
import type { useFields } from './use-fields';
import type { Sort } from './view';

export const ADD_FIELD_WIDTH = 48;

interface GridHeaderProps {
  fields: Field[];
  actions: ReturnType<typeof useFields>;
  sort: Sort[];
  onSort: (sort: Sort) => void;
  onGroup: (field: Field) => void;
  onHide: (field: Field) => void;
  /** Opens the dialog in which AI fills in a field. */
  onFill: (field: Field) => void;
  onSelectAll: () => void;
  /** Shows a width while the edge of a column is being dragged. */
  onResizePreview: (preview: { id: string; width: number } | undefined) => void;
}

const AI_FILLS: FieldType[] = [
  'TEXT',
  'NUMBER',
  'DATE',
  'DATETIME',
  'CHECKBOX',
  'SELECT',
  'MULTISELECT',
];

const ariaSort = { asc: 'ascending', desc: 'descending', none: undefined } as const;

const limitWidth = (width: number) =>
  Math.round(Math.max(MIN_FIELD_WIDTH, Math.min(width, MAX_FIELD_WIDTH)));

export function GridHeader({
  fields,
  actions,
  sort,
  onSort,
  onGroup,
  onHide,
  onFill,
  onSelectAll,
  onResizePreview,
}: GridHeaderProps) {
  const { role } = actions.table;
  const canBuild = can(role, 'build');
  const directions = new Map(sort.map(({ fieldId, direction }) => [fieldId, direction]));
  const [adding, setAdding] = useState(false);
  const [dragged, setDragged] = useState<string>();
  /** The dragged field would be placed before this position. */
  const [dropAt, setDropAt] = useState<number>();

  function onDragOver(event: DragEvent<HTMLElement>, index: number) {
    if (!dragged) return;
    event.preventDefault();
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setDropAt(event.clientX < left + width / 2 ? index : index + 1);
  }

  function endDrag() {
    setDragged(undefined);
    setDropAt(undefined);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const from = fields.findIndex((field) => field.id === dragged);
    if (from >= 0 && dropAt !== undefined) {
      const to = dropAt > from ? dropAt - 1 : dropAt;
      if (to !== from) void actions.move(fields[from]!, to);
    }
    endDrag();
  }

  return (
    <div
      role="row"
      aria-rowindex={1}
      className="sticky top-0 z-30 flex border-b bg-muted text-sm font-medium"
      style={{ height: ROW_HEIGHT }}
      onDrop={onDrop}
    >
      <div
        role="columnheader"
        aria-label="Row number"
        className="sticky left-0 z-10 grid shrink-0 place-items-center border-r bg-muted"
        style={{ width: GUTTER_WIDTH }}
      >
        <button
          type="button"
          aria-label="Select all records"
          title="Select all records"
          className="size-4 cursor-pointer rounded border border-foreground/40 bg-background outline-none hover:border-blue-600 focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={onSelectAll}
        />
      </div>
      {fields.map((field, index) => (
        <div
          key={field.id}
          role="columnheader"
          aria-label={field.name}
          aria-colindex={index + 2}
          aria-sort={ariaSort[directions.get(field.id) ?? 'none']}
          className={cn(
            'relative flex shrink-0 items-center border-r pl-3',
            field.id === dragged && 'opacity-50',
          )}
          style={{ width: field.width }}
          onDragOver={(event) => onDragOver(event, index)}
        >
          {(dropAt === index || (dropAt === fields.length && index === dropAt - 1)) && (
            <span
              className={cn(
                'absolute inset-y-0 z-10 w-0.5 bg-blue-600',
                dropAt === index ? '-left-px' : '-right-px',
              )}
            />
          )}
          <FieldIcon field={field} />
          <span
            draggable={canBuild}
            className={cn('ml-2 min-w-0 flex-1 truncate py-2', canBuild && 'cursor-grab')}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              // Firefox only starts a drag that carries data.
              event.dataTransfer.setData('text/plain', field.name);
              setDragged(field.id);
            }}
            onDragEnd={endDrag}
          >
            {field.name}
          </span>
          {field.result?.problem && <Problem text={field.result.problem} />}
          {directions.has(field.id) &&
            (directions.get(field.id) === 'asc' ? (
              <ArrowUp className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" />
            ))}
          <ItemMenu
            kind="field"
            name={field.name}
            canChange={canBuild}
            deleteWarning={`Its values disappear from every record${
              field.type === 'LINK'
                ? ', together with the field on the other side of the links'
                : ''
            }.`}
            editDialog={(open, onOpenChange) => (
              <FieldDialog
                open={open}
                onOpenChange={onOpenChange}
                table={actions.table}
                field={field}
                onSubmit={(value) => actions.update(field, value)}
              />
            )}
            actions={[
              ...(can(role, 'edit') && AI_FILLS.includes(field.type)
                ? [{ label: 'Fill in with AI', onSelect: () => onFill(field) }]
                : []),
              ...(canSort(field)
                ? [
                    {
                      label: 'Sort ascending',
                      onSelect: () => onSort({ fieldId: field.id, direction: 'asc' }),
                    },
                    {
                      label: 'Sort descending',
                      onSelect: () => onSort({ fieldId: field.id, direction: 'desc' }),
                    },
                    { label: 'Group by this field', onSelect: () => onGroup(field) },
                  ]
                : []),
              { label: 'Hide field', disabled: index === 0, onSelect: () => onHide(field) },
              ...(canBuild
                ? [
                    {
                      label: 'Move left',
                      disabled: index === 0,
                      onSelect: () => void actions.move(field, index - 1),
                    },
                    {
                      label: 'Move right',
                      disabled: index === fields.length - 1,
                      onSelect: () => void actions.move(field, index + 1),
                    },
                  ]
                : []),
            ]}
            onDelete={() => actions.remove(field)}
          />
          {canBuild && (
            <ResizeHandle
              field={field}
              onPreview={(width) => onResizePreview(width ? { id: field.id, width } : undefined)}
              onResize={(width) => void actions.resize(field, width)}
            />
          )}
        </div>
      ))}
      {canBuild && (
        <div
          role="columnheader"
          aria-label="Add a field"
          className="grid shrink-0 place-items-center"
          style={{ width: ADD_FIELD_WIDTH }}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New field"
            onClick={() => setAdding(true)}
          >
            <Plus />
          </Button>
        </div>
      )}
      <FieldDialog
        open={adding}
        onOpenChange={setAdding}
        table={actions.table}
        onSubmit={actions.create}
      />
    </div>
  );
}

/** Why the cells of a field are empty. */
function Problem({ text }: { text: string }) {
  return (
    <span role="img" aria-label={text} title={text} className="shrink-0">
      <TriangleAlert className="size-3.5 text-amber-600 dark:text-amber-400" />
    </span>
  );
}

function ResizeHandle({
  field,
  onPreview,
  onResize,
}: {
  field: Field;
  onPreview: (width: number | undefined) => void;
  onResize: (width: number) => void;
}) {
  const [start, setStart] = useState<{ x: number; width: number }>();
  const widthAt = (event: PointerEvent) => limitWidth(start!.width + event.clientX - start!.x);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setStart({ x: event.clientX, width: field.width });
  }

  function onPointerUp(event: PointerEvent) {
    if (!start) return;
    const width = widthAt(event);
    setStart(undefined);
    onPreview(undefined);
    if (width !== start.width) onResize(width);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: -20, ArrowRight: 20 }[event.key];
    if (!step) return;
    event.preventDefault();
    onResize(limitWidth(field.width + step));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${field.name}`}
      aria-valuenow={field.width}
      aria-valuemin={MIN_FIELD_WIDTH}
      aria-valuemax={MAX_FIELD_WIDTH}
      tabIndex={0}
      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-blue-600/40 focus-visible:bg-blue-600"
      onPointerDown={onPointerDown}
      onPointerMove={(event) => start && onPreview(widthAt(event))}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        setStart(undefined);
        onPreview(undefined);
      }}
      onKeyDown={onKeyDown}
    />
  );
}
