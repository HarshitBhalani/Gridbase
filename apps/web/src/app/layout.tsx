import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Gridbase',
  description: 'Open-source data workspace for developers, built on PostgreSQL.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
