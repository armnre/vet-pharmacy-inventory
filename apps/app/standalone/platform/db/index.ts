/**
 * `zitejs/db` for the standalone (Node/Ubuntu) build. DB_DRIVER picks the backend:
 *  - postgres (default here): standalone/platform/db/postgres.ts
 *  - zite: only inside the Zite platform build, where `zitejs/db` is the platform's own module;
 *    the standalone server has no Zite credentials, so it refuses to start with it.
 */
import { createSqlClient, createTableClient, transaction } from './postgres';
import type * as S from './schema';
export * from './schema';

const driver = (process.env.DB_DRIVER || 'postgres').toLowerCase();
if (driver !== 'postgres') {
  throw new Error(`DB_DRIVER=${driver} is not available in the standalone build; use DB_DRIVER=postgres (DB_DRIVER=zite applies only when the app runs on the Zite platform)`);
}

export const zite = {
  locations: createTableClient<S.LocationsRecordType, S.LocationsRecordInput>('Locations'),
  staff: createTableClient<S.StaffRecordType, S.StaffRecordInput>('Staff'),
  sessions: createTableClient<S.SessionsRecordType, S.SessionsRecordInput>('Sessions'),
  loginAttempts: createTableClient<S.LoginAttemptsRecordType, S.LoginAttemptsRecordInput>('LoginAttempts'),
  otpCodes: createTableClient<S.OtpCodesRecordType, S.OtpCodesRecordInput>('OtpCodes'),
  items: createTableClient<S.ItemsRecordType, S.ItemsRecordInput>('Items'),
  batches: createTableClient<S.BatchesRecordType, S.BatchesRecordInput>('Batches'),
  packages: createTableClient<S.PackagesRecordType, S.PackagesRecordInput>('Packages'),
  auditLog: createTableClient<S.AuditLogRecordType, S.AuditLogRecordInput>('AuditLog'),
  packageEvents: createTableClient<S.PackageEventsRecordType, S.PackageEventsRecordInput>('PackageEvents'),
  shipments: createTableClient<S.ShipmentsRecordType, S.ShipmentsRecordInput>('Shipments'),
  requests: createTableClient<S.RequestsRecordType, S.RequestsRecordInput>('Requests'),
  recalls: createTableClient<S.RecallsRecordType, S.RecallsRecordInput>('Recalls'),
  stockCounts: createTableClient<S.StockCountsRecordType, S.StockCountsRecordInput>('StockCounts'),
  settings: createTableClient<S.SettingsRecordType, S.SettingsRecordInput>('Settings'),
  geofences: createTableClient<S.GeofencesRecordType, S.GeofencesRecordInput>('Geofences'),
  suppliers: createTableClient<S.SuppliersRecordType, S.SuppliersRecordInput>('Suppliers'),
  purchaseOrders: createTableClient<S.PurchaseOrdersRecordType, S.PurchaseOrdersRecordInput>('PurchaseOrders'),
  coldReadings: createTableClient<S.ColdReadingsRecordType, S.ColdReadingsRecordInput>('ColdReadings'),
  notifications: createTableClient<S.NotificationsRecordType, S.NotificationsRecordInput>('Notifications'),
  apiKeys: createTableClient<S.ApiKeysRecordType, S.ApiKeysRecordInput>('ApiKeys'),
  invoices: createTableClient<S.InvoicesRecordType, S.InvoicesRecordInput>('Invoices'),
  invoiceFiles: createTableClient<S.InvoiceFilesRecordType, S.InvoiceFilesRecordInput>('InvoiceFiles'),
  requestFiles: createTableClient<S.RequestFilesRecordType, S.RequestFilesRecordInput>('RequestFiles'),
  manufacturers: createTableClient<S.ManufacturersRecordType, S.ManufacturersRecordInput>('Manufacturers'),
  roles: createTableClient<S.RolesRecordType, S.RolesRecordInput>('Roles'),
  usages: createTableClient<S.UsagesRecordType, S.UsagesRecordInput>('Usages'),
  usageVideos: createTableClient<S.UsageVideosRecordType, S.UsageVideosRecordInput>('UsageVideos'),
  auditLogArchive: createTableClient<S.AuditLogArchiveRecordType, S.AuditLogArchiveRecordInput>('AuditLogArchive'),
  packageEventsArchive: createTableClient<S.PackageEventsArchiveRecordType, S.PackageEventsArchiveRecordInput>('PackageEventsArchive'),
  attendancePoints: createTableClient<S.AttendancePointsRecordType, S.AttendancePointsRecordInput>('attendance_points'),
  attendanceSessions: createTableClient<S.AttendanceSessionsRecordType, S.AttendanceSessionsRecordInput>('attendance_sessions'),
  attendanceEvents: createTableClient<S.AttendanceEventsRecordType, S.AttendanceEventsRecordInput>('attendance_events'),
  attendanceShifts: createTableClient<S.AttendanceShiftsRecordType, S.AttendanceShiftsRecordInput>('attendance_shifts'),
  attendanceAssignments: createTableClient<S.AttendanceAssignmentsRecordType, S.AttendanceAssignmentsRecordInput>('attendance_assignments'),
  attendanceHolidays: createTableClient<S.AttendanceHolidaysRecordType, S.AttendanceHolidaysRecordInput>('attendance_holidays'),
  staffDevices: createTableClient<S.StaffDevicesRecordType, S.StaffDevicesRecordInput>('staff_devices'),
  attendanceProofs: createTableClient<S.AttendanceProofsRecordType, S.AttendanceProofsRecordInput>('attendance_proofs'),
  sql: createSqlClient(),
  /** Standalone only: all-or-nothing writes. The Zite platform client has no transaction. */
  transaction,
};
