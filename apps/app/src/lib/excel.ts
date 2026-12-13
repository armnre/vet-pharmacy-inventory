/** Downloads a real .xlsx file (right-to-left sheet). Runs in the browser only. */
export async function exportXlsx(fileName: string, columns: string[], rows: (string | number)[][]) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([columns, ...rows]);
  ws['!cols'] = columns.map((c, i) => ({ wch: Math.min(40, Math.max(c.length, ...rows.map(r => String(r[i] ?? '').length)) + 2) }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'گزارش');
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}
