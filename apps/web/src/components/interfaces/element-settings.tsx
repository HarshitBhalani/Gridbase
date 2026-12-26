import {
  canSort,
  ELEMENT_HEIGHTS,
  ELEMENT_WIDTHS,
  CHART_SHAPES,
  DATE_INTERVALS,
  MAX_PAGE_TEXT,
  NAME_MAX_LENGTH,
  type Calculation,
  type DateInterval,
  type ElementHeight,
  type ElementWidth,
  type Field,
  type PageElement,
  type TableSummary,
} from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Copy, Trash2, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { FilterEditor, SortEditor } from '@/components/grid/filter-editor';
import { toFilter, toFilterDraft, type Filter } from '@/components/grid/view';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { api } from '@/lib/api';
import {
  calculationNames,
  calculationsFor,
  elementNames,
  intervalNames,
  newElement,
  shapeNames,
  widthNames,
} from './elements';

type Source = Exclude<PageElement, { type: 'text' }>;

interface ElementSettingsProps {
  element: PageElement;
  tables: TableSummary[];
  /** Changes of one group are undone together. */
  onChange: (element: PageElement, group?: string) => void;
  /** Undefined at the start or end of the page. */
  onMoveBack?: () => void;
  onMoveOn?: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onClose: () => void;
}

export function ElementSettings({ element, onChange, ...props }: ElementSettingsProps) {
  const { tables, onMoveBack, onMoveOn, onDuplicate, onRemove, onClose } = props;
  const action = (label: string, icon: ReactNode, onClick: (() => void) | undefined) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      disabled={!onClick}
      onClick={onClick}
    >
      {icon}
    </Button>
  );
  return (
    <div className="flex flex-col gap-5 p-4 text-sm">
      <div className="flex items-center gap-0.5">
        <h2 className="flex-1 text-base font-semibold">{elementNames[element.type]}</h2>
        {action('Move back', <ArrowLeft />, onMoveBack)}
        {action('Move on', <ArrowRight />, onMoveOn)}
        {action('Duplicate', <Copy />, onDuplicate)}
        {action('Delete element', <Trash2 />, onRemove)}
        {action('Close settings', <X />, onClose)}
      </div>
      <Row label={element.type === 'text' ? 'Heading' : 'Title'}>
        {(id) => (
          <Input
            id={id}
            value={element.title}
            maxLength={NAME_MAX_LENGTH}
            onChange={(event) =>
              onChange({ ...element, title: event.target.value }, `${element.id} title`)
            }
          />
        )}
      </Row>
      {element.type === 'text' ? (
        <Row label="Text">
          {(id) => (
            <textarea
              id={id}
              value={element.text}
              maxLength={MAX_PAGE_TEXT}
              className="field-sizing-content max-h-80 min-h-24 w-full resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              onChange={(event) =>
                onChange({ ...element, text: event.target.value }, `${element.id} text`)
              }
            />
          )}
        </Row>
      ) : (
        <SourceSettings key={element.id} element={element} tables={tables} onChange={onChange} />
      )}
      <Choices
        label="Width"
        options={ELEMENT_WIDTHS}
        names={widthNames}
        value={element.width}
        onChange={(width: ElementWidth) => onChange({ ...element, width })}
      />
      {'height' in element && (
        <Choices
          label="Height"
          options={ELEMENT_HEIGHTS}
          names={heightNames}
          value={element.height}
          onChange={(height: ElementHeight) => onChange({ ...element, height })}
        />
      )}
    </div>
  );
}

const heightNames: Record<ElementHeight, string> = {
  short: 'Short',
  medium: 'Medium',
  tall: 'Tall',
};

interface SourceSettingsProps {
  element: Source;
  tables: TableSummary[];
  onChange: (element: PageElement) => void;
}

/** Which records an element shows, and how. */
function SourceSettings({ element, tables, onChange }: SourceSettingsProps) {
  const queryClient = useQueryClient();
  const { data: table } = useQuery(tableQuery(element.tableId));

  async function changeTable(tableId: string) {
    const { id, title, width } = element;
    // Nothing from the old table fits the new one.
    const fresh = newElement(element.type, await queryClient.fetchQuery(tableQuery(tableId)));
    const named = title === '' || title.includes(table?.name ?? '');
    onChange({ ...fresh, id, width, title: named ? fresh.title : title });
  }

  const known = tables.some(({ id }) => id === element.tableId);
  return (
    <>
      <Row label="Table">
        {(id) => (
          <NativeSelect
            id={id}
            value={known ? element.tableId : ''}
            onChange={(event) => void changeTable(event.target.value)}
          >
            {!known && <option value="">Choose…</option>}
            {tables.map((other) => (
              <option key={other.id} value={other.id}>
                {other.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Row>
      {table && known && (
        <>
          {element.type === 'chart' && (
            <ChartSettings element={element} fields={table.fields} onChange={onChange} />
          )}
          {(element.type === 'number' || element.type === 'chart') && (
            <CalculationSettings element={element} fields={table.fields} onChange={onChange} />
          )}
          {(element.type === 'grid' || element.type === 'list') && (
            <ShownFields element={element} fields={table.fields} onChange={onChange} />
          )}
          <Records element={element} fields={table.fields} onChange={onChange} />
        </>
      )}
    </>
  );
}

export const tableQuery = (id: string) => ({
  queryKey: ['table', id],
  queryFn: () => api.getTable(id),
});

interface FieldsProps<T extends Source> {
  element: T;
  fields: Field[];
  onChange: (element: PageElement) => void;
}

function ChartSettings({
  element,
  fields,
  onChange,
}: FieldsProps<Extract<Source, { type: 'chart' }>>) {
  const by = fields.find(({ id }) => id === element.groupBy);
  return (
    <>
      <Choices
        label="Shape"
        options={CHART_SHAPES}
        names={shapeNames}
        value={element.shape}
        onChange={(shape) => {
          const fits = calculationsFor(shape).includes(element.calculation);
          onChange({ ...element, shape, ...(!fits && { calculation: 'count' }) });
        }}
      />
      <Row label="Group by">
        {(id) => (
          <FieldChoice
            id={id}
            fields={fields.filter(({ type }) => canSort(type))}
            value={element.groupBy}
            onChange={(groupBy) => onChange({ ...element, groupBy })}
          />
        )}
      </Row>
      {by?.type === 'DATE' && (
        <>
          <Choices
            label="Group dates by"
            options={DATE_INTERVALS}
            names={intervalNames}
            value={element.interval}
            onChange={(interval: DateInterval) => onChange({ ...element, interval })}
          />
          <p className="-mt-3 text-xs text-muted-foreground">
            Records without a date are left out.
          </p>
        </>
      )}
    </>
  );
}

function CalculationSettings({
  element,
  fields,
  onChange,
}: FieldsProps<Extract<Source, { type: 'number' | 'chart' }>>) {
  const numbers = fields.filter(({ type }) => type === 'NUMBER');
  const { calculation, fieldId } = element;
  return (
    <>
      <Row label="Show">
        {(id) => (
          <NativeSelect
            id={id}
            value={calculation}
            onChange={(event) => {
              const next = event.target.value as Calculation;
              const field = next === 'count' ? undefined : (fieldId ?? numbers[0]?.id);
              onChange({ ...element, calculation: next, fieldId: field });
            }}
          >
            {calculationsFor(element.type === 'chart' ? element.shape : undefined).map((name) => (
              <option key={name} value={name} disabled={name !== 'count' && numbers.length === 0}>
                {calculationNames[name]}
              </option>
            ))}
          </NativeSelect>
        )}
      </Row>
      {calculation !== 'count' && (
        <Row label="Of the field">
          {(id) => (
            <FieldChoice
              id={id}
              fields={numbers}
              value={fieldId}
              onChange={(next) => onChange({ ...element, fieldId: next })}
            />
          )}
        </Row>
      )}
    </>
  );
}

function ShownFields({
  element,
  fields,
  onChange,
}: FieldsProps<Extract<Source, { type: 'grid' | 'list' }>>) {
  return (
    <>
      <fieldset className="flex flex-col gap-0.5">
        <legend className="mb-1.5 font-medium">Fields</legend>
        <div className="flex max-h-56 flex-col overflow-y-auto rounded-lg border p-1">
          {fields.map((field) => (
            <label
              key={field.id}
              className="flex h-8 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-1.5 hover:bg-accent"
            >
              <input
                type="checkbox"
                className="size-4 accent-blue-600"
                checked={element.fields.includes(field.id)}
                onChange={(event) => {
                  const shown = new Set(element.fields);
                  if (event.target.checked) shown.add(field.id);
                  else shown.delete(field.id);
                  // In the order of the table.
                  const next = fields.map(({ id }) => id).filter((id) => shown.has(id));
                  onChange({ ...element, fields: next });
                }}
              />
              <FieldIcon type={field.type} />
              <span className="truncate">{field.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-blue-600"
          checked={element.editable}
          onChange={(event) => onChange({ ...element, editable: event.target.checked })}
        />
        <span>
          Members can edit records
          <span className="block text-xs text-muted-foreground">
            People with the public link can only read.
          </span>
        </span>
      </label>
    </>
  );
}

const sameFilter = (a: Filter | undefined, b: Filter | undefined) =>
  JSON.stringify(toFilterDraft(a)) === JSON.stringify(toFilterDraft(b));

/** Filter and sort order. */
function Records({ element, fields, onChange }: FieldsProps<Source>) {
  const { filter } = element;
  const [draft, setDraft] = useState(() => toFilterDraft(filter));
  const [seen, setSeen] = useState(filter);
  if (seen !== filter) {
    setSeen(filter);
    // Undo, for example. What is being typed here stays.
    if (!sameFilter(toFilter(draft, fields), filter)) setDraft(toFilterDraft(filter));
  }
  const working = toFilter(toFilterDraft(filter), fields);
  const sort = 'sort' in element ? (element.sort ?? []) : [];
  const workingSort = sort.filter(({ fieldId }) => fields.some(({ id }) => id === fieldId));
  const broken = !sameFilter(working, filter) || workingSort.length < sort.length;
  const counted = (name: string, count: number) => (count > 0 ? `${name} (${count})` : name);

  return (
    <div className="flex flex-col gap-2">
      <Popover>
        <PopoverTrigger render={<Button variant="outline" className="justify-start" />}>
          {counted('Filter', filter?.conditions.length ?? 0)}
        </PopoverTrigger>
        <PopoverContent aria-label="Filter" align="end">
          <FilterEditor
            fields={fields}
            filter={draft}
            onChange={(next) => {
              setDraft(next);
              onChange({ ...element, filter: toFilter(next, fields) });
            }}
          />
        </PopoverContent>
      </Popover>
      {(element.type === 'grid' || element.type === 'list') && (
        <Popover>
          <PopoverTrigger render={<Button variant="outline" className="justify-start" />}>
            {counted('Sort', sort.length)}
          </PopoverTrigger>
          <PopoverContent aria-label="Sort" align="end">
            <SortEditor
              fields={fields}
              sort={workingSort}
              onChange={(next) =>
                onChange({ ...element, sort: next.length > 0 ? next : undefined })
              }
            />
          </PopoverContent>
        </Popover>
      )}
      {broken && (
        <div role="alert" className="flex flex-col items-start gap-2 text-destructive">
          A field or choice that was used here has been deleted, so nothing is shown.
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              onChange({
                ...element,
                filter: working,
                ...('sort' in element && { sort: workingSort }),
              } as PageElement)
            }
          >
            Remove what is missing
          </Button>
        </div>
      )}
    </div>
  );
}

function FieldChoice({
  id,
  fields,
  value,
  onChange,
}: {
  id: string;
  fields: Field[];
  value: string | undefined;
  onChange: (fieldId: string) => void;
}) {
  const known = fields.some((field) => field.id === value);
  return (
    <NativeSelect
      id={id}
      value={known ? value : ''}
      onChange={(event) => onChange(event.target.value)}
    >
      {!known && <option value="">Choose…</option>}
      {fields.map((field) => (
        <option key={field.id} value={field.id}>
          {field.name}
        </option>
      ))}
    </NativeSelect>
  );
}

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

interface ChoicesProps<T extends string | number> {
  label: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

/** A few options next to each other. */
function Choices<T extends string | number>({
  label,
  options,
  names,
  value,
  onChange,
}: ChoicesProps<T>) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{label}</legend>
      <div className="flex rounded-lg border p-0.5">
        {options.map((option) => (
          <label
            key={option}
            className="flex-1 cursor-pointer rounded-md py-1 text-center text-xs has-checked:bg-secondary has-checked:font-medium has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              checked={option === value}
              onChange={() => onChange(option)}
            />
            {names[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
