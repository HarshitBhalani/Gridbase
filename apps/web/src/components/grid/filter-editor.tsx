import {
  canSort,
  FILTER_OPERATORS,
  MAX_CONDITIONS,
  MAX_SORTS,
  needsValue,
  type Field,
  type FilterOperator,
} from '@gridbase/shared';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  conditionValue,
  newCondition,
  type DraftCondition,
  type FilterDraft,
  type Sort,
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

interface FilterEditorProps {
  fields: Field[];
  filter: FilterDraft;
  onChange: (filter: FilterDraft) => void;
  /** Shown while there are no conditions. */
  empty?: string;
}

/** The conditions that records have to match. */
export function FilterEditor({
  fields,
  filter,
  onChange,
  empty = 'Show only the records that match conditions.',
}: FilterEditorProps) {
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
    ({ id, type }) => canSort(type) && !sort.some(({ fieldId }) => fieldId === id),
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
