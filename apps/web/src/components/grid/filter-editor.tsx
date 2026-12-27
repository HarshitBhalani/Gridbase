import {
  canSort,
  formatCell,
  hasChoices,
  MAX_CONDITIONS,
  MAX_SORTS,
  needsValue,
  operatorsOf,
  parseText,
  valueTypeOf,
  type Field,
  type FilterOperator,
  type ValueType,
} from '@gridbase/shared';
import { Plus, X } from 'lucide-react';
import { useMembers } from '@/components/records/pickers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { localTime, TIME_LIMITS } from '@/lib/dates';
import { newCondition, type DraftCondition, type FilterDraft, type Sort } from './view';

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
const otherNames: Partial<Record<ValueType, Partial<typeof operatorNames>>> = {
  DATE: { gt: 'is after', gte: 'is on or after', lt: 'is before', lte: 'is on or before' },
  DATETIME: { gt: 'is after', gte: 'is at or after', lt: 'is before', lte: 'is at or before' },
  MULTISELECT: { contains: 'has', notContains: 'does not have' },
};
const comparesWhole = (operator: FilterOperator) => operator === 'is' || operator === 'isNot';

interface FilterEditorProps {
  /** The table that the fields belong to. */
  tableId: string;
  fields: Field[];
  filter: FilterDraft;
  onChange: (filter: FilterDraft) => void;
  /** Shown while there are no conditions. */
  empty?: string;
}

/** The conditions that records have to match. */
export function FilterEditor({
  tableId,
  fields: all,
  filter,
  onChange,
  empty = 'Show only the records that match conditions.',
}: FilterEditorProps) {
  const fields = all.filter((field) => operatorsOf(field).length > 0);
  const byId = new Map(fields.map((field) => [field.id, field]));
  const conditions = filter.conditions.filter(({ fieldId }) => byId.has(fieldId));
  const setConditions = (next: DraftCondition[]) =>
    onChange({ match: filter.match, conditions: next });
  return (
    <>
      {conditions.length === 0 && <p className="text-muted-foreground">{empty}</p>}
      {conditions.length > 1 && (
        <label className="flex items-center gap-2">
          Records match
          <NativeSelect
            className="w-auto"
            value={filter.match}
            onChange={(event) =>
              onChange({ conditions, match: event.target.value as FilterDraft['match'] })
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
          tableId={tableId}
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
    </>
  );
}

interface SortEditorProps {
  fields: Field[];
  sort: Sort[];
  onChange: (sort: Sort[]) => void;
}

export function SortEditor({ fields, sort: all, onChange: setSort }: SortEditorProps) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const sort = all.filter(({ fieldId }) => byId.has(fieldId));
  const unsorted = fields.filter(
    (field) => canSort(field) && !sort.some(({ fieldId }) => fieldId === field.id),
  );
  return (
    <>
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
    </>
  );
}

interface ConditionRowProps {
  tableId: string;
  fields: Field[];
  field: Field;
  condition: DraftCondition;
  number: number;
  onChange: (condition: DraftCondition) => void;
  onRemove: () => void;
}

function ConditionRow(props: ConditionRowProps) {
  const { tableId, fields, field, condition, number, onChange, onRemove } = props;
  const { operator, value } = condition;
  const type = valueTypeOf(field);
  const common = { 'aria-label': `Value ${number}`, className: 'w-44' };
  // Records are found by their names. "is" would need an ID.
  const operators = operatorsOf(field).filter(
    (name) => field.type !== 'LINK' || !comparesWhole(name) || name === operator,
  );
  const choose = (next: string) => onChange({ ...condition, value: next || undefined });

  function changeOperator(next: FilterOperator) {
    // For people, one kind of condition takes a text and the other a person.
    const stays = type !== 'REFERENCE' || comparesWhole(next) === comparesWhole(operator);
    onChange(stays ? { ...condition, operator: next } : { fieldId: field.id, operator: next });
  }
  return (
    // Phones are too narrow for a single line.
    <div className="flex items-center gap-2 max-sm:mb-2 max-sm:flex-wrap">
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
        onChange={(event) => changeOperator(event.target.value as FilterOperator)}
      >
        {operators.map((name) => (
          <option key={name} value={name}>
            {otherNames[type]?.[name] ?? operatorNames[name]}
          </option>
        ))}
      </NativeSelect>
      {!needsValue(operator) ? (
        <span className="w-44" />
      ) : hasChoices(field.type) ? (
        <NativeSelect
          {...common}
          value={field.choices.some(({ id }) => id === value) ? String(value) : ''}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="">Choose…</option>
          {field.choices.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      ) : type === 'CHECKBOX' ? (
        <NativeSelect
          {...common}
          value={String(value ?? true)}
          onChange={(event) => onChange({ ...condition, value: event.target.value === 'true' })}
        >
          <option value="true">Checked</option>
          <option value="false">Not checked</option>
        </NativeSelect>
      ) : type === 'REFERENCE' && field.type !== 'LINK' && comparesWhole(operator) ? (
        <MemberSelect {...common} tableId={tableId} value={value} onChange={choose} />
      ) : (
        <TypedValue {...common} field={field} condition={condition} onChange={onChange} />
      )}
      <RemoveButton label={`Remove condition ${number}`} onClick={onRemove} />
    </div>
  );
}

interface MemberSelectProps {
  'aria-label': string;
  className: string;
  tableId: string;
  value: DraftCondition['value'];
  onChange: (id: string) => void;
}

function MemberSelect({ tableId, value, onChange, ...props }: MemberSelectProps) {
  const members = useMembers(tableId).data?.members;
  const isKnown = !value || !members || members.some(({ id }) => id === value);
  return (
    <NativeSelect
      {...props}
      value={String(value ?? '')}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{members ? 'Choose…' : 'Loading…'}</option>
      {!isKnown && <option value={String(value)}>Someone who left</option>}
      {members?.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );
}

const inputTypes: Partial<Record<ValueType, string>> = { DATE: 'date', DATETIME: 'datetime-local' };

interface TypedValueProps {
  'aria-label': string;
  className: string;
  field: Field;
  condition: DraftCondition;
  onChange: (condition: DraftCondition) => void;
}

function TypedValue({ field, condition, onChange, ...props }: TypedValueProps) {
  const { value, text } = condition;
  const type = valueTypeOf(field);
  const written =
    value === undefined
      ? ''
      : // People and records are searched for by a text.
        type === 'REFERENCE' || type === 'LIST'
        ? String(value)
        : type === 'DATETIME'
          ? localTime(String(value))
          : formatCell(field, value);
  return (
    <Input
      {...props}
      type={inputTypes[type] ?? 'text'}
      inputMode={type === 'NUMBER' ? 'decimal' : undefined}
      maxLength={1000}
      {...(type === 'DATETIME' && TIME_LIMITS)}
      value={text ?? written}
      aria-invalid={Boolean(text) && value === undefined ? true : undefined}
      onChange={({ target }) =>
        onChange({
          ...condition,
          text: target.value,
          value: (parseText(field, target.value) ?? undefined) as DraftCondition['value'],
        })
      }
    />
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
