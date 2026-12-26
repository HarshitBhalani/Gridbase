'use client';

import { use } from 'react';
import { InterfaceViewer } from '@/components/interfaces/interface-viewer';
import { NotFound } from '@/components/query-state';

/** A published interface, for the members of its workspace. */
export default function LaunchedPage({
  params,
  searchParams,
}: PageProps<'/app/interfaces/[interfaceId]'>) {
  const { interfaceId } = use(params);
  const { page } = use(searchParams);
  return (
    <main className="h-dvh">
      <InterfaceViewer
        path={`interfaces/${encodeURIComponent(interfaceId)}/view`}
        missing={<NotFound />}
        pageId={typeof page === 'string' ? page : undefined}
      />
    </main>
  );
}
