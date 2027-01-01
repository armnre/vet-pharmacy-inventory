import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MapPinOff, MonitorSmartphone, Pencil, Plus, Printer, QrCode, RotateCw, Save } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { rotateAttendancePoint, saveAttendancePoint, setAttendancePointActive } from '../../lib/attendance.functions';
import { ATT_DIRECTION_NAMES } from '../../lib/attendance';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, EmptyState, SectionTitle } from '../ds';
import { Serial, Tag } from '../ui-bits';
import { useConfirm } from '../useConfirm';
import { selCls, type AdminData, type PointRow } from './types';
import type { PosterKind } from './PosterPrint';

type Draft = { id?: string; locationId: string; name: string; mode: 'fixed' | 'rotating'; direction: 'both' | 'in' | 'out' };

/** Tab «نقاط و پوستر»: create/edit/deactivate attendance points, rotate codes, print posters/labels or open the rotating display. */
export function PointsTab({ token, admin, onPrint }: { token: string; admin: AdminData; onPrint: (p: PointRow, kind: PosterKind) => void }) {
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formErr, setFormErr] = useState('');

  const unfenced = admin.locations.filter(l => !l.siteFence);
  const draftLoc = draft ? admin.locations.find(l => l.id === draft.locationId) : undefined;

  const save = useMutation({
    mutationFn: (d: Draft) => saveAttendancePoint({ data: { token, id: d.id, locationId: d.locationId, name: d.name.trim(), mode: d.mode, direction: d.direction } }),
    onSuccess: (_r, d) => {
      toast.success(d.id ? 'نقطهٔ حضور ویرایش شد' : 'نقطهٔ حضور ساخته شد؛ حالا پوستر را چاپ و نصب کنید');
      setDraft(null);
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => setFormErr(e.message),
  });

  const rotate = useMutation({
    mutationFn: (id: string) => rotateAttendancePoint({ data: { token, id } }),
    onSuccess: () => {
      toast.success('کد جدید ساخته شد؛ پوسترهای قبلی باطل شدند. پوستر تازه را چاپ کنید');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const toggle = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => setAttendancePointActive({ data: { token, ...v } }),
    onSuccess: (_r, v) => {
      toast.success(v.active ? 'نقطه فعال شد' : 'نقطه غیرفعال شد');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const openNew = () => {
    setFormErr('');
    setDraft({ locationId: admin.locations[0]?.id ?? '', name: '', mode: 'fixed', direction: 'both' });
  };
  const openEdit = (p: PointRow) => {
    setFormErr('');
    setDraft({ id: p.id, locationId: p.locationId, name: p.name, mode: p.mode === 'rotating' ? 'rotating' : 'fixed', direction: p.direction === 'in' || p.direction === 'out' ? p.direction : 'both' });
  };

  const nameOk = Boolean(draft && draft.locationId && draft.name.trim().length >= 2 && draft.name.trim().length <= 60);

  return (
    <div>
      {unfenced.length > 0 && (
        <div role="note" className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm leading-6 text-warning">
          <MapPinOff aria-hidden className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1">
            برای این محل‌ها محدودهٔ مکانی (ژئوفنس) تعریف نشده: {unfenced.map(l => l.name).join('، ')}. تا وقتی محدودهٔ محل تعریف نشود، بررسی داخل/خارج محدوده برای اسکن‌های این محل ممکن نیست.
          </span>
          {admin.canManage && (
            <Link to="/more/geofences" className="rounded-xl bg-card px-3 py-2 text-xs font-bold text-foreground shadow-sm">
              تعریف محدوده
            </Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-muted-foreground">
          QR ثابت روی پوستر چاپ و نصب می‌شود؛ QR چرخان هر {fa(30)} ثانیه عوض می‌شود و روی صفحهٔ نمایش (تبلت/مانیتور محل) باز می‌ماند.
        </p>
        {admin.canManage && (
          <Button type="button" className="h-[52px] rounded-2xl" onClick={openNew}>
            <Plus aria-hidden className="h-4 w-4" /> نقطهٔ جدید
          </Button>
        )}
      </div>

      <SectionTitle title="نقاط حضور" />
      {admin.points.length === 0 ? (
        <EmptyState icon={QrCode} title="هنوز نقطهٔ حضوری ساخته نشده است">
          برای هر محل (مثلاً ورودی داروخانه) یک نقطه بسازید، پوسترش را چاپ و کنار در نصب کنید تا کارکنان با اسکن آن حضورشان ثبت شود.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {admin.points.map(p => (
            <Card key={p.id} className={`p-4 ${p.active ? '' : 'opacity-75'}`}>
              <div className="flex flex-wrap items-start gap-3">
                <span aria-hidden className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl ${p.active ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground'}`}>
                  {p.mode === 'rotating' ? <MonitorSmartphone className="h-5 w-5" /> : <QrCode className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm">{p.name}</b>
                    <Tag tone={p.mode === 'rotating' ? 'warn' : 'info'}>{p.mode === 'rotating' ? 'چرخان' : 'ثابت'}</Tag>
                    <Tag tone="muted">{ATT_DIRECTION_NAMES[p.direction ?? 'both'] ?? ATT_DIRECTION_NAMES.both}</Tag>
                    <Tag tone={p.active ? 'ok' : 'muted'}>{p.active ? 'فعال' : 'غیرفعال'}</Tag>
                    {p.siteFence ? <Tag tone="ok">محدوده تعریف‌شده</Tag> : <Tag tone="warn">بدون محدوده</Tag>}
                  </div>
                  <p className="mt-1 text-caption text-muted-foreground">
                    {p.locationName} · کد: <Serial>{p.code}</Serial>
                  </p>
                  <p dir="ltr" className="mt-0.5 break-all text-caption text-muted-foreground">
                    {p.link}
                  </p>
                  <p className="mt-1 text-caption text-muted-foreground">
                    ساخته‌شده: {dateTimeFa(p.createdAt)}
                    {p.rotatedAt ? ` · آخرین چرخش کد: ${dateTimeFa(p.rotatedAt)}` : ''}
                    {p.revokedAt ? ` · غیرفعال‌شده: ${dateTimeFa(p.revokedAt)}` : ''}
                  </p>
                </div>
                {admin.canManage && (
                  <div className="no-print flex shrink-0 gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" onClick={() => openEdit(p)}>
                      <Pencil aria-hidden className="h-4 w-4" /> ویرایش
                    </Button>
                  </div>
                )}
              </div>

              {p.mode === 'fixed' ? (
                <div className={`no-print mt-3 flex flex-wrap items-center gap-2 border-t pt-3 ${p.active ? '' : 'pointer-events-none opacity-50'}`}>
                  <span className="inline-flex items-center gap-1.5 text-caption font-semibold text-muted-foreground">
                    <Printer aria-hidden className="h-4 w-4" /> چاپ پوستر:
                  </span>
                  <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" disabled={!p.active} onClick={() => onPrint(p, 'a4')}>
                    پوستر A4
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" disabled={!p.active} onClick={() => onPrint(p, 'a5')}>
                    پوستر A5
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" disabled={!p.active} onClick={() => onPrint(p, 'label')}>
                    برچسب ۷۰×۷۰
                  </Button>
                  {admin.canManage && (
                    <span className="ms-auto flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-[52px] rounded-2xl"
                        disabled={rotate.isPending}
                        onClick={() =>
                          ask({
                            title: 'چرخش کد این نقطه؟',
                            body: 'کد جدید ساخته می‌شود و پوسترهای قبلی (با کد قدیمی) باطل می‌شوند. باید پوستر تازه را چاپ و جایگزین کنید.',
                            confirm: 'چرخش کد',
                            danger: true,
                            onConfirm: () => rotate.mutate(p.id),
                          })
                        }
                      >
                        <RotateCw aria-hidden className="h-4 w-4" /> چرخش کد
                      </Button>
                      {p.active ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-[52px] rounded-2xl border-destructive/40 text-destructive"
                          disabled={toggle.isPending}
                          onClick={() =>
                            ask({
                              title: 'غیرفعال‌سازی این نقطه؟',
                              body: 'اسکن‌های بعدی این نقطه پذیرفته نمی‌شوند. رکورد حذف نمی‌شود و هر زمان می‌توانید دوباره فعالش کنید.',
                              confirm: 'غیرفعال‌سازی',
                              danger: true,
                              onConfirm: () => toggle.mutate({ id: p.id, active: false }),
                            })
                          }
                        >
                          غیرفعال‌سازی
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: p.id, active: true })}>
                          فعال‌سازی
                        </Button>
                      )}
                    </span>
                  )}
                </div>
              ) : (
                <div className="no-print mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
                  {p.active ? (
                    <Link
                      to="/more/attendance/points/$id/display"
                      params={{ id: p.id }}
                      className="inline-flex h-[52px] items-center gap-2 rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90 active:scale-[.98]"
                    >
                      <MonitorSmartphone aria-hidden className="h-4 w-4" /> صفحهٔ نمایش کد چرخان
                    </Link>
                  ) : (
                    <span className="text-caption text-muted-foreground">صفحهٔ نمایش برای نقطهٔ غیرفعال کار نمی‌کند؛ ابتدا آن را فعال کنید.</span>
                  )}
                  <span className="text-caption text-muted-foreground">کد هر {fa(30)} ثانیه عوض می‌شود؛ پوستر ثابت برای این نقطه کار نمی‌کند.</span>
                  {admin.canManage && (
                    <span className="ms-auto flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-[52px] rounded-2xl"
                        disabled={rotate.isPending}
                        onClick={() =>
                          ask({
                            title: 'چرخش کد این نقطه؟',
                            body: 'کد جدید ساخته می‌شود و لینک‌های قبلی باطل می‌شوند. صفحهٔ نمایش بلافاصله کد تازه را نشان می‌دهد.',
                            confirm: 'چرخش کد',
                            danger: true,
                            onConfirm: () => rotate.mutate(p.id),
                          })
                        }
                      >
                        <RotateCw aria-hidden className="h-4 w-4" /> چرخش کد
                      </Button>
                      {p.active ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-[52px] rounded-2xl border-destructive/40 text-destructive"
                          disabled={toggle.isPending}
                          onClick={() =>
                            ask({
                              title: 'غیرفعال‌سازی این نقطه؟',
                              body: 'صفحهٔ نمایش و اسکن این نقطه متوقف می‌شود. رکورد حذف نمی‌شود و هر زمان می‌توانید دوباره فعالش کنید.',
                              confirm: 'غیرفعال‌سازی',
                              danger: true,
                              onConfirm: () => toggle.mutate({ id: p.id, active: false }),
                            })
                          }
                        >
                          غیرفعال‌سازی
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" className="h-[52px] rounded-2xl" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: p.id, active: true })}>
                          فعال‌سازی
                        </Button>
                      )}
                    </span>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(draft)} onOpenChange={v => !v && setDraft(null)}>
        <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>{draft?.id ? 'ویرایش نقطهٔ حضور' : 'نقطهٔ حضور جدید'}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">محل</span>
                <select aria-label="محل" className={selCls} value={draft.locationId} onChange={e => setDraft({ ...draft, locationId: e.target.value })}>
                  <option value="">انتخاب کنید</option>
                  {admin.locations.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.siteFence ? '' : ' (بدون محدوده)'}
                    </option>
                  ))}
                </select>
              </label>
              {draftLoc && !draftLoc.siteFence && (
                <p role="alert" className="rounded-2xl border border-warning/30 bg-warning-soft p-3 text-caption leading-6 text-warning">
                  برای «{draftLoc.name}» محدودهٔ مکانی تعریف نشده است. بدون محدوده، اسکن‌های این نقطه فقط ثبت می‌شوند و بررسی داخل/خارج محدوده و رد اسکن بیرون از محل ممکن نیست.
                </p>
              )}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">نام نقطه</span>
                <Input aria-label="نام نقطه" className="h-[52px] rounded-2xl" placeholder="مثلاً: ورودی داروخانه" value={draft.name} maxLength={60} onChange={e => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">نوع کد</span>
                <select aria-label="نوع کد" className={selCls} value={draft.mode} onChange={e => setDraft({ ...draft, mode: e.target.value === 'rotating' ? 'rotating' : 'fixed' })}>
                  <option value="fixed">ثابت — پوستر چاپی QR روی دیوار</option>
                  <option value="rotating">چرخان — QR روی صفحهٔ نمایش هر ۳۰ ثانیه عوض می‌شود</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">کاربرد کد</span>
                <select
                  aria-label="کاربرد کد"
                  className={selCls}
                  value={draft.direction}
                  onChange={e => setDraft({ ...draft, direction: e.target.value === 'in' ? 'in' : e.target.value === 'out' ? 'out' : 'both' })}
                >
                  <option value="both">عمومی — برای ورود و خروج (یک QR برای هر دو)</option>
                  <option value="in">فقط ورود — با حضور باز، اسکن برای خروج پذیرفته نمی‌شود</option>
                  <option value="out">فقط خروج — بدون حضور باز، اسکن پذیرفته نمی‌شود</option>
                </select>
              </label>
              <p className="rounded-2xl bg-muted/60 p-3 text-caption leading-6 text-muted-foreground">
                {draft.mode === 'rotating'
                  ? 'کد چرخان جلوی عکس‌گرفتن از پوستر و ارسال از راه دور را می‌گیرد؛ صفحهٔ نمایش را روی تبلت یا مانیتور محل باز بگذارید. برای این حالت پوستر کاغذی چاپ نمی‌شود.'
                  : 'پوستر ثابت (A4، A5 یا برچسب ۷۰×۷۰ میلی‌متر) با QR بزرگ چاپ می‌شود؛ بعد از چرخش کد باید پوستر تازه چاپ شود.'}
                {!admin.publicBaseUrl && ' آدرس پایهٔ عمومی (PUBLIC_BASE_URL) تنظیم نشده؛ QR کد خام را دارد و فقط با اسکنر همین اپ خوانده می‌شود.'}
              </p>
              {formErr && (
                <p role="alert" className="text-caption font-semibold text-destructive">
                  {formErr}
                </p>
              )}
              <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!nameOk || save.isPending} onClick={() => draft && save.mutate(draft)}>
                <Save aria-hidden className="h-5 w-5" /> {draft.id ? 'ذخیرهٔ تغییرات' : 'ساخت نقطه'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}
