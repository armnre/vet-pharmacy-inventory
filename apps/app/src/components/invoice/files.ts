export type PickedFile = { name: string; data: string; isImage: boolean };

const readAsDataUrl = (f: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => bad(new Error('خواندن فایل ناموفق بود'));
    r.readAsDataURL(f);
  });

/** Photos are downscaled to 2000px JPEG (sharp enough to read, small enough to store); PDFs pass through. */
export async function pickFile(f: File): Promise<PickedFile> {
  if (f.type === 'application/pdf') {
    if (f.size > 6 * 1024 * 1024) throw new Error('PDF بزرگ‌تر از ۶ مگابایت است');
    return { name: f.name, data: await readAsDataUrl(f), isImage: false };
  }
  if (!f.type.startsWith('image/')) throw new Error('فقط عکس یا PDF');
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return { name: f.name.replace(/\.[^.]+$/, '') + '.jpg', data: c.toDataURL('image/jpeg', 0.85), isImage: true };
}

export function openDataUrl(dataUrl: string) {
  const [head, b64] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  window.open(URL.createObjectURL(new Blob([bytes], { type: mime })), '_blank', 'noopener');
}
