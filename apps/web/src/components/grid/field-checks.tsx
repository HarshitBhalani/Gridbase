import type { Field } from '@gridbase/shared';
import { FieldIcon } from './field-icon';

interface FieldChecksProps {
  /** Says what the fields are chosen for. */
  legend: string;
  fields: Field[];
  /** The IDs of the chosen fields. */
  value: string[];
  onChange: (value: string[]) => void;
}

/** A checkbox for each field. */
export function FieldChecks({ legend, fields, value, onChange }: FieldChecksProps) {
  return (
    <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
      <legend className="mb-2 text-muted-foreground">{legend}</legend>
      {fields.map((field) => (
        <label key={field.id} className="flex min-w-0 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-blue-600"
            checked={value.includes(field.id)}
            onChange={({ target }) =>
              onChange(
                target.checked ? [...value, field.id] : value.filter((other) => other !== field.id),
              )
            }
          />
          <FieldIcon field={field} />
          <span className="truncate">{field.name}</span>
        </label>
      ))}
    </fieldset>
  );
}
