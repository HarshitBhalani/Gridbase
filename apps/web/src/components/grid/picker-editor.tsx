import { DEFAULT_RATING, parseCell, type CellValue, type Field } from '@gridbase/shared';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { ListPicker } from '@/components/records/pickers';
import { RatingInput } from '@/components/records/rating';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { localTime, TIME_LIMITS } from '@/lib/dates';
import { cn } from '@/lib/utils';

type Next = 'down' | 'right';

interface PickerEditorProps {
  field: Field;
  tableId: string;
  value: CellValue;
  label: string;
  style: CSSProperties;
  /** What was typed so far, to search for or as a rating. */
  search: string;
  onSearch: (text: string) => void;
  /** Lists call this for each change, the others at most once. */
  onChange: (value: CellValue) => void;
  /** Called once. */
  onClose: (next?: Next) => void;
  /** Gets the focus back. */
  returnTo: RefObject<HTMLElement | null>;
}

export const isRating = ({ type, options }: Field) =>
  type === 'NUMBER' && options.format === 'rating';

const overCell =
  'absolute z-20 rounded-none border-0 bg-background px-3 text-sm outline-2 -outline-offset-2 outline-blue-600';

/** For cells that are not typed as a text. Placed over the active cell. */
export function PickerEditor(props: PickerEditorProps) {
  if (isRating(props.field)) return <RatingEditor {...props} />;
  switch (props.field.type) {
    case 'MULTISELECT':
    case 'USER':
    case 'LINK':
      return <ListEditor {...props} />;
    default:
      return <NativeEditor {...props} />;
  }
}

function ListEditor({ style, onClose, returnTo, ...props }: PickerEditorProps) {
  const [cell, setCell] = useState<HTMLElement | null>(null);
  return (
    <>
      <div
        ref={setCell}
        className="pointer-events-none absolute z-20 outline-2 -outline-offset-2 outline-blue-600"
        style={style}
      />
      {cell && (
        <Popover
          open
          onOpenChange={(open, { reason }) => {
            if (open) return;
            onClose();
            if (reason === 'escape-key') returnTo.current?.focus({ preventScroll: true });
          }}
        >
          <PopoverContent
            anchor={cell}
            finalFocus={returnTo}
            aria-label={props.label}
            className="w-72 gap-0 p-0"
          >
            <ListPicker {...props} onDone={onClose} />
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}

function RatingEditor({
  field,
  value,
  label,
  style,
  search,
  onChange,
  onClose,
}: PickerEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  const max = field.options.max ?? DEFAULT_RATING;
  const typed = useRef('');
  const [stars, setStars] = useState(() => {
    const first = search ? parseCell(field, search) : undefined;
    return (first === undefined ? value : first) as number | null;
  });

  useEffect(() => {
    typed.current = search;
    const radios = ref.current?.querySelectorAll('input') ?? [];
    const checked = [...radios].find((radio) => radio.checked);
    (checked ?? radios[0])?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, []);

  function close(next?: Next, save = true) {
    if (closed.current) return;
    closed.current = true;
    if (save && stars !== value) onChange(stars);
    onClose(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Escape') close(undefined, false);
    else if (event.key === 'Enter') close('down');
    else if (event.key === 'Tab') close('right');
    else if (event.key === 'Backspace' || event.key === 'Delete') setStars(null);
    else if (/^\d$/.test(event.key)) {
      // 1 and then 0 is 10, if there are so many stars.
      const together = parseCell(field, typed.current + event.key);
      const next = together === undefined ? parseCell(field, event.key) : together;
      typed.current = event.key;
      if (next !== undefined) setStars(next as number | null);
    } else return;
    event.preventDefault();
  }

  return (
    <div
      ref={ref}
      className={cn(overCell, 'flex items-center px-2')}
      style={{ ...style, minWidth: max * 24 + 16 }}
      onKeyDown={onKeyDown}
      // Some browsers take the focus away with a click on a star, which would close this.
      onMouseDown={(event) => event.preventDefault()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <RatingInput name="cell-rating" label={label} max={max} value={stars} onChange={setStars} />
    </div>
  );
}

/** The browser's own pickers for dates and options. */
function NativeEditor({ field, value, label, style, onChange, onClose }: PickerEditorProps) {
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const closed = useRef(false);
  const text =
    field.type === 'DATETIME' && typeof value === 'string' ? localTime(value) : String(value ?? '');

  useEffect(() => {
    const element = ref.current;
    element?.focus({ preventScroll: true });
    try {
      element?.showPicker();
    } catch {
      // Not supported everywhere. The field still works without the popup.
    }
  }, []);

  function close(next?: Next, save = true) {
    const element = ref.current;
    if (closed.current || !element) return;
    closed.current = true;
    // Comparing the text keeps the parts of a moment that the field does not show.
    if (save && element.validity.valid && element.value !== text) {
      const picked = field.type === 'DATETIME' ? parseCell(field, element.value) : element.value;
      if (picked !== undefined) onChange(picked || null);
    }
    onClose(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    // The grid must not react to keys meant for the picker.
    event.stopPropagation();
    if (event.key === 'Escape') close(undefined, false);
    else if (event.key === 'Enter' && field.type !== 'SELECT') close('down');
    else if (event.key === 'Tab') close('right');
    else return;
    event.preventDefault();
  }

  const common = {
    ref,
    'aria-label': label,
    defaultValue: text,
    onKeyDown,
    onBlur: () => close(),
    className: overCell,
  };
  if (field.type === 'DATE') {
    return <input {...common} type="date" style={style} min="0001-01-01" max="9999-12-31" />;
  }
  if (field.type === 'DATETIME') {
    return (
      <input
        {...common}
        type="datetime-local"
        style={{ ...style, minWidth: 220 }}
        // Without it, a time with seconds would count as wrong.
        step={text.length > 16 ? 1 : undefined}
        {...TIME_LIMITS}
      />
    );
  }
  return (
    <NativeSelect {...common} style={style} onChange={() => close()}>
      <option value="" />
      {field.choices.map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.name}
        </option>
      ))}
    </NativeSelect>
  );
}
