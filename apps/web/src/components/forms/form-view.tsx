'use client';

import {
  MAX_ANSWER_LENGTH,
  type AnswerInput,
  type CellValue,
  type OpenForm,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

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

function answerOf({ id, type }: Question, data: FormData): CellValue {
  const text = String(data.get(id) ?? '');
  if (type === 'CHECKBOX') return text !== '';
  if (text === '') return null;
  return type === 'NUMBER' ? Number(text) : text;
}

function Answer({ question }: { question: Question }) {
  const { id: name, type, label, help, required, choices } = question;
  const id = useId();
  const common = {
    id,
    name,
    required,
    'aria-describedby': help ? `${id}-help` : undefined,
  };
  const title = (
    <label htmlFor={id} className="font-medium wrap-anywhere">
      {label}
      {required && (
        <span aria-hidden className="text-destructive">
          {' '}
          *
        </span>
      )}
    </label>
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
      ) : type === 'TEXT' ? (
        <textarea
          {...common}
          rows={1}
          maxLength={MAX_ANSWER_LENGTH}
          className="field-sizing-content max-h-80 min-h-10 w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
      ) : (
        <Input
          {...common}
          className="h-10"
          type={type === 'DATE' ? 'date' : 'number'}
          step={type === 'NUMBER' ? 'any' : undefined}
        />
      )}
    </div>
  );
}
