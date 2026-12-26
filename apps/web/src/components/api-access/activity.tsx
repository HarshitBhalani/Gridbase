import type { ApiActivity, ApiKeySummary } from '@gridbase/shared';
import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ActivityProps {
  activity: ApiActivity;
  keys: ApiKeySummary[];
  onRefresh: () => void;
}

export function Activity({ activity, keys, onRefresh }: ActivityProps) {
  const names = new Map(keys.map(({ id, name }) => [id, name]));
  const { usedToday, dailyLimit, requests } = activity;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Requests</h2>
        <Button variant="outline" size="sm" onClick={onRefresh}>
          <RotateCw />
          Refresh
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        This workspace used {usedToday.toLocaleString()} of {dailyLimit.toLocaleString()} requests
        today (UTC). Requests are listed for 7 days, up to the last 100.
      </p>
      {requests.length > 0 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="border-b bg-muted">
              <tr>
                {['Time', 'Key', 'Request', 'Status', 'Duration'].map((heading) => (
                  <th key={heading} scope="col" className="px-3 py-2 font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {requests.map((request) => (
                <tr key={request.id}>
                  <td className="px-3 py-2">{new Date(request.createdAt).toLocaleString()}</td>
                  <td className="max-w-40 truncate px-3 py-2">{names.get(request.keyId)}</td>
                  <td className="max-w-80 truncate px-3 py-2" title={request.path}>
                    <code className="text-xs">
                      {/* Every path starts with the ID of this base. */}
                      {request.method} {request.path.replace(/^.*?\/bases\/[^/]+/, '') || '/'}
                    </code>
                  </td>
                  <td className={cn('px-3 py-2', request.status >= 400 && 'text-destructive')}>
                    {request.status}
                  </td>
                  <td className="px-3 py-2">{request.durationMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
