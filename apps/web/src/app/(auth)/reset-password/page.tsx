import type { Metadata } from 'next';
import { ResetPassword } from '@/components/reset-password';

export const metadata: Metadata = {
  title: 'New password · Gridbase',
  // The address contains the secret of the link.
  referrer: 'no-referrer',
};

export default async function ResetPasswordPage({ searchParams }: PageProps<'/reset-password'>) {
  const { token } = await searchParams;
  return <ResetPassword token={typeof token === 'string' ? token : ''} />;
}
