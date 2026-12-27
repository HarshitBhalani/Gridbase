import {
  FORMULA_FUNCTIONS,
  formulaFields,
  MAX_FORMULA_LENGTH,
  parseFormula,
  showFormula,
  valueTypeOf,
  type Field,
  type ParsedFormula,
  type ResultType,
} from '@gridbase/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldIcon } from './field-icon';
import { ResultFormat, Row, type OptionsProps } from './field-options';

const results: Record<ResultType, string> = {
  TEXT: 'a text',
  NUMBER: 'a number',
  DATE: 'a date',
  DATETIME: 'a date with a time',
  CHECKBOX: 'yes or no',
};

interface FormulaProps extends OptionsProps {
  /** Those that can be used in it. */
  fields: Field[];
}

const read = (formula: string | undefined, fields: Field[]) =>
  formula?.trim() ? parseFormula(formula, formulaFields(fields)) : undefined;

/** A field as it is written in a formula: by name, or by ID if its name leads to another one. */
const inBraces = ({ id }: Field, fields: Field[]) => showFormula(`{${id}}`, formulaFields(fields));

export function FormulaOptions({ options, onChange, fields }: FormulaProps) {
  const parsed = read(options.formula, fields);
  const number = fields.find((field) => valueTypeOf(field) === 'NUMBER');
  const example = number
    ? `${inBraces(number, fields)} * 2`
    : fields[0] && `LEN(${inBraces(fields[0], fields)})`;
  return (
    <>
      <FormulaInput
        label="Formula"
        hint={example && `Fields are in braces, such as ${example}`}
        fields={fields}
        value={options.formula}
        parsed={parsed}
        onChange={(formula) => onChange({ ...options, formula })}
      />
      {parsed?.ok && parsed.type === 'NUMBER' && (
        <ResultFormat options={options} onChange={onChange} />
      )}
    </>
  );
}

export function ButtonOptions({ options, onChange, fields }: FormulaProps) {
  const { label, formula } = options;
  const example = fields[0] && ` & ${inBraces(fields[0], fields)}`;
  return (
    <>
      <Row label="Label">
        {(props) => (
          <Input
            {...props}
            required
            pattern=".*\S.*"
            title="Enter a label"
            maxLength={50}
            autoComplete="off"
            placeholder="Open"
            value={label ?? ''}
            onChange={(event) => onChange({ ...options, label: event.target.value })}
          />
        )}
      </Row>
      <FormulaInput
        label="Address to open"
        hint={`A formula, such as "https://example.com/orders/"${example ?? ''}`}
        fields={fields}
        value={formula}
        parsed={read(formula, fields)}
        onChange={(next) => onChange({ ...options, formula: next })}
      />
    </>
  );
}

interface FormulaInputProps {
  label: string;
  hint?: string;
  fields: Field[];
  value: string | undefined;
  parsed: ParsedFormula | undefined;
  onChange: (formula: string) => void;
}

/** A formula as text, with help to write it, and what is wrong with it. */
function FormulaInput({ label, hint, fields, value = '', parsed, onChange }: FormulaInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const hasCursor = useRef(false);
  const [before] = useState(value);
  const problem = parsed && !parsed.ok ? parsed.message : '';
  // The browser then does not send the form, and says why. A field whose formula stopped working
  // can still be renamed.
  const blocking = value === before ? '' : problem;
  useEffect(() => ref.current?.setCustomValidity(blocking), [blocking]);

  const usable = new Set(formulaFields(fields).flatMap(({ id, type }) => (type ? [id] : [])));

  /** Puts a text where the cursor is. `back` moves the cursor into it. */
  function insert(text: string, back = 0) {
    const input = ref.current;
    if (!input) return;
    const { length } = input.value;
    const [start, end] = hasCursor.current
      ? [input.selectionStart, input.selectionEnd]
      : [length, length];
    input.setRangeText(text, start, end, 'end');
    const cursor = input.selectionEnd - back;
    input.setSelectionRange(cursor, cursor);
    onChange(input.value);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Row label={label} hint={hint}>
        {(props) => (
          <Textarea
            {...props}
            ref={ref}
            required
            maxLength={MAX_FORMULA_LENGTH}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            className="min-h-16 font-mono text-[0.8125rem]"
            aria-invalid={problem !== '' || undefined}
            value={value}
            onFocus={() => (hasCursor.current = true)}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </Row>
      <p role="status" className={problem ? 'text-destructive' : 'text-muted-foreground'}>
        {problem || (parsed?.ok && `The result is ${results[parsed.type]}.`)}
      </p>
      <div className="flex flex-wrap gap-2">
        <InsertMenu label="Insert a field" returnTo={ref}>
          {fields
            .filter(({ id }) => usable.has(id))
            .map((field) => (
              <DropdownMenuItem key={field.id} onClick={() => insert(inBraces(field, fields))}>
                <FieldIcon field={field} />
                <span className="truncate">{field.name}</span>
              </DropdownMenuItem>
            ))}
        </InsertMenu>
        <InsertMenu label="Insert a function" returnTo={ref}>
          {FORMULA_FUNCTIONS.map(({ group, functions }) => (
            <DropdownMenuGroup key={group}>
              <DropdownMenuLabel>{group}</DropdownMenuLabel>
              {functions.map(({ name, args, description, example }) => (
                <DropdownMenuItem
                  key={name}
                  label={name}
                  className="flex-col items-start gap-0.5 wrap-anywhere"
                  onClick={() => insert(`${name}()`, args ? 1 : 0)}
                >
                  <span className="font-mono text-xs">
                    {name}({args})
                  </span>
                  <span>{description}</span>
                  <span className="font-mono text-xs text-muted-foreground">{example}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </InsertMenu>
      </div>
    </div>
  );
}

interface InsertMenuProps {
  label: string;
  /** Gets the focus back, so that people can go on typing. */
  returnTo: { current: HTMLElement | null };
  children: ReactNode;
}

function InsertMenu({ label, returnTo, children }: InsertMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" />}>
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        finalFocus={returnTo}
        className="max-h-[min(20rem,var(--available-height))] w-80 max-w-(--available-width)"
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
