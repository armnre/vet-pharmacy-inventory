import type { getAttendanceAdmin, getAttendanceReport, getAttendanceSuspicious } from '../../lib/attendance.functions';

export type AdminData = Awaited<ReturnType<typeof getAttendanceAdmin>>;
export type PointRow = AdminData['points'][number];
export type ShiftRow = AdminData['shifts'][number];
export type AssignmentRow = AdminData['assignments'][number];
export type HolidayRow = AdminData['holidays'][number];
export type DeviceRow = AdminData['devices'][number];
export type AttStaff = AdminData['staff'][number];
export type AttRole = AdminData['roles'][number];
export type PresentRow = AdminData['present']['present'][number];
export type SuspiciousItem = Awaited<ReturnType<typeof getAttendanceSuspicious>>['items'][number];
export type ReportData = Awaited<ReturnType<typeof getAttendanceReport>>;
export type ReportRow = ReportData['rows'][number];
export type GroupRow = ReportData['byLocation'][number];
export type DayRow = ReportData['daysByStaff'][string][number];

export const selCls = 'h-[52px] w-full min-w-0 rounded-2xl border border-input bg-card px-3 text-base shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** Minutes since midnight → Latin "HH:MM" (for `<input>` values and the API). */
export const hhmmOf = (min: number) => `${pad2(Math.floor(min / 60) % 24)}:${pad2(min % 60)}`;

/** Latin "HH:MM" → minutes since midnight, or NaN. */
export function minOf(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 ? h * 60 + mi : NaN;
}
