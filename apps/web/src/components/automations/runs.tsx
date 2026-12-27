import type { AutomationRun } from '@gridbase/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const REFRESH = 5000;
const events = { created: 'Created', changed: 'Changed', deleted: 'Deleted' };

const runsKey = (automationId: string) => ['runs', automationId];

/** Starts a run by hand, and shows it in the list at once. */
export function useStartRun(automationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (start: () => Promise<AutomationRun>) => start(),
    onSuccess: () => {
      const refresh = () => queryClient.invalidateQueries({ queryKey: runsKey(automationId) });
      // Most answers come within a second.
      setTimeout(() => void refresh(), 1000);
      return refresh();
    },
  });
}

function resultOf({ status, answer, problem, nextAttemptAt }: AutomationRun) {
  if (status === 'DONE') return problem ?? `Sent. The answer was ${answer}`;
  if (status === 'FAILED') return problem ?? 'Failed';
  if (!problem || !nextAttemptAt) return 'Sending…';
  return `${problem}. Next try at ${new Date(nextAttemptAt).toLocaleTimeString()}`;
}

/** What an automation has done lately. */
export function Runs({ automationId, canRepeat }: { automationId: string; canRepeat: boolean }) {
  const { data: runs } = useQuery({
    queryKey: runsKey(automationId),
    queryFn: () => api.listRuns(automationId),
    refetchInterval: REFRESH,
  });
  const repeat = useStartRun(automationId);
  if (!runs) return null;
  return (
    <section aria-label="Runs" className="flex flex-col gap-3">
      <h2 className="font-semibold">Runs</h2>
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing was sent yet. Runs are listed here for 7 days.
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-background">
          {runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
              <span className="w-44 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                {new Date(run.createdAt).toLocaleString()}
              </span>
              <span className="min-w-48 flex-1 text-sm">
                <span className={cn('block', run.status === 'FAILED' && 'text-destructive')}>
                  {resultOf(run)}
                </span>
                <span className="text-muted-foreground">
                  {run.test && 'Test. '}
                  {events[run.event]}: {run.recordCount}{' '}
                  {run.recordCount === 1 ? 'record' : 'records'}
                  {run.attempts > 1 && `, ${run.attempts} attempts`}
                </span>
              </span>
              {canRepeat && run.status !== 'WAITING' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={repeat.isPending}
                  onClick={() => repeat.mutate(() => api.repeatRun(automationId, run.id))}
                >
                  Send again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {repeat.error && (
        <p role="alert" className="text-sm text-destructive">
          {repeat.error.message}
        </p>
      )}
    </section>
  );
}
