import { Rail } from '@/components/rail';

export default function BaseLayout({ children }: LayoutProps<'/app'>) {
  return (
    <div className="flex h-dvh">
      <Rail />
      {children}
    </div>
  );
}
