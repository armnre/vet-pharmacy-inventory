import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { MessageSquareText, Pill, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { listDemoUsers, requestOtp, verifyOtp } from '../lib/auth.functions';
import { saveToken } from '../lib/session';
import { ROLE_NAMES, type Role } from '../lib/constants';
import { fa } from '../lib/jalali';

export const Route = createFileRoute('/login')({
  ssr: false,
  head: () => ({ meta: [{ title: 'ورود · انبار دارویی' }] }),
  component: Login,
});

function Login() {
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [demo, setDemo] = useState<string | null>(null);
  const users = useQuery({ queryKey: ['demo-users'], queryFn: () => listDemoUsers() });
  const send = useMutation({
    mutationFn: (p: string) => requestOtp({ data: { phone: p } }),
    onSuccess: r => {
      setDemo(r.demoCode);
      setCode('');
    },
    onError: e => toast.error(e.message),
  });
  const verify = useMutation({
    mutationFn: () => verifyOtp({ data: { phone, code } }),
    onSuccess: r => {
      saveToken(r.token);
      nav({ to: '/' });
    },
    onError: e => toast.error(e.message),
  });

  return (
    <main className="mx-auto min-h-dvh max-w-md px-5 pb-10 pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mb-8 flex items-center gap-3">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
          <Pill className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">انبار دارویی دامپزشکی</h1>
          <p className="text-sm text-muted-foreground">رهگیری بسته‌ها با QR</p>
        </div>
      </div>

      {demo === null ? (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            send.mutate(phone);
          }}
        >
          <label className="text-sm font-semibold">شماره موبایل</label>
          <Input dir="ltr" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="09xxxxxxxxx" className="h-[52px] rounded-2xl border-[1.5px] text-center text-lg tracking-widest" />
          <Button type="submit" disabled={send.isPending || phone.length < 10} className="h-[52px] w-full rounded-2xl text-base">
            <MessageSquareText className="h-5 w-5" /> {send.isPending ? 'در حال ارسال…' : 'دریافت کد پیامکی'}
          </Button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            verify.mutate();
          }}
        >
          <div className="rounded-2xl bg-warning-soft p-4 text-sm text-warning">
            <b>حالت دمو:</b> سرویس پیامک هنوز متصل نیست. کد شما: <b dir="ltr" className="font-mono text-lg">{demo}</b>
          </div>
          <label className="text-sm font-semibold">کد ۴ رقمی ارسال‌شده به {fa(phone)}</label>
          <Input dir="ltr" inputMode="numeric" autoFocus value={code} onChange={e => setCode(e.target.value)} maxLength={4} className="h-[52px] rounded-2xl border-[1.5px] text-center text-2xl tracking-[.6em]" />
          <Button type="submit" disabled={verify.isPending || code.length < 4} className="h-[52px] w-full rounded-2xl text-base">
            <ShieldCheck className="h-5 w-5" /> {verify.isPending ? 'در حال بررسی…' : 'ورود'}
          </Button>
          <Button type="button" variant="ghost" className="h-12 w-full" onClick={() => setDemo(null)}>
            تغییر شماره
          </Button>
        </form>
      )}

      <section className="mt-10">
        <h2 className="mb-1 font-bold">حساب‌های آزمایشی</h2>
        <p className="mb-3 text-sm text-muted-foreground">برای امتحان هر نقش، روی یکی بزنید.</p>
        <div className="space-y-2">
          {users.data?.map(u => (
            <button
              key={u.phone}
              onClick={() => {
                setPhone(u.phone);
                send.mutate(u.phone);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-right shadow-sm transition active:scale-[.99]"
            >
              <span className="min-w-0">
                <b className="block">{u.name}</b>
                <span className="text-xs text-muted-foreground">{ROLE_NAMES[u.role as Role] ?? u.role}</span>
              </span>
              <span dir="ltr" className="font-mono text-xs text-muted-foreground">
                {u.phone}
              </span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
