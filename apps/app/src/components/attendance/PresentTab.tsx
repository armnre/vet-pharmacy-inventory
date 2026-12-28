import { useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, RefreshCw, UserCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { ATT_FLAG_NAMES, durationFa, minuteLabel, tehranIso, tehranMinutes } from '../../lib/attendance';
import { fa } from '../../lib/jalali';
import { Card, EmptyState, SectionTitle } from '../ds';
import { Tag } from '../ui-bits';
import type { AdminData } from './types';
import type { ManualPreset } from './ManualAttendanceDialog';

/** Tab «حاضرین الان»: everyone with an open session, grouped by site, with manual entry/correction for managers. */
export function PresentTab({ d, onManual }: { d: AdminData; onManual: (preset: ManualPreset) => void }) {
  const qc = useQueryClient();
  const p = d.present;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-2xl bg-success-soft px-4 py-2.5 text-success">
          <UserCheck aria-hidden className="h-5 w-5" />
          <span className="text-sm font-bold">{fa(p.count)} نفر حاضر</span>
        </div>
        {p.byLocation.map(l => (
          <Tag key={l.locationId} tone="info">
            {l.locationName}: {fa(l.count)}
          </Tag>
        ))}
        <span className="ms-auto flex gap-2">
          <Button type="button" variant="outline" className="h-[52px] rounded-2xl" onClick={() => void qc.invalidateQueries({ queryKey: ['attendance'] })}>
            <RefreshCw aria-hidden className="h-4 w-4" /> به‌روزرسانی
          </Button>
          {d.canManage && (
            <Button type="button" className="h-[52px] rounded-2xl" onClick={() => onManual({ date: d.today })}>
              <Plus aria-hidden className="h-4 w-4" /> ثبت دستی
            </Button>
          )}
        </span>
      </div>
      <p className="mt-2 text-caption text-muted-foreground">
        وضعیت تا {minuteLabel(tehranMinutes(Date.parse(d.now)))} · {fa(p.date)} — نشست‌های باز بیش از {fa(d.settings.autoCloseHours)} ساعت بدون خروج، خودکار بسته می‌شوند.
      </p>

      <SectionTitle title="حاضرین" />
      {p.present.length === 0 ? (
        <EmptyState icon={UserCheck} title="در حال حاضر کسی حضور باز ندارد">با اسکن اولین نفر، این فهرست خودکار پر می‌شود.</EmptyState>
      ) : (
        <Card className="divide-y p-0">
          {p.present.map(r => {
            const flags = r.flags.map(f => ATT_FLAG_NAMES[f] ?? f);
            return (
              <div key={r.sessionId} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <span aria-hidden className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success">
                  <UserCheck className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm">{r.staffName}</b>
                    <span className="text-caption text-muted-foreground">{r.roleTitle}</span>
                    {r.lateMin > 0 && <Tag tone="warn">تأخیر {durationFa(r.lateMin)}</Tag>}
                    {flags.map(f => (
                      <Tag key={f} tone="warn">
                        {f}
                      </Tag>
                    ))}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden className="h-3.5 w-3.5" /> {r.locationName}
                      {r.pointName ? ` · ${r.pointName}` : ''}
                    </span>
                    <span>· از {minuteLabel(tehranMinutes(Date.parse(r.checkInAt)))} ({durationFa(r.sinceMin)})</span>
                  </div>
                </div>
                {d.canManage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-[52px] shrink-0 rounded-2xl"
                    onClick={() =>
                      onManual({
                        sessionId: r.sessionId,
                        staffId: r.staffId,
                        locationId: r.locationId,
                        checkInAt: r.checkInAt,
                        date: tehranIso(Date.parse(r.checkInAt)),
                      })
                    }
                  >
                    <Pencil aria-hidden className="h-4 w-4" /> اصلاح
                  </Button>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
