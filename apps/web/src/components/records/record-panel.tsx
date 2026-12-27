'use client';

import {
  DEFAULT_RATING,
  formatCell,
  isComputed,
  LINKS_PER_CELL,
  MAX_TEXT_LENGTH,
  parseCell,
  sameValue,
  showCell,
  valueTypeOf,
  type CellValue,
  type Field,
  type Reference,
  type TableRecord,
  type WorkspaceRole,
} from '@gridbase/shared';
import { ChevronDown, ChevronUp, Plus, ScanBarcode, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { CellContent } from '@/components/grid/grid-row';
import { Activity, CommentCount } from './activity';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { localTime, TIME_LIMITS } from '@/lib/dates';
import { FileList, FilesInput, filesOf } from './files';
import { ListPicker } from './pickers';
import { RatingInput } from './rating';
import { ScanDialog, useCanScan } from './scan-dialog';
import { OpenAddress } from './values';
import { cn } from '@/lib/utils';

interface RecordPanelProps {
  /** Closed while there is none. */
  record: TableRecord | undefined;
  /** Needed to change files, people and links. */
  tableId?: string;
  fields: Field[];
  /** What the person may do. Without it, comments and history are not shown. */
  role?: WorkspaceRole;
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
  role,
  onClose,
  onChange,
  error,
  onPrevious,
  onNext,
  onDelete,
}: RecordPanelProps) {
  const [first] = fields;
  const name = record && first ? showCell(first, record.values[first.id] ?? null) : '';
  return (
    <Dialog open={record !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          'top-0 right-0 left-auto flex h-dvh max-w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-md sm:rounded-l-xl',
          role && 'lg:max-w-4xl',
        )}
      >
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
          {role && tableId && record && <CommentCount tableId={tableId} recordId={record.id} />}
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
        <div
          className={cn('min-h-0 flex-1 overflow-y-auto', role && 'lg:flex lg:overflow-y-hidden')}
        >
          <div className="flex flex-col gap-5 p-5 lg:min-w-0 lg:flex-1 lg:overflow-y-auto">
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
          {role && tableId && record && (
            <Activity tableId={tableId} recordId={record.id} fields={fields} role={role} />
          )}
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
      <FieldIcon field={field} />
      {field.name}
    </span>
  );
  if (!onChange || isComputed(field.type)) {
    const empty = valueTypeOf(field) !== 'CHECKBOX' && value === null;
    return (
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {label}
        {field.result?.problem ? (
          <p className="text-muted-foreground">{field.result.problem}.</p>
        ) : empty ? (
          '–'
        ) : field.type === 'FILES' ? (
          <FileList files={filesOf(value)} />
        ) : (
          <CellContent field={field} value={value} lines={1000} />
        )}
      </div>
    );
  }
  const isRating = field.type === 'NUMBER' && field.options.format === 'rating';
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {isRating ? label : <label htmlFor={id}>{label}</label>}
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
      ) : isRating ? (
        <RatingInput
          name={id}
          label={field.name}
          max={field.options.max ?? DEFAULT_RATING}
          value={value as number | null}
          onChange={onChange}
          className="-ml-0.5"
        />
      ) : field.type === 'LINK' || field.type === 'USER' || field.type === 'MULTISELECT' ? (
        tableId && (
          <ListInput id={id} field={field} tableId={tableId} value={value} onChange={onChange} />
        )
      ) : (
        <TypedInput key={String(value)} id={id} field={field} value={value} onChange={onChange} />
      )}
    </div>
  );
}

interface ListInputProps {
  id: string;
  field: Field;
  tableId: string;
  value: CellValue;
  onChange: (value: CellValue) => void;
}

/** What is chosen, and a list to choose more from. */
function ListInput({ id, field, tableId, value, onChange }: ListInputProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const isLink = field.type === 'LINK';
  const linked = isLink ? ((value ?? []) as Reference[]) : [];

  function toggle(next: boolean) {
    setSearch('');
    setOpen(next);
  }
  return (
    <>
      {linked.length > 0 && (
        <ul aria-label={field.name} className="flex w-full flex-col gap-1">
          {linked.map(({ id: other, name }) => (
            <li key={other} className="flex h-8 items-center gap-1 rounded-lg border pr-0.5 pl-2.5">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${name}`}
                onClick={() => {
                  const next = linked.filter((record) => record.id !== other);
                  onChange(next.length > 0 ? next : null);
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {linked.length >= LINKS_PER_CELL && (
        <p className="text-muted-foreground">Only the first {LINKS_PER_CELL} records are shown.</p>
      )}
      <Popover open={open} onOpenChange={toggle}>
        <PopoverTrigger
          render={
            isLink ? (
              <Button id={id} variant="outline" size="sm" />
            ) : (
              <button
                id={id}
                type="button"
                className="flex min-h-8 w-full min-w-0 cursor-pointer items-center rounded-lg border border-input px-2.5 py-1 text-left outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              />
            )
          }
        >
          {isLink ? (
            <>
              <Plus />
              {field.options.single && linked.length > 0 ? 'Link another record' : 'Link a record'}
            </>
          ) : value === null ? (
            <span className="text-muted-foreground">Choose…</span>
          ) : (
            <CellContent field={field} value={value} lines={1000} />
          )}
        </PopoverTrigger>
        <PopoverContent aria-label={field.name} className="w-80 gap-0 p-0">
          <ListPicker
            field={field}
            tableId={tableId}
            label={field.name}
            value={value}
            search={search}
            onSearch={setSearch}
            onChange={onChange}
            onDone={() => toggle(false)}
          />
        </PopoverContent>
      </Popover>
    </>
  );
}

function problemOf({ type, options: { format } }: Field) {
  if (type === 'DATE') return 'Enter a full date.';
  if (type === 'DATETIME') return 'Enter a full date with a time.';
  return format === 'duration' ? 'Enter hours and minutes, such as 1:30.' : 'Enter a number.';
}

const keyboards = { email: 'email', url: 'url', phone: 'tel' } as const;

interface TypedInputProps extends Omit<RecordFieldProps, 'tableId'> {
  id: string;
  onChange: (value: CellValue) => void;
}

/** Saves once the field is left, also when that is because the panel closes. */
function TypedInput({ id, field, value, onChange }: TypedInputProps) {
  const [wrong, setWrong] = useState(false);
  const canScan = useCanScan();
  const [isScanning, setIsScanning] = useState(false);
  const { format } = field.options;
  const text =
    field.type === 'DATETIME' && value
      ? localTime(String(value as string))
      : formatCell(field, value);
  const typed = useRef(text);
  const done = useRef(text);
  const save = useRef(() => {});
  useEffect(() => {
    save.current = () => {
      const next = parseCell(field, typed.current);
      setWrong(next === undefined);
      // The text can be less exact than the value behind it.
      if (next === undefined || typed.current === done.current || sameValue(next, value)) return;
      // The panel may close before the new value gets here.
      done.current = typed.current;
      onChange(next);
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
        <div className="flex w-full items-center gap-1">
          <Textarea
            {...props}
            rows={1}
            maxLength={MAX_TEXT_LENGTH}
            inputMode={keyboards[format as keyof typeof keyboards]}
          />
          <OpenAddress format={format} text={text} className="size-8" />
          {format === 'barcode' && canScan && (
            <Button variant="outline" onClick={() => setIsScanning(true)}>
              <ScanBarcode />
              Scan
            </Button>
          )}
          {isScanning && <ScanDialog onScan={onChange} onClose={() => setIsScanning(false)} />}
        </div>
      ) : (
        <Input
          {...props}
          type={
            field.type === 'DATE' ? 'date' : field.type === 'DATETIME' ? 'datetime-local' : 'text'
          }
          // Durations need a colon, which number pads do not have.
          inputMode={field.type === 'NUMBER' && format !== 'duration' ? 'decimal' : undefined}
          {...(field.type === 'DATETIME' && { ...TIME_LIMITS, step: text.length > 16 ? 1 : 60 })}
          onKeyDown={(event) => event.key === 'Enter' && save.current()}
        />
      )}
      {wrong && (
        <p role="alert" className="text-destructive">
          {problemOf(field)}
        </p>
      )}
    </>
  );
}
