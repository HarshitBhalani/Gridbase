import { useEffect, useRef, useState } from 'react';

const PAUSE = 700;

/** Saves a value shortly after it stops changing, and what is left when the page is closed. */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>) {
  const [saved, setSaved] = useState(value);
  const [error, setError] = useState<string>();
  /** Requests run one after the other, so an older value never replaces a newer one. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef({ value, saved, save });
  useEffect(() => {
    latest.current = { value, saved, save };
  });

  function flush() {
    const { value: next, save: send } = latest.current;
    queue.current = queue.current
      .then(() => send(next))
      .then(
        () => {
          setSaved(() => next);
          setError(undefined);
        },
        (reason: Error) => setError(reason.message),
      );
  }

  const waiting = value !== saved;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(flush, PAUSE);
    return () => clearTimeout(timer);
  }, [value, waiting]);
  useEffect(
    () => () => {
      const { value: next, saved: last, save: send } = latest.current;
      if (next !== last) void queue.current.then(() => send(next)).catch(() => {});
    },
    [],
  );
  useEffect(() => {
    if (!waiting) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [waiting]);

  return { waiting, error, retry: flush };
}
