import { cn } from '@/lib/utils';

interface SwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

/** Put it inside a label, which gives it its name. */
export function Switch({ checked, disabled, onChange }: SwitchProps) {
  return (
    <span className="relative inline-flex shrink-0">
      <input
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 cursor-pointer opacity-0"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none flex h-4.5 w-8 items-center rounded-full p-0.5 transition-colors peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:opacity-50',
          checked ? 'bg-blue-600' : 'bg-foreground/25',
        )}
      >
        <span
          className={cn(
            'size-3.5 rounded-full bg-white shadow-sm transition-transform',
            checked && 'translate-x-3.5',
          )}
        />
      </span>
    </span>
  );
}
