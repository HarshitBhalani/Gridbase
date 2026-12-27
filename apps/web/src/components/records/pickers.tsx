import {
  LINKS_PER_CELL,
  MAX_SEARCH_LENGTH,
  showCell,
  type CellValue,
  type Field,
  type Reference,
} from '@gridbase/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react';
import { useSettled } from '@/components/grid/view';
import { api } from '@/lib/api';
import { baseQuery, tableQuery } from '@/lib/tables';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';
import { PickList, type Pick } from './pick-list';
import { ChoiceChip, Person } from './values';

const TYPING_PAUSE = 250;

interface PickerProps<T extends CellValue> {
  field: Field;
  /** The table of the field. */
  tableId: string;
  label: string;
  value: T;
  search: string;
  onSearch: (text: string) => void;
  /** Called for each change. The list stays open. */
  onChange: (value: T) => void;
  onDone: (next?: 'down' | 'right') => void;
}

/** For the types whose cells are filled in from a list to search in. */
export function ListPicker(props: PickerProps<CellValue>) {
  switch (props.field.type) {
    case 'MULTISELECT':
      return <ChoicePicker {...(props as PickerProps<string[] | null>)} />;
    case 'USER':
      return <MemberPicker {...(props as PickerProps<Reference | null>)} />;
    default:
      return <RecordPicker {...(props as PickerProps<Reference[] | null>)} />;
  }
}

const isIn = (name: string, search: string) =>
  name.toLowerCase().includes(search.trim().toLowerCase());

function ChoicePicker({ field, value, onChange, ...props }: PickerProps<string[] | null>) {
  const chosen = new Set(value);
  const picks = field.choices.flatMap(({ id, name }, index): Pick[] => {
    if (!isIn(name, props.search)) return [];
    const isChosen = chosen.has(id);
    return [
      {
        key: id,
        name,
        chosen: isChosen,
        content: (
          <>
            <span
              className={cn(
                'grid size-4 shrink-0 place-items-center rounded border border-foreground/40',
                isChosen && 'border-blue-600 bg-blue-600 text-white',
              )}
            >
              {isChosen && <Check className="size-3" strokeWidth={3} />}
            </span>
            <ChoiceChip name={name} tint={tintAt(index)} />
          </>
        ),
        onPick: () => {
          // In the order in which the choices are listed.
          const next = field.choices
            .map((choice) => choice.id)
            .filter((other) => (other === id ? !isChosen : chosen.has(other)));
          onChange(next.length > 0 ? next : null);
        },
      },
    ];
  });
  return (
    <PickList
      {...props}
      placeholder="Find a choice"
      groups={[picks]}
      note={picks.length === 0 && (field.choices.length > 0 ? 'Nothing found.' : 'No choices yet.')}
    />
  );
}

/** The people of the workspace that a table belongs to. */
export function useMembers(tableId: string) {
  const { data: table } = useQuery(tableQuery(tableId));
  const { data: base } = useQuery({
    ...baseQuery(table?.baseId ?? ''),
    enabled: table !== undefined,
  });
  const workspaceId = base?.workspaceId ?? '';
  return useQuery({
    queryKey: ['team', workspaceId],
    queryFn: () => api.getTeam(workspaceId),
    enabled: base !== undefined,
  });
}

const Removable = <X aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />;

function MemberPicker({ tableId, value, onChange, ...props }: PickerProps<Reference | null>) {
  const { data, error } = useMembers(tableId);
  const others = (data?.members ?? []).filter(
    ({ id, name, email }) => id !== value?.id && isIn(`${name} ${email}`, props.search),
  );
  const chosen: Pick[] =
    value && isIn(value.name, props.search)
      ? [
          {
            key: value.id,
            name: value.name,
            chosen: true,
            content: (
              <>
                <Person person={value} />
                {Removable}
              </>
            ),
            onPick: () => onChange(null),
          },
        ]
      : [];
  const picks = others.map(({ id, name, email }): Pick => ({
    key: id,
    name,
    content: (
      <>
        <Person person={{ id, name }} />
        <span className="ml-auto max-w-1/2 truncate text-xs text-muted-foreground">{email}</span>
      </>
    ),
    onPick: () => {
      onChange({ id, name });
      props.onDone();
    },
  }));
  return (
    <PickList
      {...props}
      placeholder="Find a person"
      groups={[chosen, picks]}
      note={
        error
          ? error.message
          : !data
            ? 'Loading…'
            : chosen.length + picks.length === 0 && 'Nobody found.'
      }
    />
  );
}

function RecordPicker({ field, value, onChange, ...props }: PickerProps<Reference[] | null>) {
  const { search, onDone } = props;
  const { tableId = '', single = false } = field.options;
  const queryClient = useQueryClient();
  const linked = value ?? [];
  const wanted = useSettled(search.trim().slice(0, MAX_SEARCH_LENGTH), TYPING_PAUSE);
  const table = useQuery(tableQuery(tableId));
  const [first] = table.data?.fields ?? [];
  const found = useQuery({
    queryKey: ['link-records', tableId, wanted],
    queryFn: () => api.queryRecords(tableId, { search: wanted || undefined }, null),
    placeholderData: keepPreviousData,
    // Records can change at any time.
    staleTime: 0,
    gcTime: 0,
  });
  const outdated = found.isPlaceholderData || wanted !== search.trim();

  const isFull = !single && linked.length >= LINKS_PER_CELL;
  function add(record: Reference) {
    onChange(single ? [record] : [...linked, record]);
    if (single) onDone();
  }
  const create = useMutation({
    mutationFn: async (name: string) => {
      const [record] = await api.createRecords(tableId, [{ values: { [first!.id]: name } }]);
      return { id: record!.id, name };
    },
    onSuccess: (record) => {
      add(record);
      void queryClient.invalidateQueries({ queryKey: ['link-records', tableId] });
    },
  });

  const chosen = linked
    .filter(({ name }) => isIn(name, search))
    .map(({ id, name }): Pick => ({
      key: id,
      name,
      chosen: true,
      content: (
        <>
          <span className="truncate font-medium">{name}</span>
          {Removable}
        </>
      ),
      onPick: () => {
        const next = linked.filter((other) => other.id !== id);
        onChange(next.length > 0 ? next : null);
      },
    }));
  const known = new Set(linked.map(({ id }) => id));
  const others = (first ? (found.data?.records ?? []) : [])
    .filter(({ id }) => !known.has(id) && !isFull)
    .map(({ id, values }): Pick => {
      const name = showCell(first!, values[first!.id] ?? null) || 'Unnamed record';
      return { key: id, name, onPick: () => add({ id, name }) };
    });

  const typed = search.trim();
  const exists = [...chosen, ...others].some(
    ({ name }) => name.toLowerCase() === typed.toLowerCase(),
  );
  const canCreate =
    typed !== '' && first?.type === 'TEXT' && !exists && !outdated && !isFull && !create.isPending;
  const createPick: Pick = {
    key: 'create',
    name: `Create “${typed}”`,
    content: (
      <>
        <Plus aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">Create “{typed}”</span>
      </>
    ),
    onPick: () => create.mutate(typed),
  };

  const error = create.error ?? found.error ?? table.error;
  const more = (found.data?.total ?? 0) > (found.data?.records.length ?? 0);
  return (
    <PickList
      {...props}
      placeholder={table.data ? `Find a record in ${table.data.name}` : 'Find a record'}
      groups={[chosen, others, canCreate ? [createPick] : []]}
      outdated={outdated || create.isPending}
      note={
        error ? (
          <span role="alert" className="text-destructive">
            {error.message}
          </span>
        ) : isFull ? (
          `A cell can hold up to ${LINKS_PER_CELL} records.`
        ) : create.isPending ? (
          'Creating…'
        ) : !found.data || !table.data ? (
          'Loading…'
        ) : chosen.length + others.length === 0 && !canCreate && !outdated ? (
          'No records found.'
        ) : (
          more && 'There are more records. Type to find them.'
        )
      }
    />
  );
}
