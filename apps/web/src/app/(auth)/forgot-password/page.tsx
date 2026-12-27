import type { Metadata } from 'next';
import { ForgotPassword } from '@/components/forgot-password';

export const metadata: Metadata = { title: 'Forgot password · Gridbase' };

export default function ForgotPasswordPage() {
  return <ForgotPassword />;
}
