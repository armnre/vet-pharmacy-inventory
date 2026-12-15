import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Logo } from '../components/Brand';
import { SessionProvider, clearToken, readToken, useMe, type Me } from '../lib/session';
import { AppShell } from '../components/AppShell';
import { DemoBanner } from '../components/DemoBanner';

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
      {(me.data as Me).role === 'admin' && <DemoBanner />}
      <AppShell>
        <Outlet />
      </AppShell>
    </SessionProvider>
  );
}

function Splash() {
  return (
    <div role="status" aria-label="در حال بارگذاری" className="fixed inset-0 grid place-items-center bg-background">
      <div className="flex flex-col items-center">
        <div className="relative">
          <span aria-hidden className="absolute inset-0 animate-ping rounded-[22px] bg-primary/25" />
          <Logo className="relative h-20 w-20 animate-in zoom-in-75 fade-in duration-700" />
        </div>
        <b className="mt-6 text-lg font-extrabold">انبار دارویی دامپزشکی</b>
        <div className="mt-4 h-1 w-40 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-[splash_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}
