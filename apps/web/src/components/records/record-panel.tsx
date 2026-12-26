'use client';

import {
  formatCell,
  MAX_TEXT_LENGTH,
  parseCell,
  type CellValue,
  type Field,
  type TableRecord,
} from '@gridbase/shared';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { CellContent } from '@/components/grid/grid-row';
import { FileList, FilesInput, filesOf } from './files';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

interface RecordPanelProps {
  /** Closed while there is none. */
  record: TableRecord | undefined;
  /** Needed to change files. */
  tableId?: string;
  fields: Field[];
  onClose: () => void;
  /** Without it, the record can only be read. */
  onChange?: (field: Field, value: CellValue) => void;
  error?: string;
  /** Go to the records above and below. Undefined at the ends. */
  onPrevious?: () => void;
  onNext?: () => void;
  onDelete?: () => void;
}

/** One record with all its fields below each other, at the side of the page. */
export function RecordPanel({
  record,
  tableId,
  fields,
  onClose,
  onChange,
  error,
  onPrevious,
  onNext,
  onDelete,
}: RecordPanelProps) {
  const [first] = fields;
  const name = record && first ? formatCell(first, record.values[first.id] ?? null) : '';
  return (
    <Dialog open={record !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="top-0 right-0 left-auto flex h-dvh max-w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-md sm:rounded-l-xl">
        <header className="flex h-13 shrink-0 items-center gap-1 border-b pr-12 pl-3">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous record"
            disabled={!onPrevious}
            onClick={onPrevious}
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next record"
            disabled={!onNext}
            onClick={onNext}
          >
            <ChevronDown />
          </Button>
          <DialogTitle className="mx-1 min-w-0 flex-1 truncate">
            {name || 'Unnamed record'}
          </DialogTitle>
          {onDelete && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete record"
              title="Delete record"
              onClick={onDelete}
            >
              <Trash2 />
            </Button>
          )}
        </header>
        {error && (
          <p role="alert" className="border-b px-5 py-2.5 text-destructive">
            {error}
          </p>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
          {record &&
            fields.map((field) => (
              <RecordField
                key={`${record.id} ${field.id}`}
                field={field}
                tableId={tableId}
                value={record.values[field.id] ?? null}
                onChange={onChange && ((value) => onChange(field, value))}
              />
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface RecordFieldProps {
  field: Field;
  tableId?: string;
  value: CellValue;
  onChange: ((value: CellValue) => void) | undefined;
}

function RecordField({ field, tableId, value, onChange }: RecordFieldProps) {
  const id = useId();
  const label = (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <FieldIcon type={field.type} />
      {field.name}
    </span>
  );
  if (!onChange) {
    const empty = field.type !== 'CHECKBOX' && value === null;
    return (
      <div className="flex flex-col items-start gap-1.5">
        {label}
        {empty ? (
          '–'
        ) : field.type === 'FILES' ? (
          <FileList files={filesOf(value)} />
        ) : (
          <CellContent field={field} value={value} lines={1000} />
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <label htmlFor={id}>{label}</label>
      {field.type === 'CHECKBOX' ? (
        <input
          id={id}
          type="checkbox"
          className="size-4 accent-blue-600"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
      ) : field.type === 'SELECT' ? (
        <NativeSelect
          id={id}
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value || null)}
        >
          <option value="" />
          {field.choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </NativeSelect>
      ) : field.type === 'FILES' ? (
        tableId && <FilesInput id={id} tableId={tableId} value={value} onChange={onChange} />
      ) : (
        <TypedInput key={String(value)} id={id} field={field} value={value} onChange={onChange} />
      )}
    </div>
  );
}

const problems = { NUMBER: 'Enter a number.', DATE: 'Enter a full date.' };

interface TypedInputProps extends Omit<RecordFieldProps, 'tableId'> {
  id: string;
  onChange: (value: CellValue) => void;
}

/** Saves once the field is left, also when that is because the panel closes. */
function TypedInput({ id, field, value, onChange }: TypedInputProps) {
  const [wrong, setWrong] = useState(false);
  const text = formatCell(field, value);
  const typed = useRef(text);
  const save = useRef(() => {});
  useEffect(() => {
    save.current = () => {
      const next = parseCell(field, typed.current);
      setWrong(next === undefined);
      if (next !== undefined && next !== value) onChange(next);
    };
  });
  useEffect(() => () => save.current(), []);

  const props = {
    id,
    defaultValue: text,
    'aria-invalid': wrong || undefined,
    onChange: (event: { target: { value: string } }) => {
      typed.current = event.target.value;
    },
    onBlur: () => save.current(),
  };
  return (
    <>
      {field.type === 'TEXT' ? (
        <textarea
          {...props}
          rows={1}
          maxLength={MAX_TEXT_LENGTH}
          className="field-sizing-content max-h-80 min-h-8 w-full resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
      ) : (
        <Input
          {...props}
          type={field.type === 'DATE' ? 'date' : 'text'}
          inputMode={field.type === 'NUMBER' ? 'decimal' : undefined}
          onKeyDown={(event) => event.key === 'Enter' && save.current()}
        />
      )}
      {wrong && (
        <p role="alert" className="text-destructive">
          {problems[field.type as keyof typeof problems]}
        </p>
      )}
    </>
  );
}
