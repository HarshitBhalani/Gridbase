import {
  DEFAULT_RATING,
  MAX_CHOICES,
  MAX_DECIMALS,
  MAX_RATING,
  NAME_MAX_LENGTH,
  showNumber,
  type FieldOptions,
} from '@gridbase/shared';
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { currencyGroups } from '@/lib/currencies';
import { ALL_KINDS, firstOptions, kindOf } from './field-kinds';

export interface OptionsProps {
  options: FieldOptions;
  onChange: (options: FieldOptions) => void;
}

interface RowProps {
  label: string;
  /** Explains more, below the control. */
  hint?: ReactNode;
  children: (props: { id: string; 'aria-describedby': string | undefined }) => ReactNode;
}

/** A control with its name above it. */
export function Row({ label, hint, children }: RowProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export type ChoiceRow = { key: string | number; id?: string; name: string };

interface ChoicesProps {
  choices: ChoiceRow[];
  onChange: (choices: ChoiceRow[]) => void;
  /** Whether records can use the choices already. */
  inUse: boolean;
}

/** The choices of a SELECT or MULTISELECT field. */
export function Choices({ choices, onChange, inUse }: ChoicesProps) {
  const added = useRef(0);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Choices</legend>
      <div className="flex max-h-60 flex-col gap-2 overflow-y-auto p-0.5">
        {choices.map((choice, index) => (
          <div key={choice.key} className="flex gap-1">
            <Input
              aria-label={`Choice ${index + 1}`}
              value={choice.name}
              required
              maxLength={NAME_MAX_LENGTH}
              autoFocus={!choice.id}
              onChange={(event) =>
                onChange(choices.with(index, { ...choice, name: event.target.value }))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove choice ${index + 1}`}
              onClick={() => onChange(choices.toSpliced(index, 1))}
            >
              <X />
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={choices.length >= MAX_CHOICES}
        onClick={() => onChange([...choices, { key: added.current++, name: '' }])}
      >
        <Plus />
        Add choice
      </Button>
      {inUse && (
        <p className="text-muted-foreground">
          Removing a choice also clears it from every record that uses it.
        </p>
      )}
    </fieldset>
  );
}

const upTo = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** How the numbers of a field look: decimals, the currency, or the highest rating. */
export function NumberOptions({
  options,
  onChange,
  exact,
}: OptionsProps & {
  /** Leaves out the choice of as many decimals as there are. */
  exact?: boolean;
}) {
  const { format, currency, decimals, max } = options;
  const [currencies] = useState(currencyGroups);
  if (format === 'duration') return null;
  if (format === 'rating') {
    return (
      <Row label="Highest rating">
        {(props) => (
          <NativeSelect
            {...props}
            value={max ?? DEFAULT_RATING}
            onChange={(event) => onChange({ ...options, max: Number(event.target.value) })}
          >
            {upTo(1, MAX_RATING).map((count) => (
              <option key={count} value={count}>
                {count === 1 ? '1 star' : `${count} stars`}
              </option>
            ))}
          </NativeSelect>
        )}
      </Row>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {format === 'currency' && (
        <Row label="Currency">
          {(props) => (
            <NativeSelect
              {...props}
              value={currency}
              onChange={(event) => onChange({ ...options, currency: event.target.value })}
            >
              {currencies.map(({ group, currencies: some }) => (
                <optgroup key={group} label={group}>
                  {some.map(({ code, name }) => (
                    <option key={code} value={code}>
                      {code} – {name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          )}
        </Row>
      )}
      <Row
        label="Decimals"
        hint={`Looks like ${showNumber(format === 'percent' ? 0.125 : 1234.5, options)}`}
      >
        {(props) => (
          <NativeSelect
            {...props}
            value={decimals ?? ''}
            onChange={({ target: { value } }) =>
              onChange({ ...options, decimals: value ? Number(value) : undefined })
            }
          >
            {!exact && <option value="">Automatic</option>}
            {upTo(0, MAX_DECIMALS).map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </NativeSelect>
        )}
      </Row>
    </div>
  );
}

const NUMBER_KINDS = ALL_KINDS.filter(({ type }) => type === 'NUMBER');
const PLAIN = 'number';
const AS_READ = 'as-read';

interface ResultFormatProps extends OptionsProps {
  /** The field whose numbers are read. The result looks like them unless something else is said. */
  source?: string;
}

/** How a number looks that was calculated. */
export function ResultFormat({ options, onChange, source }: ResultFormatProps) {
  const { format, decimals } = options;
  // Without any options of its own, the field takes those of the field it reads.
  const asRead = source !== undefined && !format && decimals === undefined;
  function choose(value: string) {
    const kind = NUMBER_KINDS.find((other) => (other.options?.format ?? PLAIN) === value);
    const plain = value === PLAIN && source !== undefined ? { decimals: 0 } : {};
    onChange({
      ...options,
      format: undefined,
      decimals: undefined,
      currency: undefined,
      max: undefined,
      ...(kind && { ...firstOptions(kind), ...plain }),
    });
  }
  return (
    <>
      <Row label="Show the result as">
        {(props) => (
          <NativeSelect
            {...props}
            value={asRead ? AS_READ : (format ?? PLAIN)}
            onChange={(event) => choose(event.target.value)}
          >
            {source !== undefined && <option value={AS_READ}>Like “{source}”</option>}
            {NUMBER_KINDS.map((kind) => (
              <option key={kind.name} value={kind.options?.format ?? PLAIN}>
                {kind.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Row>
      {!asRead && (
        <NumberOptions
          options={options}
          onChange={onChange}
          exact={source !== undefined && kindOf({ type: 'NUMBER', options }) === NUMBER_KINDS[0]}
        />
      )}
    </>
  );
}
