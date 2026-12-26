import { MAX_TEXT_LENGTH, type CellValue, type Field } from '@gridbase/shared';
import type { FocusEvent, KeyboardEvent } from 'react';
import { NativeSelect } from './native-select';

interface CellProps {
  field: Field;
  value: CellValue;
  label: string;
  onChange: (value: CellValue) => void;
}

const inputTypes = { TEXT: 'text', NUMBER: 'number', DATE: 'date' } as const;
const cellClass =
  'h-9 w-full bg-transparent px-3 text-sm outline-none focus:ring-2 focus:ring-ring focus:ring-inset';

/** An editable cell. Typed values are saved on Enter or when leaving the cell; Escape undoes. */
export function Cell({ field, value, label, onChange }: CellProps) {
  if (field.type === 'CHECKBOX') {
    return (
      <input
        type="checkbox"
        aria-label={label}
        className="mx-3 block size-4"
        checked={value === true}
        onChange={(event) => onChange(event.target.checked)}
      />
    );
  }
  if (field.type === 'SELECT') {
    return (
      <NativeSelect
        aria-label={label}
        className="h-9 rounded-none border-0 bg-transparent"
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
    );
  }

  const { type } = field;
  const saved = String(value ?? '');

  function save(event: FocusEvent<HTMLInputElement>) {
    const input = event.target;
    if (!input.validity.valid) {
      input.value = saved;
    } else if (input.value !== saved) {
      const text = input.value;
      onChange(text === '' ? null : type === 'NUMBER' ? Number(text) : text);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter also confirms text in input methods for Hindi, Japanese and others.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') event.currentTarget.value = saved;
    if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
  }

  return (
    <input
      // A new saved value replaces what the input shows.
      key={saved}
      type={inputTypes[type]}
      step={type === 'NUMBER' ? 'any' : undefined}
      min={type === 'DATE' ? '0001-01-01' : undefined}
      max={type === 'DATE' ? '9999-12-31' : undefined}
      maxLength={type === 'TEXT' ? MAX_TEXT_LENGTH : undefined}
      aria-label={label}
      className={cellClass}
      defaultValue={saved}
      onBlur={save}
      onKeyDown={onKeyDown}
    />
  );
}
