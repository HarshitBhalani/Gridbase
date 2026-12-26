import { useRef, useState, type MouseEvent } from 'react';

const LARGE = '(width >= 48rem)';

/** A panel beside the page. On small screens it lies over the page and starts closed. */
export function useSidebar() {
  const ref = useRef<HTMLDivElement>(null);
  /** Undefined until the button is used. */
  const [open, setOpen] = useState<boolean>();
  return {
    toggle: () => setOpen(ref.current?.offsetWidth === 0),
    props: {
      ref,
      className:
        'absolute inset-y-0 left-0 z-40 shadow-lg md:static md:shadow-none ' +
        (open === undefined ? 'hidden md:flex' : open ? 'flex' : 'hidden'),
      // Going somewhere uncovers the page again.
      onClick: (event: MouseEvent<HTMLElement>) => {
        const link = (event.target as HTMLElement).closest('a');
        if (link && !matchMedia(LARGE).matches) setOpen(undefined);
      },
    },
  };
}
