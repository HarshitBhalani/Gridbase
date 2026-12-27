import {
  canSort,
  MAX_SEARCH_LENGTH,
  ROW_HEIGHTS,
  type Field,
  type ViewLayout,
} from '@gridbase/shared';
import {
  ArrowUpDown,
  CalendarDays,
  EyeOff,
  ListFilter,
  PaintBucket,
  Rows3,
  SquareKanban,
  UnfoldVertical,
} from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { NativeSelect } from '@/components/ui/native-select';
import { FieldIcon } from './field-icon';
import { FilterEditor, SortEditor } from './filter-editor';
import { hasDates, toLayout, toView, type ViewDraft } from './view';

interface ViewControlsProps {
  tableId: string;
  fields: Field[];
  draft: ViewDraft;
  onChange: (draft: ViewDraft) => void;
  searchRef: Ref<HTMLInputElement>;
}

/** Search, filter, sort and layout. */
export function ViewControls({ tableId, fields, draft, onChange, searchRef }: ViewControlsProps) {
  const active = toView(draft, fields);

  const layout = toLayout(draft, fields);
  const hidden = layout.hidden ?? [];
  const setLayout = (change: ViewLayout) =>
    onChange({ ...draft, layout: { ...layout, ...change } });

  return (
    <>
      {layout.type === 'kanban' && (
        <Popover>
          <ControlButton icon={<SquareKanban />}>Columns</ControlButton>
          <PopoverContent aria-label="Columns" className="w-64">
            <label className="flex flex-col gap-1.5">
              One column for each choice of
              <FieldSelect
                fields={fields.filter(({ type }) => type === 'SELECT')}
                required
                value={layout.stackBy}
                onChange={(stackBy) => setLayout({ stackBy })}
              />
            </label>
          </PopoverContent>
        </Popover>
      )}
      {layout.type === 'calendar' && (
        <Popover>
          <ControlButton icon={<CalendarDays />}>Date</ControlButton>
          <PopoverContent aria-label="Date" className="w-64">
            <label className="flex flex-col gap-1.5">
              Show records by
              <FieldSelect
                fields={fields.filter(hasDates)}
                required
                value={layout.dateBy}
                onChange={(dateBy) => setLayout({ dateBy })}
              />
            </label>
          </PopoverContent>
        </Popover>
      )}
      {layout.type !== 'calendar' && (
        <Popover>
          <ControlButton icon={<EyeOff />} count={hidden.length}>
            Hide fields
          </ControlButton>
          <PopoverContent aria-label="Hide fields" className="w-64 gap-0.5">
            {fields.map((field, index) => (
              <label
                key={field.id}
                className="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-1.5 hover:bg-accent has-disabled:cursor-default has-disabled:opacity-60"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-blue-600"
                  // The first field says what a record is.
                  disabled={index === 0}
                  checked={!hidden.includes(field.id)}
                  onChange={(event) =>
                    setLayout({
                      hidden: event.target.checked
                        ? hidden.filter((id) => id !== field.id)
                        : [...hidden, field.id],
                    })
                  }
                />
                <FieldIcon field={field} />
                <span className="truncate">{field.name}</span>
              </label>
            ))}
          </PopoverContent>
        </Popover>
      )}

      <Popover>
        <ControlButton icon={<ListFilter />} count={active.filter?.conditions.length}>
          Filter
        </ControlButton>
        <PopoverContent aria-label="Filter">
          <FilterEditor
            tableId={tableId}
            fields={fields}
            filter={draft}
            onChange={(filter) => onChange({ ...draft, ...filter })}
          />
        </PopoverContent>
      </Popover>

      {layout.type !== 'calendar' && (
        <Popover>
          <ControlButton icon={<ArrowUpDown />} count={active.sort?.length}>
            Sort
          </ControlButton>
          <PopoverContent aria-label="Sort">
            <SortEditor
              fields={fields}
              sort={draft.sort}
              onChange={(sort) => onChange({ ...draft, sort })}
            />
          </PopoverContent>
        </Popover>
      )}

      {!layout.type && (
        <Popover>
          <ControlButton icon={<Rows3 />} count={layout.groupBy ? 1 : 0}>
            Group
          </ControlButton>
          <PopoverContent aria-label="Group" className="w-64">
            <label className="flex flex-col gap-1.5">
              Group records by
              <FieldSelect
                fields={fields.filter(canSort)}
                value={layout.groupBy}
                onChange={(groupBy) => setLayout({ groupBy })}
              />
            </label>
          </PopoverContent>
        </Popover>
      )}

      <Popover>
        <ControlButton icon={<PaintBucket />} count={layout.colorBy ? 1 : 0}>
          Color
        </ControlButton>
        <PopoverContent aria-label="Color" className="w-64">
          <label className="flex flex-col gap-1.5">
            Color records by
            <FieldSelect
              fields={fields.filter(({ type }) => type === 'SELECT')}
              value={layout.colorBy}
              onChange={(colorBy) => setLayout({ colorBy })}
            />
          </label>
          {!fields.some(({ type }) => type === 'SELECT') && (
            <p className="text-muted-foreground">Add a select field first.</p>
          )}
        </PopoverContent>
      </Popover>

      {!layout.type && (
        <Popover>
          <PopoverTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Row height" title="Row height" />
            }
          >
            <UnfoldVertical />
          </PopoverTrigger>
          <PopoverContent aria-label="Row height" className="w-40 gap-0.5">
            {ROW_HEIGHTS.map((height) => (
              <label
                key={height}
                className="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-1.5 capitalize hover:bg-accent"
              >
                <input
                  type="radio"
                  name="row-height"
                  className="size-4 accent-blue-600"
                  checked={(layout.rowHeight ?? 'short') === height}
                  onChange={() => setLayout({ rowHeight: height })}
                />
                {height}
              </label>
            ))}
          </PopoverContent>
        </Popover>
      )}

      <Input
        ref={searchRef}
        type="search"
        aria-label="Search records"
        placeholder="Search"
        maxLength={MAX_SEARCH_LENGTH}
        className="h-7 w-40"
        value={draft.search}
        onChange={(event) => onChange({ ...draft, search: event.target.value })}
      />
    </>
  );
}

export function FieldSelect({
  fields,
  value,
  required,
  onChange,
}: {
  fields: Field[];
  /** Leaves out the choice of no field. */
  required?: boolean;
  value: string | undefined;
  onChange: (fieldId: string | undefined) => void;
}) {
  return (
    <NativeSelect
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      {!(required && value) && <option value="">None</option>}
      {fields.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );
}

export function ControlButton({
  icon,
  count = 0,
  children,
}: {
  icon: ReactNode;
  count?: number;
  children: string;
}) {
  return (
    <PopoverTrigger render={<Button variant={count > 0 ? 'secondary' : 'ghost'} size="sm" />}>
      {icon}
      {children}
      {count > 0 && ` (${count})`}
    </PopoverTrigger>
  );
}
