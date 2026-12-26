import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth-form';

export const metadata: Metadata = { title: 'Create account · Gridbase' };

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
  return <AuthForm mode="signup" next={(await searchParams).next} />;
}
