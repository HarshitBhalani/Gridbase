'use client';

import {
  formulaFields,
  hasChoices,
  NAME_MAX_LENGTH,
  showFormula,
  type Field,
  type FieldOptions,
  type FieldOptionsInput,
  type FieldType,
  type TableDetail,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useSettings } from '@/lib/settings';
import { ButtonOptions, FormulaOptions } from './field-formula';
import { FieldIcon } from './field-icon';
import { ALL_KINDS, FIELD_KINDS, firstOptions, kindOf, type FieldKind } from './field-kinds';
import { Choices, NumberOptions, Row, type ChoiceRow } from './field-options';
import { LinkOptions, ReadOptions } from './field-relations';

export interface FieldFormValue {
  name: string;
  type: FieldType;
  choices: { id?: string; name: string }[];
  /** Undefined when they stay as they are. */
  options?: FieldOptionsInput;
  /** The name of the other side of a new LINK field. */
  inverseName?: string;
}

interface FieldFormProps {
  /** The table that the field belongs to. */
  table: TableDetail;
  /** The field to edit. Leave out to create one. */
  field?: Field;
  onSubmit: (value: FieldFormValue) => Promise<unknown>;
}

interface FieldDialogProps extends FieldFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FieldDialog({ open, onOpenChange, ...props }: FieldDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{props.field ? 'Edit field' : 'New field'}</DialogTitle>
        </DialogHeader>
        <FieldForm {...props} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

const LINK_KIND = kindOf({ type: 'LINK' });
const readsLinks = (type: FieldType) => type === 'LOOKUP' || type === 'ROLLUP';

/** As they are edited: formulas with the names of fields, and nothing that only the server sets. */
function optionsOf({ options }: Field, others: Field[]): FieldOptions {
  const { formula } = options;
  return {
    ...options,
    inverseId: undefined,
    formula: formula && showFormula(formula, formulaFields(others)),
  };
}

const sameOptions = (a: FieldOptions, b: FieldOptions) =>
  (Object.keys({ ...a, ...b }) as (keyof FieldOptions)[]).every((key) => a[key] === b[key]);

function FieldForm({ table, field, onSubmit, onDone }: FieldFormProps & { onDone: () => void }) {
  const hasStorage = Boolean(useSettings()?.maxFileBytes);
  // A field cannot be worked out from itself.
  const others = table.fields.filter(({ id }) => id !== field?.id);
  const links = others.filter(({ type }) => type === 'LINK');
  const [before] = useState(() => (field ? optionsOf(field, others) : {}));
  const [kind, setKind] = useState(field ? kindOf(field) : ALL_KINDS[0]!);
  const [options, setOptions] = useState<FieldOptions>(before);
  const [choices, setChoices] = useState<ChoiceRow[]>(
    () => field?.choices.map((choice) => ({ ...choice, key: choice.id })) ?? [],
  );
  const save = useMutation({ mutationFn: onSubmit, onSuccess: onDone });
  const { type } = kind;
  const reads = readsLinks(type);

  const offered = FIELD_KINDS.map(({ group, kinds }) => ({
    group,
    kinds: kinds.filter((other) =>
      // What the cells of a field hold cannot change later, only how it is shown.
      field ? other.type === field.type : other.type !== 'FILES' || hasStorage,
    ),
  })).filter(({ kinds }) => kinds.length > 0);
  const isFixed = offered.flatMap(({ kinds }) => kinds).length === 1;

  function choose(next: FieldKind) {
    save.reset();
    setKind(next);
    if (field && next === kindOf(field)) return setOptions(before);
    const linkId = readsLinks(next.type) ? (options.linkId ?? links[0]?.id) : undefined;
    setOptions({ ...firstOptions(next), linkId });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const inverseName = form.get('inverseName');
    save.mutate({
      name: String(form.get('name')),
      type,
      choices: hasChoices(type) ? choices.map(({ id, name }) => ({ id, name })) : [],
      options: field && sameOptions(options, before) ? undefined : options,
      inverseName: inverseName === null ? undefined : String(inverseName),
    });
  }

  const props = { options, onChange: setOptions };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      {field?.result?.problem && (
        <p
          role="alert"
          className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          {field.result.problem}
        </p>
      )}
      <Row label="Name">
        {(row) => (
          <Input
            {...row}
            name="name"
            defaultValue={field?.name}
            autoFocus
            required
            pattern=".*\S.*"
            title="Enter a name"
            maxLength={NAME_MAX_LENGTH}
            autoComplete="off"
          />
        )}
      </Row>
      {isFixed ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <FieldIcon field={{ type, options }} />
          {kind.name}
        </p>
      ) : (
        <Row label="Type" hint={kind.about}>
          {(row) => (
            <span className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center">
                <FieldIcon field={{ type, options }} />
              </span>
              <NativeSelect
                {...row}
                className="pl-8"
                value={kind.name}
                onChange={(event) =>
                  choose(ALL_KINDS.find(({ name }) => name === event.target.value)!)
                }
              >
                {offered.map(({ group, kinds }) => (
                  <optgroup key={group} label={group}>
                    {kinds.map(({ name }) => (
                      <option key={name}>{name}</option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
            </span>
          )}
        </Row>
      )}
      {type === 'NUMBER' && <NumberOptions {...props} />}
      {hasChoices(type) && (
        <Choices choices={choices} onChange={setChoices} inUse={field !== undefined} />
      )}
      {type === 'LINK' && <LinkOptions {...props} table={table} isNew={!field} />}
      {(type === 'LOOKUP' || type === 'ROLLUP') && (
        <ReadOptions
          {...props}
          type={type}
          links={links}
          onAddLink={field ? undefined : () => choose(LINK_KIND)}
        />
      )}
      {type === 'FORMULA' && <FormulaOptions {...props} fields={others} />}
      {type === 'BUTTON' && <ButtonOptions {...props} fields={others} />}
      {save.error && (
        <p role="alert" className="text-destructive">
          {save.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={save.isPending || (!field && reads && links.length === 0)}>
          {field ? 'Save field' : 'Create field'}
        </Button>
      </DialogFooter>
    </form>
  );
}
