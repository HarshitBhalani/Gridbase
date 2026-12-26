import type { Metadata } from 'next';
import { InterfaceViewer } from '@/components/interfaces/interface-viewer';

export const metadata: Metadata = {
  title: 'Shared with Gridbase',
  // Only for people who were given the link.
  robots: { index: false, follow: false },
};

export default async function SharedPage({ params, searchParams }: PageProps<'/share/[token]'>) {
  const { token } = await params;
  const { page } = await searchParams;
  return (
    <main className="h-dvh">
      <InterfaceViewer
        path={`shared/${encodeURIComponent(token)}`}
        missing={
          <p role="alert" className="p-6">
            This link does not work any more. Ask for a new one.
          </p>
        }
        pageId={typeof page === 'string' ? page : undefined}
      />
    </main>
  );
}
