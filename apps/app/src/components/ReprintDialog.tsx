import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Printer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { getReprintLabels } from '../lib/labels.functions';
import { useSession } from '../lib/session';
import { fa } from '../lib/jalali';
import { LabelSheet } from './LabelSheet';

type Sheets = Awaited<ReturnType<typeof getReprintLabels>>;

/** C1: reprint preview dialog with copy count for a set of serials at the current location. */
export function ReprintDialog(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  serials: string[];
  defaultOnlyPackages?: boolean;
}) {
  const { q, locInfo } = useSession();
  const [copies, setCopies] = useState(1);
  const [onlyPackages, setOnlyPackages] = useState(props.defaultOnlyPackages ?? false);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const build = useMutation({
    mutationFn: (v: { serials: string[]; copies: number; onlyPackages: boolean }) =>
      getReprintLabels({ data: { ...q, serials: v.serials, copies: v.copies, onlyPackages: v.onlyPackages } }),
    onSuccess: setSheets,
    onError: e => toast.error(e.message),
  });
  useEffect(() => {
    if (props.open) {
      setCopies(1);
      setOnlyPackages(props.defaultOnlyPackages ?? false);
      setSheets(null);
    }
  }, [props.open, props.defaultOnlyPackages]);
  const total = sheets ? sheets.reduce((n, s) => n + s.serials.length, 0) * copies : 0;
  return (
    <Dialog open={props.open} onOpenChange={v => !v && props.onClose()}>
      <DialogContent dir="rtl" className="max-h-[92vh] w-[96%] max-w-3xl overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle>{props.title}</DialogTitle>
        </DialogHeader>
        {!sheets ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {fa(props.serials.length)} بسته در {locInfo.name} انتخاب شده است. پیش‌نمایش برچسب‌ها ساخته می‌شود و چاپ فقط برای بسته‌های همین محل انجام می‌گیرد.
            </p>
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-3 text-sm">
              <span>تعداد نسخه از هر برچسب</span>
              <select aria-label="تعداد نسخه" value={copies} onChange={e => setCopies(Number(e.target.value))} className="h-12 rounded-xl border border-input bg-card px-3">
                {[1, 2, 3, 4, 5, 6, 8, 10].map(n => <option key={n} value={n}>{fa(n)}</option>)}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-3 text-sm">
              <span>فقط برچسب بسته‌ها (بدون برچسب QR بچ)</span>
              <input type="checkbox" aria-label="فقط برچسب بسته‌ها (بدون برچسب QR بچ)" checked={onlyPackages} onChange={e => setOnlyPackages(e.target.checked)} className="h-6 w-6 accent-primary" />
            </label>
            <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!props.serials.length || build.isPending} onClick={() => build.mutate({ serials: props.serials, copies, onlyPackages })}>
              <Printer className="h-5 w-5" /> {build.isPending ? 'در حال ساخت…' : 'ساخت پیش‌نمایش برچسب‌ها'}
            </Button>
          </div>
        ) : (
          <div>
            <div className="no-print mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">پیش‌نمایش: {fa(total)} برچسب ({fa(copies)} نسخه)</span>
              <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheets(null)}>تغییر تنظیمات چاپ</Button>
            </div>
            {sheets.map(s => (
              <LabelSheet key={s.batchCode} {...s} copies={copies} hideCopies />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
