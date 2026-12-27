import {
  NAME_MAX_LENGTH,
  uniqueName,
  valueTypeOf,
  type Calculation,
  type Field,
  type TableDetail,
} from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { baseQuery, tableQuery } from '@/lib/tables';
import { ResultFormat, Row, type OptionsProps } from './field-options';

interface PickOneProps {
  id: string;
  'aria-describedby'?: string;
  disabled?: boolean;
  items: { id: string; name: string }[];
  value: string | undefined;
  onChange: (id: string) => void;
}

/** Has to be answered. What is gone meanwhile counts as not chosen. */
function PickOne({ items, value, onChange, ...props }: PickOneProps) {
  const known = items.some(({ id }) => id === value);
  return (
    <NativeSelect
      {...props}
      required
      value={known ? value : ''}
      onChange={(event) => onChange(event.target.value)}
    >
      {!known && <option value="">Choose…</option>}
      {items.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );
}

interface LinkOptionsProps extends OptionsProps {
  table: TableDetail;
  /** The table that a field leads to, and its other side, are only chosen once. */
  isNew: boolean;
}

export function LinkOptions({ options, onChange, table, isNew }: LinkOptionsProps) {
  const { tableId, single = false } = options;
  const [startedSingle] = useState(single);
  const [typed, setTyped] = useState<string>();
  const { data: base } = useQuery(baseQuery(table.baseId));
  const { data: target } = useQuery({
    ...tableQuery(tableId ?? ''),
    enabled: isNew && tableId !== undefined,
  });
  const tables = base?.tables ?? [];
  const targetName = tables.find(({ id }) => id === tableId)?.name;
  const taken = target?.fields.map(({ name }) => name) ?? [];

  return (
    <>
      {isNew ? (
        <Row
          label="Table"
          hint={
            tables.length === 1 && 'This is the only table so far. Add another one to link to it.'
          }
        >
          {(props) => (
            <PickOne
              {...props}
              items={tables.map(({ id, name }) => ({
                id,
                name: id === table.id ? `${name} (this table)` : name,
              }))}
              value={tableId}
              onChange={(id) => onChange({ ...options, tableId: id })}
            />
          )}
        </Row>
      ) : (
        targetName && <p>Links to records of “{targetName}”.</p>
      )}
      <label className="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          className="size-4 accent-blue-600"
          checked={single}
          onChange={(event) => onChange({ ...options, single: event.target.checked || undefined })}
        />
        Only one record per cell
      </label>
      {!isNew && single && !startedSingle && (
        <p className="text-muted-foreground">
          Cells with more records keep them until someone changes them.
        </p>
      )}
      {isNew && targetName && (
        <Row
          label={`Name of the field in “${targetName}”`}
          hint="It is added there, and shows the same links from the other side."
        >
          {(props) => (
            <Input
              {...props}
              name="inverseName"
              required
              pattern=".*\S.*"
              title="Enter a name"
              maxLength={NAME_MAX_LENGTH}
              autoComplete="off"
              value={typed ?? uniqueName(table.name, taken)}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Row>
      )}
    </>
  );
}

const ofNumbers: Partial<Record<Calculation, string>> = {
  sum: 'Sum',
  average: 'Average',
  min: 'Smallest value',
  max: 'Largest value',
};
const ofDates: Partial<Record<Calculation, string>> = { min: 'Earliest', max: 'Latest' };

/** What can be calculated with the values of a field, the most common one first. */
function calculationsOf(field: Field): Partial<Record<Calculation, string>> {
  const type = valueTypeOf(field);
  if (type === 'NUMBER') return ofNumbers;
  return type === 'DATE' || type === 'DATETIME' ? ofDates : {};
}

interface ReadOptionsProps extends OptionsProps {
  type: 'LOOKUP' | 'ROLLUP';
  /** The LINK fields of the table. */
  links: Field[];
  /** Goes on with a new LINK field instead. */
  onAddLink: (() => void) | undefined;
}

/** For fields that read the linked records: which ones, which of their fields, and what of it. */
export function ReadOptions({ options, onChange, type, links, onAddLink }: ReadOptionsProps) {
  const { linkId, sourceId, calculation } = options;
  const link = links.find(({ id }) => id === linkId);
  const tableId = link?.options.tableId;
  const { data: target, error } = useQuery({
    ...tableQuery(tableId ?? ''),
    enabled: tableId !== undefined && calculation !== 'count',
  });
  const isRollup = type === 'ROLLUP';
  const sources = (target?.fields ?? []).filter((field) =>
    isRollup ? Object.keys(calculationsOf(field)).length > 0 : field.type !== 'BUTTON',
  );
  const source = sources.find(({ id }) => id === sourceId);
  const calculations = source && isRollup ? calculationsOf(source) : {};

  if (links.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border p-3">
        <p>
          This reads other records through a field with linked records, which this table does not
          have yet. Add that one first.
        </p>
        {onAddLink && (
          <Button type="button" variant="outline" size="sm" onClick={onAddLink}>
            Add linked records
          </Button>
        )}
      </div>
    );
  }
  return (
    <>
      <Row label="Linked records">
        {(props) => (
          <PickOne
            {...props}
            items={links}
            value={linkId}
            onChange={(id) => onChange({ ...options, linkId: id, sourceId: undefined })}
          />
        )}
      </Row>
      {link && calculation !== 'count' && (
        <Row
          label={isRollup ? 'Field to calculate with' : 'Field to show'}
          hint={
            target &&
            sources.length === 0 &&
            `“${target.name}” has no field ${isRollup ? 'with numbers or dates ' : ''}for this yet.`
          }
        >
          {(props) => (
            <PickOne
              {...props}
              disabled={!target}
              items={sources}
              value={sourceId}
              onChange={(id) => {
                const next = sources.find((field) => field.id === id)!;
                const allowed = Object.keys(calculationsOf(next)) as Calculation[];
                const fits = calculation && allowed.includes(calculation);
                onChange({
                  linkId,
                  sourceId: id,
                  calculation: isRollup ? (fits ? calculation : allowed[0]) : undefined,
                });
              }}
            />
          )}
        </Row>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error.message}
        </p>
      )}
      {source && isRollup && (
        <Row label="Calculate">
          {(props) => (
            <NativeSelect
              {...props}
              value={calculation}
              onChange={(event) =>
                onChange({ ...options, calculation: event.target.value as Calculation })
              }
            >
              {Object.entries(calculations).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Row>
      )}
      {source && isRollup && valueTypeOf(source) === 'NUMBER' && (
        <ResultFormat options={options} onChange={onChange} source={source.name} />
      )}
    </>
  );
}
