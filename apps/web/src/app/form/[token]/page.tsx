import type { Metadata } from 'next';
import { OpenFormPage } from '@/components/forms/open-form-page';

export const metadata: Metadata = {
  title: 'Form',
  // Only for people who were given the link.
  robots: { index: false, follow: false },
};

export default async function Page({ params }: PageProps<'/form/[token]'>) {
  return <OpenFormPage token={(await params).token} />;
}
