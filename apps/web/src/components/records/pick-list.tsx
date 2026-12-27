import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface Pick {
  key: string;
  name: string;
  chosen?: boolean;
  /** How it looks, if that is more than its name. */
  content?: ReactNode;
  onPick: () => void;
}

interface PickListProps {
  label: string;
  placeholder: string;
  search: string;
  onSearch: (text: string) => void;
  /** With a line between them. */
  groups: Pick[][];
  /** Set while the results still belong to an older text, so that Enter does not pick those. */
  outdated?: boolean;
  /** Stands below the results. */
  note?: ReactNode;
  /** Enter with nothing to pick, or Tab. */
  onDone: (next: 'down' | 'right') => void;
}

/** A list to search in, for one hand on the keyboard: arrow keys and Enter pick. */
export function PickList(props: PickListProps) {
  const { label, placeholder, search, onSearch, groups, outdated, note, onDone } = props;
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const picks = groups.flat();
  /** Where the arrow keys went. */
  const [moved, setMoved] = useState<number>();
  // Without a text, Enter closes the list instead of changing something by accident.
  const first = search.trim() ? picks.findIndex(({ chosen }) => !chosen) : -1;
  const active = moved === undefined ? first : Math.min(moved, picks.length - 1);
  const idOf = (index: number) => `${id}-${index}`;

  useEffect(() => {
    if (active >= 0)
      document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, active]);

  function type(text: string) {
    setMoved(undefined);
    onSearch(text);
  }

  function pick({ onPick }: Pick) {
    if (search) type('');
    onPick();
  }

  function onKeyDown(event: KeyboardEvent) {
    // While composing text (Hindi, Japanese, ...), keys belong to the input method.
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      if (picks.length > 0) setMoved(Math.max(0, Math.min(active + step, picks.length - 1)));
    } else if (event.key === 'Enter') {
      const item = picks[active];
      if (item) {
        if (!outdated) pick(item);
      } else if (!search.trim()) onDone('down');
    } else if (event.key === 'Tab' && !event.shiftKey) onDone('right');
    else return;
    event.preventDefault();
  }

  let index = 0;
  return (
    <div className="flex min-h-0 flex-col">
      <input
        ref={inputRef}
        role="combobox"
        aria-label={label}
        aria-expanded
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? idOf(active) : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
        className="h-9 shrink-0 border-b bg-transparent px-2.5 text-base outline-none md:text-sm"
        value={search}
        onChange={(event) => type(event.target.value)}
        // Letters can be there already that were typed before the list was open.
        onFocus={({ target }) => target.setSelectionRange(target.value.length, target.value.length)}
        onKeyDown={onKeyDown}
      />
      <div
        id={id}
        role="listbox"
        aria-label={label}
        aria-multiselectable
        className="max-h-64 min-h-0 overflow-y-auto p-1"
        // The focus stays in the field.
        onMouseDown={(event) => event.preventDefault()}
      >
        {groups
          .filter((group) => group.length > 0)
          .map((group, position) => (
            <div key={position} role="group" className={cn(position > 0 && 'mt-1 border-t pt-1')}>
              {group.map((item) => {
                const at = index++;
                return (
                  <div
                    key={item.key}
                    id={idOf(at)}
                    role="option"
                    aria-label={item.name}
                    aria-selected={item.chosen ?? false}
                    className={cn(
                      'flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1.5 hover:bg-accent',
                      at === active && 'bg-accent',
                    )}
                    onClick={() => pick(item)}
                  >
                    {item.content ?? <span className="truncate">{item.name}</span>}
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      {note && <div className="px-2.5 pb-2.5 text-muted-foreground">{note}</div>}
    </div>
  );
}
