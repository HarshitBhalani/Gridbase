import type { CellValue, Field } from '@gridbase/shared';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { NativeSelect } from '@/components/ui/native-select';

interface PickerEditorProps {
  field: Field;
  value: CellValue;
  label: string;
  style: CSSProperties;
  /** Called once. `value` is undefined when nothing should change. */
  onClose: (value: CellValue | undefined, next?: 'down' | 'right') => void;
}

/** The browser's own date and option pickers, placed over the active cell. */
export function PickerEditor({ field, value, label, style, onClose }: PickerEditorProps) {
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const closed = useRef(false);

  useEffect(() => {
    const element = ref.current;
    element?.focus({ preventScroll: true });
    try {
      element?.showPicker();
    } catch {
      // Not supported everywhere. The field still works without the popup.
    }
  }, []);

  function close(next?: 'down' | 'right', save = true) {
    const element = ref.current;
    if (closed.current || !element) return;
    closed.current = true;
    onClose(save && element.validity.valid ? element.value || null : undefined, next);
  }

  function onKeyDown(event: KeyboardEvent) {
    // The grid must not react to keys meant for the picker.
    event.stopPropagation();
    if (event.key === 'Escape') close(undefined, false);
    else if (event.key === 'Enter' && field.type === 'DATE') close('down');
    else if (event.key === 'Tab') close('right');
    else return;
    event.preventDefault();
  }

  const common = {
    ref,
    'aria-label': label,
    defaultValue: String(value ?? ''),
    onKeyDown,
    onBlur: () => close(),
    style,
  };
  const className =
    'absolute z-20 rounded-none border-0 bg-background px-3 text-sm outline-2 -outline-offset-2 outline-blue-600';

  if (field.type === 'DATE') {
    return (
      <input {...common} type="date" min="0001-01-01" max="9999-12-31" className={className} />
    );
  }
  return (
    <NativeSelect {...common} className={className} onChange={() => close()}>
      <option value="" />
      {field.choices.map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.name}
        </option>
      ))}
    </NativeSelect>
  );
}
