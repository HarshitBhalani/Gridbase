import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RatingInputProps {
  /** Tells the browser which stars belong together. Also used when a form is sent. */
  name: string;
  label: string;
  max: number;
  value: number | null;
  onChange: (value: number | null) => void;
  required?: boolean;
  describedBy?: string;
  className?: string;
}

/** Radio buttons that look like stars. A click on the last filled one clears them. */
export function RatingInput(props: RatingInputProps) {
  const { name, label, max, value, onChange, required, describedBy, className } = props;
  return (
    <span
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
      className={cn('flex items-center text-amber-500 dark:text-amber-400', className)}
    >
      {Array.from({ length: max }, (_, index) => index + 1).map((stars) => (
        <label
          key={stars}
          className="relative cursor-pointer rounded p-0.5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
        >
          <input
            type="radio"
            name={name}
            value={stars}
            aria-label={stars === 1 ? '1 star' : `${stars} stars`}
            required={required}
            className="absolute inset-0 cursor-pointer opacity-0"
            checked={value === stars}
            onChange={() => onChange(stars)}
            onClick={() => value === stars && onChange(null)}
          />
          <Star
            aria-hidden
            className={cn('size-5', stars <= (value ?? 0) ? 'fill-current' : 'opacity-40')}
          />
        </label>
      ))}
    </span>
  );
}
