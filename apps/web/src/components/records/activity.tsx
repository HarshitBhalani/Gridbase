import {
  can,
  HISTORY_DAYS,
  MAX_COMMENT_LENGTH,
  MAX_SHOWN_ACTIVITY,
  numberOptionsOf,
  showNumber,
  timeText,
  valueTypeOf,
  type ChangedCell,
  type Field,
  type RecordChange,
  type RecordComment,
  type ShownValue,
  type WorkspaceRole,
} from '@gridbase/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSession } from '@/components/account';
import { FieldIcon } from '@/components/grid/field-icon';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/dates';
import { tintOf } from '@/lib/tints';
import { cn } from '@/lib/utils';

const MINUTE = 60_000;
/** There is only one record panel at a time. */
const SECTION_ID = 'record-activity';

interface ActivityOf {
  tableId: string;
  recordId: string;
}

const activityKey = ({ tableId, recordId }: ActivityOf) => ['activity', tableId, recordId];

const useActivity = (record: ActivityOf) =>
  useQuery({
    queryKey: activityKey(record),
    queryFn: () => api.getActivity(record.tableId, record.recordId),
    // Others may have written something since.
    staleTime: 0,
  });

/** Moves on every minute, so that "1 minute ago" does not stay there for an hour. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** How many comments there are. Leads to them where they are below the fields. */
export function CommentCount(record: ActivityOf) {
  const count = useActivity(record).data?.comments.length ?? 0;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="lg:hidden"
      aria-label={count > 0 ? `Go to comments (${count})` : 'Go to comments'}
      title="Comments"
      onClick={() => {
        const section = document.getElementById(SECTION_ID);
        section?.scrollIntoView();
        section?.focus({ preventScroll: true });
      }}
    >
      <MessageSquare />
      {count > 0 && count}
    </Button>
  );
}

interface ActivityProps extends ActivityOf {
  fields: Field[];
  role: WorkspaceRole;
}

/** What people wrote about a record, and who changed what. */
export function Activity({ fields, role, ...record }: ActivityProps) {
  const { data, error, refetch } = useActivity(record);
  const [shown, setShown] = useState<'comments' | 'history'>('comments');
  const now = useNow();
  const count = data?.comments.length ?? 0;
  const tab = (value: typeof shown, label: string) => (
    <Button
      variant={shown === value ? 'secondary' : 'ghost'}
      size="sm"
      aria-pressed={shown === value}
      onClick={() => setShown(value)}
    >
      {label}
    </Button>
  );
  return (
    <section
      id={SECTION_ID}
      tabIndex={-1}
      aria-label="Comments and history"
      className="flex flex-col gap-5 border-t p-5 outline-none lg:w-88 lg:shrink-0 lg:overflow-y-auto lg:border-t-0 lg:border-l"
    >
      <div className="flex gap-1">
        {tab('comments', count > 0 ? `Comments (${count})` : 'Comments')}
        {tab('history', 'History')}
      </div>
      {data ? (
        shown === 'comments' ? (
          <Comments
            key={record.recordId}
            {...record}
            comments={data.comments}
            role={role}
            now={now}
          />
        ) : (
          <History changes={data.changes} fields={fields} now={now} />
        )
      ) : error ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground">
          Loading…
        </p>
      )}
    </section>
  );
}

interface EntryProps {
  /** Null when it is not known any more. */
  by: string | null;
  at: string;
  now: number;
  /** Stands next to the time. */
  aside?: ReactNode;
  children: ReactNode;
}

/** What someone wrote or did. */
function Entry({ by, at, now, aside, children }: EntryProps) {
  const name = by || 'Someone';
  return (
    <div className="flex gap-2.5">
      <span
        aria-hidden
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold',
          tintOf(name),
        )}
      >
        {[...name][0]!.toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <div className="flex h-6 w-full items-center gap-2">
          <span className="truncate font-medium">{name}</span>
          <time
            dateTime={at}
            title={new Date(at).toLocaleString()}
            className="shrink-0 text-xs text-muted-foreground"
          >
            {timeAgo(at, now)}
          </time>
          {aside}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Texts that were not sent yet, by person and record. Closing the panel does not lose them. */
const drafts = new Map<string, string>();

interface CommentsProps extends ActivityOf {
  comments: RecordComment[];
  role: WorkspaceRole;
  now: number;
}

function Comments({ comments, role, now, ...record }: CommentsProps) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: activityKey(record) });
  const draftKey = `${useSession().data?.user.id} ${record.recordId}`;
  const mayWrite = can(role, 'comment');
  return (
    <>
      {mayWrite && (
        <CommentForm
          label="Write a comment"
          submitLabel="Send"
          initial={drafts.get(draftKey)}
          onType={(text) => drafts.set(draftKey, text)}
          onSubmit={async (text) => {
            await api.addComment(record.tableId, record.recordId, { text });
            drafts.delete(draftKey);
            await refresh();
          }}
        />
      )}
      {comments.length === 0 && <p className="text-muted-foreground">No comments yet.</p>}
      {comments.map((comment) => (
        <Comment
          key={comment.id}
          comment={comment}
          mayChange={mayWrite && comment.mine}
          mayDelete={mayWrite && (comment.mine || can(role, 'manage'))}
          now={now}
          refresh={refresh}
        />
      ))}
      {comments.length >= MAX_SHOWN_ACTIVITY && (
        <p className="text-xs text-muted-foreground">Older comments are not shown.</p>
      )}
    </>
  );
}

/** With the cursor behind the text. */
function focusEnd(field: HTMLTextAreaElement | null) {
  field?.focus();
  field?.setSelectionRange(field.value.length, field.value.length);
}

interface CommentFormProps {
  label: string;
  submitLabel: string;
  initial?: string;
  onType?: (text: string) => void;
  onSubmit: (text: string) => Promise<unknown>;
  /** For a comment that is there already. */
  onCancel?: () => void;
}

function CommentForm(props: CommentFormProps) {
  const { label, submitLabel, initial = '', onType, onSubmit, onCancel } = props;
  const [text, setText] = useState(initial);
  const send = useMutation({ mutationFn: onSubmit, onSuccess: () => setText('') });
  return (
    <form
      className="flex w-full flex-col items-start gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || send.isPending) return;
        // The button is disabled now and cannot keep it.
        event.currentTarget.querySelector('textarea')?.focus();
        send.mutate(text);
      }}
    >
      <Textarea
        ref={onCancel && focusEnd}
        aria-label={label}
        placeholder={label}
        rows={2}
        className="min-h-16"
        value={text}
        maxLength={MAX_COMMENT_LENGTH}
        readOnly={send.isPending}
        onChange={(event) => {
          setText(event.target.value);
          onType?.(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.currentTarget.form?.requestSubmit();
          } else if (event.key === 'Escape' && onCancel) {
            // Otherwise the whole panel closes.
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      {send.error && (
        <p role="alert" className="text-destructive">
          {send.error.message}
        </p>
      )}
      <div className="flex gap-1">
        <Button
          type="submit"
          size="sm"
          title={`${submitLabel} (Ctrl+Enter)`}
          disabled={!text.trim() || send.isPending}
        >
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

interface CommentProps {
  comment: RecordComment;
  mayChange: boolean;
  mayDelete: boolean;
  now: number;
  refresh: () => Promise<void>;
}

function Comment({ comment, mayChange, mayDelete, now, refresh }: CommentProps) {
  const [open, setOpen] = useState<'edit' | 'delete'>();
  const opener = useRef<HTMLButtonElement>(null);
  const remove = useMutation({
    mutationFn: () => api.remove('comments', comment.id),
    onSettled: refresh,
  });
  const close = () => {
    setOpen(undefined);
    opener.current?.focus();
  };
  const action = (value: 'edit' | 'delete', label: string, icon: ReactNode) => (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-expanded={open === value}
      onClick={(event) => {
        opener.current = event.currentTarget;
        setOpen(value);
      }}
    >
      {icon}
    </Button>
  );
  return (
    <article>
      <Entry
        by={comment.by}
        at={comment.createdAt}
        now={now}
        aside={
          <>
            {comment.editedAt && (
              <span
                title={new Date(comment.editedAt).toLocaleString()}
                className="shrink-0 text-xs text-muted-foreground"
              >
                (edited)
              </span>
            )}
            <span className="ml-auto flex shrink-0">
              {mayChange && action('edit', 'Edit comment', <Pencil />)}
              {mayDelete && action('delete', 'Delete comment', <Trash2 />)}
            </span>
          </>
        }
      >
        {open === 'edit' ? (
          <CommentForm
            label="Your comment"
            submitLabel="Save"
            initial={comment.text}
            onSubmit={async (text) => {
              await api.updateComment(comment.id, { text });
              await refresh();
              close();
            }}
            onCancel={close}
          />
        ) : (
          <p className="wrap-anywhere whitespace-pre-wrap">{comment.text}</p>
        )}
        {open === 'delete' && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1">Delete this comment?</span>
            <Button
              variant="destructive"
              size="sm"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </Button>
            <Button variant="ghost" size="sm" onClick={close}>
              Cancel
            </Button>
          </div>
        )}
        {remove.error && (
          <p role="alert" className="text-destructive">
            {remove.error.message}
          </p>
        )}
      </Entry>
    </article>
  );
}

const TOGETHER = 5 * MINUTE;
const DONE = {
  created: 'Added this record',
  deleted: 'Deleted this record',
  restored: 'Restored this record',
};

/** What the same person did within a few minutes. */
function groupsOf(changes: RecordChange[]) {
  const groups: RecordChange[][] = [];
  for (const change of changes) {
    const newest = groups.at(-1)?.[0];
    if (
      newest &&
      newest.by === change.by &&
      Date.parse(newest.at) - Date.parse(change.at) < TOGETHER
    ) {
      groups.at(-1)!.push(change);
    } else groups.push([change]);
  }
  return groups;
}

interface HistoryProps {
  changes: RecordChange[];
  fields: Field[];
  now: number;
}

function History({ changes, fields, now }: HistoryProps) {
  return (
    <>
      <ol className="flex flex-col gap-5">
        {groupsOf(changes).map((group) => {
          const { id, by, at } = group[0]!;
          return (
            <li key={id}>
              <Entry by={by} at={at} now={now}>
                {group.map((change) =>
                  change.action === 'changed' ? (
                    change.cells.map((cell) => {
                      const field = fields.find((other) => other.id === cell.fieldId);
                      return (
                        field && (
                          <Difference key={`${change.id} ${field.id}`} field={field} cell={cell} />
                        )
                      );
                    })
                  ) : (
                    <p key={change.id}>{DONE[change.action]}</p>
                  ),
                )}
              </Entry>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground">
        {changes.length > MAX_SHOWN_ACTIVITY
          ? `Only the newest ${MAX_SHOWN_ACTIVITY} changes are shown.`
          : `Changes are kept for ${HISTORY_DAYS} days.`}
      </p>
    </>
  );
}

function Difference({ field, cell }: { field: Field; cell: ChangedCell }) {
  const [before, after] = excerpts(textOf(field, cell.before), textOf(field, cell.after));
  // The history does not keep long texts whole.
  const isCutBefore = before === after && before.endsWith('…');
  return (
    <div className="flex w-full flex-col items-start gap-1">
      <span className="flex max-w-full items-center gap-1.5 text-muted-foreground">
        <FieldIcon field={field} />
        <span className="truncate">{field.name}</span>
      </span>
      {isCutBefore ? (
        <p>Changed further down in the text</p>
      ) : (
        <p className="wrap-anywhere whitespace-pre-wrap">
          <Shown as="del" text={before} />
          <ArrowRight aria-hidden className="mx-1.5 inline size-3.5 text-muted-foreground" />
          <span className="sr-only">changed to</span>
          <Shown as="ins" text={after} />
        </p>
      )}
    </div>
  );
}

const TINTS = {
  del: 'bg-rose-100 text-rose-900 dark:bg-rose-400/20 dark:text-rose-100',
  ins: 'bg-emerald-100 text-emerald-900 no-underline dark:bg-emerald-400/20 dark:text-emerald-100',
};

/** The value before or after a change. */
function Shown({ as: Tag, text }: { as: 'del' | 'ins'; text: string }) {
  if (!text) return <Tag className="text-muted-foreground no-underline">empty</Tag>;
  return <Tag className={cn('rounded box-decoration-clone px-1', TINTS[Tag])}>{text}</Tag>;
}

/** Like in the grid. The field can have had another type back then. */
function textOf(field: Field, value: ShownValue): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'Checked' : 'Not checked';
  if (typeof value === 'number') return showNumber(value, numberOptionsOf(field));
  return valueTypeOf(field) === 'DATETIME' && /^\d{4}-\d\d-\d\dT/.test(value)
    ? timeText(value)
    : value;
}

const SHOWN_LENGTH = 200;
/** How much of a long text is shown before the first difference. */
const LEAD = 40;

/** Of long texts, only the part where they begin to differ. */
function excerpts(before: string, after: string) {
  // Letters and not UTF-16 units, so that no emoji is cut in half.
  const texts = [[...before], [...after]] as const;
  const [old, now] = texts;
  let start = 0;
  if (Math.max(old.length, now.length) > SHOWN_LENGTH) {
    while (start < old.length && old[start] === now[start]) start++;
    start = Math.max(0, start - LEAD);
  }
  const end = start + SHOWN_LENGTH;
  return texts.map(
    (text) =>
      `${start > 0 ? '…' : ''}${text.slice(start, end).join('')}${text.length > end ? '…' : ''}`,
  ) as [string, string];
}
