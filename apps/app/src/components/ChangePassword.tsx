import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { changeMyPassword } from '../lib/admin.functions';
import { useSession } from '../lib/session';

export function ChangePassword() {
  const { token } = useSession();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ current: '', username: '', password: '', repeat: '' });
  const [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: () => changeMyPassword({ data: { token, current: f.current, username: f.username, password: f.password } }),
    onSuccess: () => {
      toast.success('نام کاربری و رمز عبور به‌روزرسانی شد');
      setOpen(false);
      setF({ current: '', username: '', password: '', repeat: '' });
    },
    onError: e => setErr(e.message),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (f.username.trim().length < 3) return setErr('نام کاربری حداقل ۳ کاراکتر باشد');
    if (f.password.length < 8) return setErr('رمز عبور حداقل ۸ کاراکتر باشد');
    if (f.password !== f.repeat) return setErr('تکرار رمز عبور یکسان نیست');
    save.mutate();
  };
  const field = (k: keyof typeof f, label: string, type = 'password', ac = 'new-password') => (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <Input dir="ltr" type={type} autoComplete={ac} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} className="h-12 rounded-xl" />
    </label>
  );
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex w-full items-center gap-4 rounded-[18px] border bg-card p-4 text-right shadow-sm transition active:scale-[.99]">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary"><KeyRound className="h-6 w-6" /></span>
        <span className="min-w-0 flex-1">
          <b className="block">امنیت حساب</b>
          <span className="text-sm text-muted-foreground">تغییر نام کاربری و رمز عبور</span>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="max-w-sm rounded-3xl">
          <DialogHeader><DialogTitle>تغییر نام کاربری و رمز</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="space-y-3">
            {field('current', 'رمز فعلی', 'password', 'current-password')}
            {field('username', 'نام کاربری جدید', 'text', 'username')}
            {field('password', 'رمز جدید (حداقل ۸ کاراکتر)')}
            {field('repeat', 'تکرار رمز جدید')}
            {err && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm font-semibold text-destructive">{err}</p>}
            <Button type="submit" disabled={save.isPending} className="h-12 w-full rounded-xl">
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} ذخیره
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
