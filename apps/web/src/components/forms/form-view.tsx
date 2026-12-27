'use client';

import {
  DEFAULT_RATING,
  MAX_ANSWER_LENGTH,
  parseCell,
  type AnswerInput,
  type CellValue,
  type OpenForm,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useId, useState, type ComponentProps, type FormEvent } from 'react';
import { RatingInput } from '@/components/records/rating';
import { ChoiceChip } from '@/components/records/values';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { TIME_LIMITS } from '@/lib/dates';
import { tintAt } from '@/lib/tints';

type Question = OpenForm['questions'][number];

interface FormViewProps {
  form: OpenForm;
  onSend: (answer: AnswerInput) => Promise<unknown>;
}

/** A form as people see it who fill it in. */
export function FormView({ form, onSend }: FormViewProps) {
  const [round, setRound] = useState(0);
  const send = useMutation({ mutationFn: onSend });
  const { name, description, thanks, questions } = form;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = questions.map((question) => [question.id, answerOf(question, data)] as const);
    const website = String(data.get('website') ?? '');
    send.mutate({ values: Object.fromEntries(values), website: website || undefined });
  }

  if (send.isSuccess) {
    return (
      <div role="status" className="flex flex-col items-start gap-4">
        <CircleCheck className="size-8 text-emerald-600 dark:text-emerald-400" />
        <p className="text-lg wrap-anywhere whitespace-pre-wrap">{thanks || 'Sent.'}</p>
        <Button
          variant="outline"
          onClick={() => {
            send.reset();
            setRound(round + 1);
          }}
        >
          Send another answer
        </Button>
      </div>
    );
  }
  return (
    <form key={round} onSubmit={onSubmit} className="flex flex-col gap-7">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">{name}</h1>
        {description && (
          <p className="wrap-anywhere whitespace-pre-wrap text-foreground/80">{description}</p>
        )}
      </header>
      {questions.map((question) => (
        <Answer key={question.id} question={question} />
      ))}
      {questions.length === 0 && (
        <p className="text-muted-foreground">This form has no questions yet.</p>
      )}
      {/* Out of sight. Only programs that fill in everything answer this one. */}
      <div aria-hidden className="absolute -left-[200vw]">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {send.error && (
        <p role="alert" className="text-sm text-destructive">
          {send.error.message}
        </p>
      )}
      {questions.length > 0 && (
        <Button type="submit" size="lg" className="self-start" disabled={send.isPending}>
          {send.isPending ? 'Sending…' : 'Send'}
        </Button>
      )}
    </form>
  );
}

function answerOf(question: Question, data: FormData): CellValue {
  const { id, type } = question;
  const text = String(data.get(id) ?? '');
  if (type === 'CHECKBOX') return text !== '';
  if (type === 'MULTISELECT') {
    const chosen = data.getAll(id).map(String);
    return chosen.length > 0 ? chosen : null;
  }
  if (type === 'SELECT') return text || null;
  // The browser has checked it already. If something gets through, the server says what is wrong.
  return parseCell(question, text) ?? (text || null);
}

const textInputs: Partial<Record<string, ComponentProps<'input'>>> = {
  email: { type: 'email', autoComplete: 'email' },
  url: { type: 'url', placeholder: 'https://' },
  phone: { type: 'tel', autoComplete: 'tel' },
};

/** What the browser needs to know about an answer that is typed. */
function inputFor({ type, options }: Question): ComponentProps<'input'> {
  if (type === 'DATE') return { type: 'date', min: '0001-01-01', max: '9999-12-31' };
  if (type === 'DATETIME') return { type: 'datetime-local', ...TIME_LIMITS };
  if (type === 'TEXT') return { maxLength: 1000, ...textInputs[options.format ?? ''] };
  if (options.format === 'duration') {
    return {
      type: 'text',
      placeholder: '1:30',
      pattern: '\\s*\\d+(:[0-5]?\\d){0,2}\\s*',
      title: 'Hours and minutes, such as 1:30',
    };
  }
  return { type: 'number', step: 'any' };
}

/** Stands next to a number, to say what it means. */
const unitOf = ({ type, options: { format, currency } }: Question) =>
  type !== 'NUMBER' ? undefined : format === 'percent' ? '%' : currency;

function Answer({ question }: { question: Question }) {
  const { id: name, type, label, help, required, choices, options } = question;
  const id = useId();
  const [stars, setStars] = useState<number | null>(null);
  const [ticked, setTicked] = useState(0);
  const isGroup = type === 'MULTISELECT' || options.format === 'rating';
  const unit = unitOf(question);
  const common = {
    id,
    name,
    required,
    'aria-describedby': help ? `${id}-help` : undefined,
  };
  const Title = isGroup ? 'span' : 'label';
  const title = (
    <Title
      {...(isGroup ? { id: `${id}-title` } : { htmlFor: id })}
      className="font-medium wrap-anywhere"
    >
      {label}
      {required && (
        <span aria-hidden className="text-destructive">
          {' '}
          *
        </span>
      )}
    </Title>
  );
  const hint = help && (
    <p
      id={`${id}-help`}
      className="text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground"
    >
      {help}
    </p>
  );
  if (type === 'CHECKBOX') {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-2.5">
          <input {...common} type="checkbox" className="mt-1 size-4 shrink-0 accent-blue-600" />
          {title}
        </div>
        {hint}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {title}
      {hint}
      {type === 'SELECT' ? (
        <NativeSelect {...common} defaultValue="" className="h-10 text-base sm:text-sm">
          <option value="">Choose…</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </NativeSelect>
      ) : type === 'MULTISELECT' ? (
        <div
          role="group"
          aria-labelledby={`${id}-title`}
          aria-describedby={common['aria-describedby']}
          className="flex flex-col gap-2 py-1"
        >
          {choices.map((choice, index) => (
            <label key={choice.id} className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                name={name}
                value={choice.id}
                // One is enough.
                required={required && ticked === 0}
                className="size-4 shrink-0 accent-blue-600"
                onChange={({ target }) => setTicked(ticked + (target.checked ? 1 : -1))}
              />
              <ChoiceChip name={choice.name} tint={tintAt(index)} />
            </label>
          ))}
        </div>
      ) : type === 'NUMBER' && options.format === 'rating' ? (
        <RatingInput
          name={name}
          label={label}
          max={options.max ?? DEFAULT_RATING}
          value={stars}
          onChange={setStars}
          required={required}
          describedBy={common['aria-describedby']}
          className="flex-wrap [&_svg]:size-7"
        />
      ) : type === 'TEXT' && !textInputs[options.format ?? ''] ? (
        <Textarea
          {...common}
          rows={1}
          maxLength={MAX_ANSWER_LENGTH}
          className="min-h-10 px-3 py-2"
        />
      ) : (
        <div className="flex items-center gap-2">
          <Input {...common} className="h-10" {...inputFor(question)} />
          {unit && <span className="text-muted-foreground">{unit}</span>}
        </div>
      )}
    </div>
  );
}
