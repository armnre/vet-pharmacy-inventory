import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { generateBoxLabels } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { normDigits } from '../../lib/jalali';
import { Qr } from '../ui-bits';

/** Prints blank box labels. Each one is attached to a box when it is sent, so the receiver can scan it. */
export function RawLabels({ onClose }: { onClose: () => void }) {
  const { token } = useSession();
  const [count, setCount] = useState('12');
  const gen = useMutation({ mutationFn: (n: number) => generateBoxLabels({ data: { token, count: n } }), onError: e => toast.error(e.message) });
  const n = Math.min(100, Math.max(1, Number(normDigits(count)) || 1));
  return (
    <div className="space-y-3">
      <div className="no-print space-y-3">
        <p className="text-sm text-muted-foreground">برچسب‌ها را چاپ کنید و روی جعبه‌ها بچسبانید. هنگام ارسال، برچسب همان جعبه اسکن می‌شود.</p>
        <div className="flex gap-2">
          <Input dir="ltr" inputMode="numeric" className="h-12 w-24 rounded-xl text-center" value={count} onChange={e => setCount(e.target.value)} aria-label="تعداد برچسب" />
          <Button className="h-12 flex-1 rounded-xl" disabled={gen.isPending} onClick={() => gen.mutate(n)}>
            {gen.isPending && <Loader2 className="h-4 w-4 animate-spin" />} ساخت {n} برچسب
          </Button>
        </div>
        {gen.data && <Button variant="outline" className="h-12 w-full rounded-xl" onClick={() => window.print()}><Printer className="h-4 w-4" /> چاپ</Button>}
        <Button variant="ghost" className="h-12 w-full" onClick={onClose}>بازگشت</Button>
      </div>
      {gen.data && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {gen.data.map(l => (
            <div key={l.code} className="break-inside-avoid rounded-xl border bg-white p-2 text-center text-black">
              <Qr text={l.qr} />
              <div dir="ltr" className="mt-1 font-mono text-[11px] font-bold">{l.code}</div>
              <div className="text-[10px]">برچسب جعبه</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
