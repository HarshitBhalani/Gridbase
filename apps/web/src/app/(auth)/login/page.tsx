import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth-form';

export const metadata: Metadata = { title: 'Log in · Gridbase' };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  return <AuthForm mode="login" next={(await searchParams).next} />;
}
