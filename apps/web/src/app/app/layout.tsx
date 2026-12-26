import { SignedIn } from '@/components/account';
import { NewBaseProvider } from '@/components/home/new-base';
import { SearchProvider } from '@/components/home/search-dialog';

export default function AppLayout({ children }: LayoutProps<'/app'>) {
  return (
    <SignedIn>
      <SearchProvider>
        <NewBaseProvider>{children}</NewBaseProvider>
      </SearchProvider>
    </SignedIn>
  );
}
