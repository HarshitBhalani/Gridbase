import { HomeShell } from '@/components/home/home-shell';

export default function HomeLayout({ children }: LayoutProps<'/app'>) {
  return <HomeShell>{children}</HomeShell>;
}
