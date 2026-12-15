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

/** Downloads one .xlsx with several sheets (right-to-left). Browser only. */
export async function exportXlsxMulti(fileName: string, sheets: { name: string; columns: string[]; rows: (string | number)[][] }[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet([s.columns, ...s.rows]);
    ws['!cols'] = s.columns.map((c, i) => ({ wch: Math.min(40, Math.max(c.length, ...s.rows.map(r => String(r[i] ?? '').length)) + 2) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 30));
  }
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}
