import {
  AUTOMATION_EVENTS,
  AUTOMATION_RUNS_PER_DAY,
  RECORDS_PER_RUN,
  type AutomationDetail,
  type AutomationEvent,
  type AutomationSettings,
  type TableDetail,
  type UpdateAutomationInput,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CopyButton } from '@/components/copy-button';
import { FieldIcon } from '@/components/grid/field-icon';
import { FilterEditor } from '@/components/grid/filter-editor';
import { sameFilter, toFilter, toFilterDraft, type FilterDraft } from '@/components/grid/view';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { examplePayload } from './payload';
import { useStartRun } from './runs';

const eventNames: Record<AutomationEvent, string> = {
  created: 'a record is added',
  changed: 'a record is changed',
  deleted: 'a record is deleted',
};

const VERIFY = `import { Webhook } from 'standardwebhooks';

const webhook = new Webhook(process.env.GRIDBASE_SECRET);
// Throws an error when the request is not from Gridbase.
const { type, data } = webhook.verify(rawBody, request.headers);`;

type Draft = Omit<AutomationSettings, 'filter'> & { filter: FilterDraft };

const sameSettings = (a: AutomationSettings, b: AutomationSettings) =>
  a.event === b.event &&
  a.url === b.url &&
  a.fieldIds.join() === b.fieldIds.join() &&
  sameFilter(a.filter, b.filter);

interface AutomationFormProps {
  automation: AutomationDetail;
  table: TableDetail;
  onUpdate: (changes: UpdateAutomationInput) => Promise<unknown>;
}

/** Nothing here takes effect before it is saved, because records leave Gridbase then. */
export function AutomationForm({ automation, table, onUpdate }: AutomationFormProps) {
  const { enabled, settings, secret, stopped } = automation;
  const { fields } = table;
  // Without changes, this shows what the server has.
  const [draft, setDraft] = useState<Draft>();
  const shown = draft ?? { ...settings, filter: toFilterDraft(settings.filter) };
  const { event, fieldIds, filter, url } = shown;
  const change = (part: Partial<Draft>) => setDraft({ ...shown, ...part });

  const isKnown = (fieldId: string) => fields.some(({ id }) => id === fieldId);
  const next: AutomationSettings = {
    event,
    fieldIds: event === 'changed' ? fieldIds.filter(isKnown) : [],
    filter: toFilter(filter, fields),
    url: url.trim(),
  };
  const isNew = !sameSettings(next, settings);
  const isBroken = !draft && isNew;
  // Leaving such a condition out would send more records than anyone expects.
  const isIncomplete =
    filter.conditions.filter(({ fieldId }) => isKnown(fieldId)).length >
    (next.filter?.conditions.length ?? 0);

  async function store(changes?: UpdateAutomationInput) {
    if (isIncomplete) throw new Error('A condition is not complete. Finish it or remove it.');
    await onUpdate({ ...changes, settings: next });
    // Whatever was typed in the meantime stays.
    setDraft((now) => (now === draft ? undefined : now));
  }
  const save = useMutation({
    mutationFn: (turn?: 'on' | 'off') =>
      turn === 'off' ? onUpdate({ enabled: false }) : store(turn && { enabled: true }),
  });
  const test = useStartRun(automation.id);
  const isBusy = save.isPending || test.isPending;
  const error = save.error ?? test.error;

  return (
    <form
      aria-label="Settings"
      className="flex flex-col gap-6 rounded-2xl border bg-background p-4 shadow-sm sm:p-6"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        test.reset();
        save.mutate(undefined);
      }}
    >
      <label className="flex cursor-pointer items-center justify-between gap-4 font-medium">
        {enabled ? 'This automation is on' : 'This automation is off'}
        <Switch
          checked={enabled}
          disabled={isBusy}
          onChange={(checked) => {
            test.reset();
            save.mutate(checked ? 'on' : 'off');
          }}
        />
      </label>
      {stopped && (
        <Problem>
          It was turned off because it failed too often. Check the address, then turn it on again.
        </Problem>
      )}
      {isBroken && (
        <Problem>
          A field or choice that was used here has been deleted. Check the settings, then save them.
        </Problem>
      )}

      <Step title="When">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            <NativeSelect
              aria-label="When"
              value={event}
              onChange={({ target }) => change({ event: target.value as AutomationEvent })}
            >
              {AUTOMATION_EVENTS.map((name) => (
                <option key={name} value={name}>
                  {eventNames[name]}
                </option>
              ))}
            </NativeSelect>
          </span>
          in the table “{table.name}”
        </div>
        {event === 'changed' && (
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
            <legend className="mb-2 text-muted-foreground">
              Only when one of these fields changes. Without a choice, any field counts.
            </legend>
            {fields.map(({ id, name, type }) => (
              <label key={id} className="flex min-w-0 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-blue-600"
                  checked={fieldIds.includes(id)}
                  onChange={({ target }) =>
                    change({
                      fieldIds: target.checked
                        ? [...fieldIds, id]
                        : fieldIds.filter((other) => other !== id),
                    })
                  }
                />
                <FieldIcon type={type} />
                <span className="truncate">{name}</span>
              </label>
            ))}
          </fieldset>
        )}
      </Step>

      <Step title="Only if">
        <div className="flex flex-col gap-2 overflow-x-auto p-0.5">
          <FilterEditor
            fields={fields}
            filter={filter}
            onChange={(conditions) => change({ filter: conditions })}
            empty="Every record counts. Add a condition to leave some out."
          />
        </div>
      </Step>

      <Step title="Send the records to">
        <Input
          type="url"
          inputMode="url"
          aria-label="Address"
          placeholder="https://example.com/webhook"
          maxLength={2000}
          autoComplete="off"
          value={url}
          onChange={({ target }) => change({ url: target.value })}
        />
        <p className="text-muted-foreground">
          If that fails, it is tried again four times within three hours. An automation can run{' '}
          {AUTOMATION_RUNS_PER_DAY.toLocaleString()} times a day, with up to {RECORDS_PER_RUN}{' '}
          records each time.
        </p>
        <Details summary="What is sent">
          <p className="text-muted-foreground">
            A POST request with JSON like this. Any answer from 200 to 299 means that it arrived.
          </p>
          <Code label="Example of a request">{examplePayload(event, table)}</Code>
        </Details>
        <Details summary="Make sure a request is real">
          <p className="text-muted-foreground">
            Every request is signed with this secret, as described on{' '}
            <a
              href="https://www.standardwebhooks.com"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              standardwebhooks.com
            </a>
            . Keep it on your server.
          </p>
          <div className="flex items-center gap-2">
            <Input
              readOnly
              aria-label="Signing secret"
              value={secret}
              onFocus={({ target }) => target.select()}
            />
            <CopyButton text={secret} label="Copy the signing secret" />
          </div>
          <Code label="Example of a check">{VERIFY}</Code>
        </Details>
      </Step>

      {error && <Problem>{error.message}</Problem>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!(isNew || isIncomplete) || isBusy}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          onClick={() => {
            save.reset();
            test.mutate(async () => {
              if (isNew || isIncomplete) await store();
              return api.testAutomation(automation.id);
            });
          }}
        >
          <Send />
          {isNew ? 'Save and send a test' : 'Send a test'}
        </Button>
        {draft && isNew && <p className="text-sm text-muted-foreground">Not saved yet</p>}
      </div>
    </form>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 text-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Details({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer font-medium">{summary}</summary>
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </details>
  );
}

function Code({ label, children }: { label: string; children: string }) {
  return (
    <pre
      aria-label={label}
      // So that it can be scrolled with the keyboard.
      tabIndex={0}
      className="max-h-80 overflow-auto rounded-lg border bg-muted/60 p-3 text-xs leading-5"
    >
      <code>{children}</code>
    </pre>
  );
}
