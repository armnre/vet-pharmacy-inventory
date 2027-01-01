import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, ImageIcon, RefreshCw, ShieldAlert, ShieldCheck, Smartphone, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Textarea } from '@project/components/ui/textarea';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { approveStaffDevice, getAttendanceSuspicious, reviewAttendanceEvent } from '../../lib/attendance.functions';
import { ATT_PROOF_NAMES } from '../../lib/attendance';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, EmptyState, ErrorState, LoadingSkeleton, SectionTitle, StatusBadge } from '../ds';
import { Serial, Tag } from '../ui-bits';
import { useConfirm } from '../useConfirm';
import { selCls, type AdminData, type SuspiciousItem } from './types';

const VIA_NAMES: Record<string, string> = { scan: 'اسکن QR', manual: 'ثبت دستی', auto_close: 'بستن خودکار' };

/** Loads a proof through the authenticated media endpoint and turns it into a blob: URL (data: URLs are CSP-blocked). */
async function fetchProof(token: string, eventId: string) {
  const res = await fetch(`/api/media/proof/${encodeURIComponent(eventId)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'دریافت مدرک ناموفق بود');
  }
  const blob = await res.blob();
  const duration = res.headers.get('x-media-duration-sec');
  return {
    kind: res.headers.get('x-media-kind') === 'video' ? 'video' : 'photo',
    size: blob.size,
    durationSec: duration != null && duration !== '' ? Number(duration) : null,
    createdAt: res.headers.get('x-media-created-at') ?? '',
    src: URL.createObjectURL(blob),
  };
}

function ProofViewer({ token, eventId, proofKind, onClose }: { token: string; eventId: string; proofKind: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['attendance', 'proof', token, eventId],
    queryFn: () => fetchProof(token, eventId),
    retry: false,
    gcTime: 0,
  });
  const d = q.data;
  useEffect(() => {
    if (!d?.src) return undefined;
    return () => URL.revokeObjectURL(d.src);
  }, [d?.src]);
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="text-right">مدرک {ATT_PROOF_NAMES[proofKind] ?? 'حضور'}</DialogTitle>
        </DialogHeader>
        {q.isLoading ? (
          <LoadingSkeleton rows={2} />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : d ? (
          <div className="space-y-2.5">
            {d.kind === 'video' ? (
              <video src={d.src} controls playsInline className="max-h-[60dvh] w-full rounded-2xl border bg-black" />
            ) : (
              <img src={d.src} alt={`مدرک ${ATT_PROOF_NAMES[d.kind] ?? 'حضور'}`} className="max-h-[60dvh] w-full rounded-2xl border bg-black object-contain" />
            )}
            <p className="text-caption leading-6 text-muted-foreground">
              ثبت‌شده: {dateTimeFa(d.createdAt)} · حجم: {fa(Math.max(1, Math.round((d.size ?? 0) / 1024)))} کیلوبایت
              {d.durationSec != null ? ` · مدت: ${fa(Math.round(d.durationSec))} ثانیه` : ''}
            </p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Tab «موارد مشکوک»: flagged / outside / low-accuracy / no-GPS events to approve or reject, plus staff devices. */
export function SuspiciousTab({ token, admin }: { token: string; admin: AdminData }) {
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const [locationId, setLocationId] = useState('');
  const [includeReviewed, setIncludeReviewed] = useState(false);
  const [rejecting, setRejecting] = useState<SuspiciousItem | null>(null);
  const [viewing, setViewing] = useState<SuspiciousItem | null>(null);
  const [reason, setReason] = useState('');

  const q = useQuery({
    queryKey: ['attendance', 'suspicious', token, locationId, includeReviewed],
    queryFn: () => getAttendanceSuspicious({ data: { token, locationId: locationId || undefined, includeReviewed } }),
    refetchInterval: 30_000,
  });

  const review = useMutation({
    mutationFn: (v: { id: string; action: 'approve' | 'reject'; note?: string }) => reviewAttendanceEvent({ data: { token, ...v } }),
    onSuccess: (_r, v) => {
      toast.success(v.action === 'approve' ? 'مورد مشکوک تأیید شد' : 'مورد مشکوک رد شد و در لاگ ممیزی ثبت گردید');
      setRejecting(null);
      setReason('');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const device = useMutation({
    mutationFn: (v: { id: string; approved: boolean }) => approveStaffDevice({ data: { token, ...v } }),
    onSuccess: (_r, v) => {
      toast.success(v.approved ? 'دستگاه تأیید شد' : 'تأیید دستگاه لغو شد');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const askApprove = (it: SuspiciousItem) =>
    ask({
      title: 'تأیید این مورد مشکوک؟',
      body: 'این رویداد معتبر علامت می‌خورد و از فهرست بررسی خارج می‌شود. رکورد اصلی حذف نمی‌شود و تصمیم در لاگ ممیزی ثبت می‌گردد.',
      confirm: 'تأیید مورد',
      onConfirm: () => review.mutate({ id: it.id, action: 'approve' }),
    });

  const data = q.data;
  const canManage = data?.canManage ?? admin.canManage;

  return (
    <div>
      <Card className="no-print">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-[200px] flex-1">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">محل</span>
            <select aria-label="محل" className={selCls} value={locationId} onChange={e => setLocationId(e.target.value)}>
              <option value="">همهٔ محل‌های مجاز</option>
              {admin.locations.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-[52px] cursor-pointer items-center gap-2 rounded-2xl border bg-card px-3 text-sm">
            <Switch checked={includeReviewed} onCheckedChange={setIncludeReviewed} aria-label="نمایش بررسی‌شده‌ها" />
            نمایش بررسی‌شده‌ها
          </label>
          <Button type="button" variant="outline" className="h-[52px] rounded-2xl" onClick={() => void q.refetch()}>
            <RefreshCw aria-hidden className="h-4 w-4" /> به‌روزرسانی
          </Button>
        </div>
        {data && (
          <p className="mt-2 text-caption text-muted-foreground">
            {fa(data.openCount)} مورد در انتظار بررسی · موارد خارج از محدوده، دقت پایین، بدون موقعیت و دارای علامت مشکوک اینجا می‌آیند.
          </p>
        )}
      </Card>

      <SectionTitle title="موارد مشکوک" />
      {q.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="مورد مشکوکی برای بررسی نیست">
          اگر علامت‌های ضدتقلب (دستگاه جدید، دستگاه مشترک، جابه‌جایی غیرممکن، دقت مشکوک) یا اسکن خارج از محدوده رخ دهد، اینجا نمایش داده می‌شود.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {data.items.map(it => (
            <Card key={it.id} className={`p-4 ${it.reviewed ? 'opacity-80' : ''}`}>
              <div className="flex flex-wrap items-start gap-3">
                <span aria-hidden className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl ${it.flags.includes('rejected') ? 'bg-danger-soft text-destructive' : 'bg-warning-soft text-warning'}`}>
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm">{it.staffName}</b>
                    <span className="text-caption text-muted-foreground">{it.roleTitle}</span>
                    <Tag tone={it.type === 'in' ? 'ok' : 'info'}>{it.type === 'in' ? 'ورود' : 'خروج'}</Tag>
                    <StatusBadge tone={it.reviewed ? 'success' : 'warning'}>{it.reviewed ? 'بررسی‌شده' : it.statusLabel}</StatusBadge>
                    {it.proofKind && <Tag tone="info">{ATT_PROOF_NAMES[it.proofKind] ?? 'مدرک'} ثبت‌شده</Tag>}
                    {it.reviewed && <Tag tone="muted">{it.correctionReason}</Tag>}
                  </div>
                  <p className="mt-1 text-caption text-muted-foreground">
                    {dateTimeFa(it.at)} · {it.locationName}
                    {it.pointName ? ` · ${it.pointName}` : ''} · {VIA_NAMES[it.createdVia] ?? it.createdVia}
                  </p>
                  {(it.flagLabels.length > 0 || it.statusLabel) && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {it.flagLabels.map(f => (
                        <Tag key={f} tone={f === 'ردشده' ? 'bad' : 'warn'}>
                          {f}
                        </Tag>
                      ))}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
                    {it.accuracy != null && <span>دقت موقعیت: {fa(Math.round(it.accuracy))} متر</span>}
                    {it.distance != null && <span>فاصله از مرکز: {fa(Math.round(it.distance))} متر</span>}
                    {it.inside != null && <span>{it.inside ? 'داخل محدوده' : 'خارج محدوده'}</span>}
                    {it.clientAt && it.clientAt !== it.at && <span>ساعت گوشی: {dateTimeFa(it.clientAt)}</span>}
                  </div>
                  {it.note && <p className="mt-1.5 rounded-xl bg-muted/60 px-3 py-2 text-caption leading-6 text-foreground/80">یادداشت: {it.note}</p>}
                  {it.proofKind && (
                    <div className="no-print mt-2">
                      <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" onClick={() => setViewing(it)}>
                        <ImageIcon aria-hidden className="h-4 w-4" /> مشاهدهٔ {ATT_PROOF_NAMES[it.proofKind] ?? 'عکس یا فیلم'}
                      </Button>
                    </div>
                  )}
                  {it.reviewed && it.reviewedBy && <p className="mt-1 text-caption text-muted-foreground">بررسی‌کننده: {it.reviewedBy}</p>}
                </div>
                {canManage && !it.reviewed && (
                  <div className="no-print flex w-full shrink-0 gap-2 sm:w-auto">
                    <Button type="button" className="h-[52px] flex-1 rounded-2xl sm:flex-none" disabled={review.isPending} onClick={() => askApprove(it)}>
                      <Check aria-hidden className="h-4 w-4" /> تأیید
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-[52px] flex-1 rounded-2xl border-destructive/40 text-destructive sm:flex-none"
                      disabled={review.isPending}
                      onClick={() => {
                        setReason('');
                        setRejecting(it);
                      }}
                    >
                      <X aria-hidden className="h-4 w-4" /> رد
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionTitle title="دستگاه‌های ثبت‌شده" />
      {admin.devices.length === 0 ? (
        <EmptyState icon={Smartphone} title="هنوز دستگاهی ثبت نشده است">
          با اولین اسکن هر کاربر، شناسهٔ مرورگر او به‌عنوان دستگاه در این فهرست ثبت می‌شود.
        </EmptyState>
      ) : (
        <Card className="divide-y p-0">
          {admin.devices.map(d => (
            <div key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                <Smartphone className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-sm">{d.staffName}</b>
                  <Serial>{d.shortHash}</Serial>
                  <Tag tone={d.approved ? 'ok' : 'warn'}>{d.approved ? 'تأییدشده' : 'در انتظار تأیید'}</Tag>
                </div>
                <p className="mt-1 text-caption text-muted-foreground">
                  اولین بار: {dateTimeFa(d.firstSeenAt)} · آخرین بار: {dateTimeFa(d.lastSeenAt)}
                  {d.note ? ` · ${d.note}` : ''}
                </p>
              </div>
              {canManage && (
                <Button
                  type="button"
                  variant="outline"
                  className="no-print h-[52px] shrink-0 rounded-2xl"
                  disabled={device.isPending}
                  onClick={() =>
                    d.approved
                      ? ask({
                          title: 'لغو تأیید دستگاه؟',
                          body: 'اسکن‌های بعدی این دستگاه برای این کاربر با علامت «دستگاه جدید» ثبت می‌شود.',
                          confirm: 'لغو تأیید',
                          danger: true,
                          onConfirm: () => device.mutate({ id: d.id, approved: false }),
                        })
                      : device.mutate({ id: d.id, approved: true })
                  }
                >
                  {d.approved ? 'لغو تأیید' : 'تأیید دستگاه'}
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      <Dialog open={Boolean(rejecting)} onOpenChange={v => !v && setRejecting(null)}>
        <DialogContent dir="rtl" className="w-[94%] max-w-md rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>رد مورد مشکوک</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-caption leading-6 text-muted-foreground">
              {rejecting ? `${rejecting.staffName} · ${dateTimeFa(rejecting.at)} · ${rejecting.locationName}` : ''}
              <br />
              رکورد حذف نمی‌شود؛ با برچسب «ردشده» و یادداشت شما در فهرست بررسی‌شده‌ها می‌ماند و در لاگ ممیزی ثبت می‌گردد.
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">دلیل رد (الزامی)</span>
              <Textarea aria-label="دلیل رد" className="rounded-2xl" placeholder="مثلاً: حضور اعلام‌شده با هماهنگی مدیر و ثبت دستی جایگزین شد" value={reason} onChange={e => setReason(e.target.value)} />
            </label>
            <div className="flex gap-2">
              <Button
                type="button"
                className="h-[52px] flex-1 rounded-2xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={reason.trim().length < 2 || review.isPending}
                onClick={() => rejecting && review.mutate({ id: rejecting.id, action: 'reject', note: reason.trim() })}
              >
                ثبت رد
              </Button>
              <Button type="button" variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => setRejecting(null)}>
                انصراف
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {viewing?.proofKind && <ProofViewer token={token} eventId={viewing.id} proofKind={viewing.proofKind} onClose={() => setViewing(null)} />}
      {dialog}
    </div>
  );
}
