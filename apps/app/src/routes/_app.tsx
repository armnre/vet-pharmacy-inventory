import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Pill } from 'lucide-react';
import { Skeleton } from '@project/components/ui/skeleton';
import { SessionProvider, clearToken, readToken, useMe, type Me } from '../lib/session';
import { AppShell } from '../components/AppShell';

export const Route = createFileRoute('/_app')({
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  const nav = useNavigate();
  const [token] = useState(readToken);
  const me = useMe(token);
  useEffect(() => {
    if (!token || me.isError) {
      clearToken();
      nav({ to: '/login' });
    }
  }, [token, me.isError, nav]);
  if (!me.data) return <Splash />;
  if (!me.data.allowed.length)
    return <div className="grid min-h-dvh place-items-center p-8 text-center text-muted-foreground">هیچ محلی به حساب شما تخصیص داده نشده است. با مدیر سیستم تماس بگیرید.</div>;
  return (
    <SessionProvider token={token} me={me.data as Me}>
      <AppShell>
        <Outlet />
      </AppShell>
    </SessionProvider>
  );
}

function Splash() {
  return (
    <div className="mx-auto max-w-xl space-y-4 p-5">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Pill className="h-5 w-5" />
        </div>
        <Skeleton className="h-6 w-40" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map(i => (
          <Skeleton key={i} className="h-28 rounded-[20px]" />
        ))}
      </div>
      <Skeleton className="h-40 rounded-[18px]" />
    </div>
  );
}
