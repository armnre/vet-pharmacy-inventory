import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, Loader2, MessageSquareText, Phone, ShieldCheck, UserCog } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { requestOtp, verifyOtp } from '../lib/auth.functions';
import { saveToken } from '../lib/session';
import { fa, normDigits } from '../lib/jalali';
import { AuthLayout, BrandHeader } from '../components/Brand';

export const Route = createFileRoute('/login')({
  ssr: false,
  head: () => ({ meta: [{ title: 'ورود · انبار دارویی' }] }),
  component: Login,
});

function Login() {
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const clean = normDigits(phone).replace(/\D/g, '');
  const valid = /^09\d{9}$/.test(clean);

  const send = useMutation({
    mutationFn: () => requestOtp({ data: { phone: clean } }),
    onSuccess: r => {
      setSent(r.demoCode ?? '');
      setCode('');
      setWait(60);
    },
    onError: e => toast.error(e.message),
  });
  const verify = useMutation({
    mutationFn: (c: string) => verifyOtp({ data: { phone: clean, code: c } }),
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
    onError: e => {
      toast.error(e.message);
      setCode('');
    },
  });
  const onCode = (v: string) => {
    const c = normDigits(v).replace(/\D/g, '').slice(0, 6);
    setCode(c);
    if (c.length === 6) verify.mutate(c);
  };

  return (
    <AuthLayout>
      <BrandHeader subtitle={sent === null ? 'برای ورود، شماره موبایل خود را وارد کنید' : `کد ۶ رقمی به ${fa(clean)} ارسال شد`} />
      <div className="mt-8 rounded-[28px] border bg-card/90 p-5 shadow-xl backdrop-blur">
        {sent === null ? (
          <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (valid) send.mutate(); }}>
            <label htmlFor="phone" className="text-sm font-semibold">شماره موبایل</label>
            <div className="relative">
              <Phone className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input id="phone" dir="ltr" autoComplete="tel" inputMode="tel" autoFocus value={phone} onChange={e => setPhone(e.target.value)} placeholder="09xx xxx xxxx" className="h-14 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 pr-12 text-center text-lg tracking-widest" />
            </div>
            {phone && !valid && <p className="text-xs text-destructive">شماره باید ۱۱ رقم و با ۰۹ شروع شود</p>}
            <Button type="submit" disabled={send.isPending || !valid} className="h-14 w-full rounded-2xl text-base">
              {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageSquareText className="h-5 w-5" />} دریافت کد ورود
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            {sent && (
              <div className="rounded-2xl bg-warning-soft p-3 text-center text-sm text-warning">
                حالت دمو: کد روی صفحه نمایش داده می‌شود · کد: <b dir="ltr" className="font-mono text-base">{sent}</b>
              </div>
            )}
            <Input aria-label="کد ورود" dir="ltr" autoComplete="one-time-code" inputMode="numeric" autoFocus value={code} onChange={e => onCode(e.target.value)} disabled={verify.isPending} className="h-16 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 text-center font-mono text-3xl tracking-[.7em]" />
            <Button onClick={() => verify.mutate(code)} disabled={verify.isPending || code.length < 6} className="h-14 w-full rounded-2xl text-base">
              {verify.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />} ورود
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="flex items-center gap-1 font-semibold text-primary" onClick={() => setSent(null)}>
                <ArrowRight className="h-4 w-4" /> تغییر شماره
              </button>
              <button type="button" disabled={wait > 0 || send.isPending} className="font-semibold text-primary disabled:text-muted-foreground" onClick={() => send.mutate()}>
                {wait > 0 ? `ارسال مجدد تا ${fa(wait)} ثانیه` : 'ارسال مجدد کد'}
              </button>
            </div>
          </div>
        )}
      </div>
      <Link to="/admin" className="mx-auto mt-5 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        <UserCog className="h-4 w-4" /> ورود مدیر سیستم با نام کاربری
      </Link>
    </AuthLayout>
  );
}
