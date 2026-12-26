import type { ElementData, PageElement } from '@gridbase/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ComponentProps } from 'react';
import { useSettled } from '@/components/grid/view';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ElementCard } from './element-card';
import { heightClasses, toViewElement } from './elements';

const TYPING_PAUSE = 300;

interface LiveElementProps extends Pick<ComponentProps<typeof ElementCard>, 'onOpen'> {
  baseId: string;
  element: PageElement;
}

/** An element as it is set up right now, with the records that it would show. */
export function LiveElement({ element, ...props }: LiveElementProps) {
  if (element.type === 'text') {
    const { title, text } = element;
    const shown = title || text ? element : { ...element, text: 'Empty text' };
    return <ElementCard element={shown} loadMore={() => Promise.reject()} />;
  }
  return <LiveData element={element} {...props} />;
}

function LiveData({
  baseId,
  element,
  onOpen,
}: LiveElementProps & { element: Exclude<PageElement, { type: 'text' }> }) {
  // What only changes the look does not need new records.
  const wanted = JSON.stringify({
    ...element,
    title: '',
    width: 12,
    ...('height' in element && { height: 'medium' }),
    ...('shape' in element && { shape: 'column' }),
    ...('editable' in element && { editable: false }),
  });
  const settled = useSettled(wanted, TYPING_PAUSE);
  const { data, error } = useQuery({
    queryKey: ['element', baseId, settled],
    queryFn: () => api.readElement(baseId, { element: JSON.parse(settled) as PageElement }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  if (!data && !error) {
    return (
      <div
        aria-busy
        className={cn(
          'rounded-xl border bg-card',
          'height' in element ? heightClasses[element.height] : 'h-31',
        )}
      />
    );
  }
  const shown: ElementData = data ?? { kind: 'broken', reason: error!.message };
  return (
    <ElementCard
      element={toViewElement(element, shown)}
      onOpen={onOpen}
      loadMore={(cursor) => api.readElement(baseId, { element, cursor })}
    />
  );
}
