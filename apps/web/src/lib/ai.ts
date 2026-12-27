import type { AiModel } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from './api';

export const aiModels: Record<AiModel, string> = {
  'claude-opus-5-6': 'Claude Opus 5.6: best answers',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6: costs less',
  'claude-haiku-5-5': 'Claude Haiku 5.5: costs least',
};

/** How a workspace uses Claude. */
export const useAi = (workspaceId: string | undefined) =>
  useQuery({
    queryKey: ['ai', workspaceId],
    queryFn: () => api.getAi(workspaceId!),
    enabled: workspaceId !== undefined,
  });

/** Ends requests early that nobody waits for anymore, because each one costs money. */
export function useCancel() {
  const controller = useRef<AbortController>(null);
  const cancel = () => controller.current?.abort();
  useEffect(() => () => controller.current?.abort(), []);
  return {
    cancel,
    /** Also ends the request before. */
    newSignal: () => {
      cancel();
      controller.current = new AbortController();
      return controller.current.signal;
    },
  };
}
