import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, LogIn, Smartphone, User } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { passwordSignIn } from '../lib/auth.functions';
import { saveToken } from '../lib/session';
import { AuthLayout, BrandHeader } from '../components/Brand';

export const Route = createFileRoute('/admin')({
  ssr: false,
  head: () => ({ meta: [{ title: 'ورود مدیر · انبار دارویی' }] }),
  component: AdminLogin,
});

function AdminLogin() {
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const login = useMutation({
    mutationFn: () => passwordSignIn({ data: { username, password } }),
    onSuccess: r => {
      saveToken(r.token);
      let next: string | null = null;
      try {
        next = sessionStorage.getItem('vet_next');
        sessionStorage.removeItem('vet_next');
      } catch {
        next = null;
      }
      if (next && next.startsWith('/') && !next.startsWith('//')) window.location.replace(next);
      else nav({ to: '/' });
    },
    onError: e => setError(e.message),
  });

  return (
    <AuthLayout>
      <BrandHeader subtitle="پنل مدیریت سیستم" />
      <form
        className="mt-8 space-y-4 rounded-[28px] border bg-card/90 p-5 shadow-xl backdrop-blur"
        onSubmit={e => {
          e.preventDefault();
          setError('');
          login.mutate();
        }}
      >
        <div className="space-y-2">
          <label htmlFor="u" className="text-sm font-semibold">نام کاربری</label>
          <div className="relative">
            <User className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input id="u" dir="ltr" autoComplete="username" autoCapitalize="none" autoFocus value={username} onChange={e => setUsername(e.target.value)} className="h-14 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 pr-12 text-base" />
          </div>
        </div>
        <div className="space-y-2">
          <label htmlFor="p" className="text-sm font-semibold">رمز عبور</label>
          <div className="relative">
            <Lock className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input id="p" dir="ltr" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="h-14 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 px-12 text-base" />
            <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'پنهان کردن رمز' : 'نمایش رمز'} className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground">
              {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm font-semibold text-destructive">{error}</p>}
        <Button type="submit" disabled={login.isPending || !username || !password} className="h-14 w-full rounded-2xl text-base">
          {login.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <LogIn className="h-5 w-5 -scale-x-100" />} ورود به پنل
        </Button>
      </form>
      <Link to="/login" className="mx-auto mt-5 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        <Smartphone className="h-4 w-4" /> ورود کارکنان با شماره موبایل
      </Link>
    </AuthLayout>
  );
}
