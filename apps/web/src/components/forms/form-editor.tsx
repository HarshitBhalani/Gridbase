'use client';

import type {
  Field,
  FormContent,
  FormDetail,
  FormQuestion,
  OpenForm,
  TableSummary,
} from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ExternalLink, ListPlus, Menu, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { tableQuery } from '@/components/interfaces/element-settings';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { ShareDialog } from '@/components/share-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { useAutosave } from '@/lib/use-autosave';
import { useSidebar } from '@/lib/use-sidebar';
import { cn } from '@/lib/utils';
import { FormView } from './form-view';
import { formPath, NewFormDialog } from './new-form-dialog';

interface FormEditorProps {
  baseId: string;
  tables: TableSummary[];
  forms: FormDetail[];
  form: FormDetail;
}

export function FormEditor({ baseId, tables, forms, form }: FormEditorProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const table = useQuery(tableQuery(form.tableId));
  const [content, setContent] = useState(form.content);
  const [preview, setPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const sidebar = useSidebar();

  const setForms = (change: (forms: FormDetail[]) => FormDetail[]) =>
    queryClient.setQueryData<FormDetail[]>(['forms', baseId], (data) => data && change(data));
  const setForm = (changes: Partial<FormDetail>) =>
    setForms((all) =>
      all.map((other) => (other.id === form.id ? { ...other, ...changes } : other)),
    );
  const { waiting, error, retry } = useAutosave(content, (next) => {
    // Coming back must show the latest version, even while it is still being saved.
    setForm({ content: next });
    return api.updateForm(form.id, { content: next });
  });

  async function remove() {
    await api.remove('forms', form.id);
    // The page of all forms goes on to the first one, so this one must be gone before.
    setForms((all) => all.filter(({ id }) => id !== form.id));
    router.replace(`/app/bases/${baseId}/forms`);
    void queryClient.invalidateQueries({ queryKey: ['forms', baseId] });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Show or hide the forms"
          onClick={sidebar.toggle}
        >
          <Menu />
        </Button>
        <label className="mx-1 flex cursor-pointer items-center gap-2 text-sm">
          <Switch checked={preview} onChange={setPreview} />
          Preview
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {error ? (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              Not saved. {error}
              <Button variant="outline" size="sm" onClick={retry}>
                Try again
              </Button>
            </p>
          ) : (
            <p role="status" className="px-1 text-sm text-muted-foreground">
              {waiting ? 'Saving…' : form.token ? 'Open for answers' : 'Closed'}
            </p>
          )}
          {form.token && (
            <a
              href={`/form/${form.token}`}
              target="_blank"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <ExternalLink />
              Open form
            </a>
          )}
          <ShareDialog
            name={form.name}
            label="Anyone with the link can answer"
            description="Each answer becomes a new record in the table. People do not need an account, and see nothing of what is in the table."
            path={form.token && `/form/${form.token}`}
            onShare={async (shared) => {
              const { token } = await api.shareForm(form.id, shared);
              setForm({ token });
            }}
          />
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <div {...sidebar.props}>
          <aside className="flex w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-background p-2">
            <Button
              variant="ghost"
              className="h-9 justify-start gap-2.5 px-2 font-normal"
              onClick={() => setCreating(true)}
            >
              <ListPlus />
              Create a form
            </Button>
            <nav aria-label="Forms" className="flex flex-col gap-0.5">
              {forms.map(({ id, name }) => (
                <Link
                  key={id}
                  href={formPath(baseId, id)}
                  aria-current={id === form.id ? 'page' : undefined}
                  className={cn(
                    'truncate rounded-md px-2 py-2 text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
                    id === form.id && 'bg-accent font-medium',
                  )}
                >
                  {name}
                </Link>
              ))}
            </nav>
          </aside>
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto bg-muted/60 p-3 sm:p-8">
          <div className="relative mx-auto max-w-xl overflow-hidden rounded-2xl border bg-background p-5 shadow-sm sm:p-10">
            <QueryState query={table}>
              {({ name, fields }) =>
                preview ? (
                  <FormView
                    form={toOpenForm(form.name, content, fields)}
                    onSend={() =>
                      Promise.reject(new Error('This is a preview, so nothing was sent.'))
                    }
                  />
                ) : (
                  <div className="flex flex-col gap-5">
                    <div className="flex items-center gap-1.5">
                      <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">
                        {form.name}
                      </h1>
                      <ItemMenu
                        chevron
                        kind="form"
                        name={form.name}
                        deleteWarning="Its link stops working. The records stay."
                        onRename={async (next) => {
                          await api.rename('forms', form.id, next);
                          setForm({ name: next });
                        }}
                        onDelete={remove}
                      />
                    </div>
                    <p className="-mt-3 text-sm text-muted-foreground">
                      Answers go to the table “{name}”.
                    </p>
                    <Text
                      label="Description"
                      placeholder="What is this form about?"
                      max={5000}
                      value={content.description}
                      onChange={(description) => setContent({ ...content, description })}
                    />
                    <Questions
                      fields={fields}
                      questions={content.questions}
                      onChange={(questions) => setContent({ ...content, questions })}
                    />
                    <Text
                      label="Shown after sending"
                      placeholder="Thank you."
                      max={1000}
                      value={content.thanks}
                      onChange={(thanks) => setContent({ ...content, thanks })}
                    />
                  </div>
                )
              }
            </QueryState>
          </div>
        </div>
      </div>
      <NewFormDialog open={creating} onOpenChange={setCreating} baseId={baseId} tables={tables} />
    </div>
  );
}

/** The server does the same for people who open the form. */
function toOpenForm(name: string, content: FormContent, fields: Field[]): OpenForm {
  const { description, thanks, questions } = content;
  return {
    name,
    description,
    thanks,
    questions: questions.flatMap(({ fieldId, label, help, required }) => {
      const field = fields.find(({ id }) => id === fieldId);
      if (!field) return [];
      const { id, type, choices } = field;
      return [{ id, type, choices, help, required, label: label.trim() || field.name }];
    }),
  };
}

interface TextProps {
  label: string;
  placeholder: string;
  max: number;
  value: string;
  onChange: (value: string) => void;
}

function Text({ label, placeholder, max, value, onChange }: TextProps) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <textarea
        rows={1}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        className="field-sizing-content max-h-80 min-h-10 w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

interface QuestionsProps {
  fields: Field[];
  questions: FormQuestion[];
  onChange: (questions: FormQuestion[]) => void;
}

function Questions({ fields, questions, onChange }: QuestionsProps) {
  const known = questions.flatMap((question) => {
    const field = fields.find(({ id }) => id === question.fieldId);
    return field ? [{ question, field }] : [];
  });
  // From here on, without those whose field is gone.
  const list = known.map(({ question }) => question);
  const left = fields.filter(
    ({ id, type }) => type !== 'FILES' && !list.some(({ fieldId }) => fieldId === id),
  );

  function move(index: number, by: number) {
    const moved = list[index]!;
    onChange(list.toSpliced(index, 1).toSpliced(index + by, 0, moved));
  }

  return (
    <>
      <ul aria-label="Questions" className="flex flex-col gap-3">
        {known.map(({ question, field }, index) => {
          const change = (changes: Partial<FormQuestion>) =>
            onChange(list.with(index, { ...question, ...changes }));
          return (
            <li key={field.id} className="flex flex-col gap-1 rounded-xl border p-3">
              <input
                aria-label={`Question for ${field.name}`}
                value={question.label}
                maxLength={200}
                placeholder={field.name}
                className="w-full rounded-md bg-transparent px-1.5 py-1 font-medium outline-none placeholder:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                onChange={(event) => change({ label: event.target.value })}
              />
              <input
                aria-label={`Help for ${field.name}`}
                value={question.help}
                maxLength={500}
                placeholder="Add a hint"
                className="w-full rounded-md bg-transparent px-1.5 py-1 text-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onChange={(event) => change({ help: event.target.value })}
              />
              <div className="flex items-center gap-0.5 pl-1.5">
                <span className="mr-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <FieldIcon type={field.type} />
                  <span className="truncate">{field.name}</span>
                </span>
                <label className="mr-2 flex cursor-pointer items-center gap-2 text-sm">
                  Required
                  <Switch
                    checked={question.required}
                    onChange={(required) => change({ required })}
                  />
                </label>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${field.name} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${field.name} down`}
                  disabled={index === known.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Do not ask for ${field.name}`}
                  onClick={() => onChange(list.toSpliced(index, 1))}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {left.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" className="self-start" />}>
            <Plus />
            Add a question
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 w-auto min-w-48">
            {left.map((field) => (
              <DropdownMenuItem
                key={field.id}
                onClick={() =>
                  onChange([...list, { fieldId: field.id, label: '', help: '', required: false }])
                }
              >
                <FieldIcon type={field.type} />
                {field.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
