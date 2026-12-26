import {
  FILTER_OPERATORS,
  MAX_CONDITIONS,
  MAX_SEARCH_LENGTH,
  MAX_SORTS,
  needsValue,
  ROW_HEIGHTS,
  type Field,
  type FilterOperator,
  type ViewLayout,
} from '@gridbase/shared';
import {
  ArrowUpDown,
  EyeOff,
  ListFilter,
  PaintBucket,
  Plus,
  Rows3,
  UnfoldVertical,
  X,
} from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { NativeSelect } from '@/components/ui/native-select';
import { FieldIcon } from './field-icon';
import {
  conditionValue,
  newCondition,
  toLayout,
  toView,
  type DraftCondition,
  type Sort,
  type ViewDraft,
} from './view';

const operatorNames: Record<FilterOperator, string> = {
  contains: 'contains',
  notContains: 'does not contain',
  is: 'is',
  isNot: 'is not',
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  isEmpty: 'is empty',
  isNotEmpty: 'is not empty',
};
const dateOperatorNames: Partial<typeof operatorNames> = {
  gt: 'is after',
  gte: 'is on or after',
  lt: 'is before',
  lte: 'is on or before',
};

interface ViewControlsProps {
  fields: Field[];
  draft: ViewDraft;
  onChange: (draft: ViewDraft) => void;
  searchRef: Ref<HTMLInputElement>;
}

/** Search, filter, sort and layout. */
export function ViewControls({ fields, draft, onChange, searchRef }: ViewControlsProps) {
  const active = toView(draft, fields);
  const byId = new Map(fields.map((field) => [field.id, field]));
  const conditions = draft.conditions.filter(({ fieldId }) => byId.has(fieldId));
  const sort = draft.sort.filter(({ fieldId }) => byId.has(fieldId));
  const unsorted = fields.filter(({ id }) => !sort.some(({ fieldId }) => fieldId === id));

  const setConditions = (next: DraftCondition[]) => onChange({ ...draft, conditions: next });
  const setSort = (next: Sort[]) => onChange({ ...draft, sort: next });
  const layout = toLayout(draft, fields);
  const hidden = layout.hidden ?? [];
  const setLayout = (change: ViewLayout) =>
    onChange({ ...draft, layout: { ...layout, ...change } });

  return (
    <>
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
              <FieldIcon type={field.type} />
              <span className="truncate">{field.name}</span>
            </label>
          ))}
        </PopoverContent>
      </Popover>

      <Popover>
        <ControlButton icon={<ListFilter />} count={active.filter?.conditions.length}>
          Filter
        </ControlButton>
        <PopoverContent aria-label="Filter">
          {conditions.length === 0 && (
            <p className="text-muted-foreground">Show only the records that match conditions.</p>
          )}
          {conditions.length > 1 && (
            <label className="flex items-center gap-2">
              Records match
              <NativeSelect
                className="w-auto"
                value={draft.match}
                onChange={(event) =>
                  onChange({ ...draft, match: event.target.value as ViewDraft['match'] })
                }
              >
                <option value="all">all conditions</option>
                <option value="any">any condition</option>
              </NativeSelect>
            </label>
          )}
          {conditions.map((condition, index) => (
            <ConditionRow
              key={index}
              fields={fields}
              field={byId.get(condition.fieldId)!}
              condition={condition}
              number={index + 1}
              onChange={(next) => setConditions(conditions.with(index, next))}
              onRemove={() => setConditions(conditions.toSpliced(index, 1))}
            />
          ))}
          <AddButton
            disabled={fields.length === 0 || conditions.length >= MAX_CONDITIONS}
            onClick={() => setConditions([...conditions, newCondition(fields[0]!)])}
          >
            Add condition
          </AddButton>
        </PopoverContent>
      </Popover>

      <Popover>
        <ControlButton icon={<ArrowUpDown />} count={active.sort?.length}>
          Sort
        </ControlButton>
        <PopoverContent aria-label="Sort">
          {sort.length === 0 && (
            <p className="text-muted-foreground">Records are in the order they were added.</p>
          )}
          {sort.map(({ fieldId, direction }, index) => (
            <div key={fieldId} className="flex items-center gap-2">
              <NativeSelect
                aria-label={`Sort field ${index + 1}`}
                className="w-44"
                value={fieldId}
                onChange={(event) =>
                  setSort(sort.with(index, { fieldId: event.target.value, direction }))
                }
              >
                {[byId.get(fieldId)!, ...unsorted].map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label={`Direction ${index + 1}`}
                className="w-32"
                value={direction}
                onChange={(event) =>
                  setSort(
                    sort.with(index, {
                      fieldId,
                      direction: event.target.value as Sort['direction'],
                    }),
                  )
                }
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </NativeSelect>
              <RemoveButton
                label={`Remove sort ${index + 1}`}
                onClick={() => setSort(sort.toSpliced(index, 1))}
              />
            </div>
          ))}
          <AddButton
            disabled={unsorted.length === 0 || sort.length >= MAX_SORTS}
            onClick={() => setSort([...sort, { fieldId: unsorted[0]!.id, direction: 'asc' }])}
          >
            Add sort
          </AddButton>
        </PopoverContent>
      </Popover>

      <Popover>
        <ControlButton icon={<Rows3 />} count={layout.groupBy ? 1 : 0}>
          Group
        </ControlButton>
        <PopoverContent aria-label="Group" className="w-64">
          <label className="flex flex-col gap-1.5">
            Group records by
            <FieldSelect
              fields={fields}
              value={layout.groupBy}
              onChange={(groupBy) => setLayout({ groupBy })}
            />
          </label>
        </PopoverContent>
      </Popover>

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

function FieldSelect({
  fields,
  value,
  onChange,
}: {
  fields: Field[];
  value: string | undefined;
  onChange: (fieldId: string | undefined) => void;
}) {
  return (
    <NativeSelect
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      <option value="">None</option>
      {fields.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );
}

interface ConditionRowProps {
  fields: Field[];
  field: Field;
  condition: DraftCondition;
  number: number;
  onChange: (condition: DraftCondition) => void;
  onRemove: () => void;
}

function ConditionRow({ fields, field, condition, number, onChange, onRemove }: ConditionRowProps) {
  const { operator, text } = condition;
  const value = {
    'aria-label': `Value ${number}`,
    className: 'w-44',
    value: text,
    onChange: (event: { target: { value: string } }) =>
      onChange({ ...condition, text: event.target.value }),
  };
  return (
    <div className="flex items-center gap-2">
      <NativeSelect
        aria-label={`Field ${number}`}
        className="w-40"
        value={field.id}
        onChange={(event) =>
          onChange(newCondition(fields.find(({ id }) => id === event.target.value)!))
        }
      >
        {fields.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={`Condition ${number}`}
        className="w-40"
        value={operator}
        onChange={(event) =>
          onChange({ ...condition, operator: event.target.value as FilterOperator })
        }
      >
        {FILTER_OPERATORS[field.type].map((name) => (
          <option key={name} value={name}>
            {(field.type === 'DATE' && dateOperatorNames[name]) || operatorNames[name]}
          </option>
        ))}
      </NativeSelect>
      {!needsValue(operator) ? (
        <span className="w-44" />
      ) : field.type === 'SELECT' ? (
        <NativeSelect {...value}>
          <option value="">Choose…</option>
          {field.choices.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      ) : field.type === 'CHECKBOX' ? (
        <NativeSelect {...value}>
          <option value="true">Checked</option>
          <option value="false">Not checked</option>
        </NativeSelect>
      ) : (
        <Input
          {...value}
          type={field.type === 'DATE' ? 'date' : 'text'}
          inputMode={field.type === 'NUMBER' ? 'decimal' : undefined}
          maxLength={1000}
          aria-invalid={conditionValue(field, text) === undefined || undefined}
        />
      )}
      <RemoveButton label={`Remove condition ${number}`} onClick={onRemove} />
    </div>
  );
}

function ControlButton({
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

function AddButton({
  children,
  ...props
}: {
  children: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button variant="ghost" size="sm" className="self-start" {...props}>
      <Plus />
      {children}
    </Button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
      <X />
    </Button>
  );
}
