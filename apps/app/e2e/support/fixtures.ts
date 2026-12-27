import { writeFileSync } from 'node:fs';
import pg from 'pg';
import QRCode from 'qrcode';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const publicId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => ALPHABET[x % 32]).join('');

async function db<T>(fn: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

/** A branch under the central warehouse (seed has only the central one), so sends have a valid destination. */
export const ensureBranch = () =>
  db(async c => {
    const central = (await c.query(`SELECT id FROM "Locations" WHERE "isCentral" = true ORDER BY name LIMIT 1`)).rows[0].id as string;
    let branch = (await c.query(`SELECT id FROM "Locations" WHERE name = 'شعبه آزمون E2E'`)).rows[0]?.id as string | undefined;
    if (!branch) branch = (await c.query(`INSERT INTO "Locations" (name, kind, "parentId", "isCentral", active) VALUES ('شعبه آزمون E2E','branch',NULL,false,true) RETURNING id`)).rows[0].id;
    return { central, branch: branch! };
  });

/** Real packages in stock at a location, labelled PK-<publicId> like the printed QR. */
export const makePackages = (locationId: string, n: number, itemName = `داروی E2E ${Date.now() % 100000}`) =>
  db(async c => {
    const item = (await c.query(`INSERT INTO "Items" (name, category, unit, "minStock", storage, "withdrawalDays", active) VALUES ($1,'','',0,'',0,true) RETURNING id`, [itemName])).rows[0].id;
    const batch = (await c.query(`INSERT INTO "Batches" ("batchNumber", "itemId", "expiryDate", supplier, recalled) VALUES ($1,$2,'2030-01-01','',false) RETURNING id`, [`E2E-${Date.now()}`, item])).rows[0].id;
    const out: { id: string; serialNo: number; publicId: string; qr: string }[] = [];
    for (let i = 0; i < n; i++) {
      const p = publicId();
      const r = (await c.query(`INSERT INTO "Packages" ("itemId","batchId","batchNumber","expiryDate","locationId",status,"recallFlag","publicId") VALUES ($1,$2,'E2E','2030-01-01',$3,'active',false,$4) RETURNING id, "serialNo"`, [item, batch, locationId, p])).rows[0];
      out.push({ id: r.id, serialNo: r.serialNo, publicId: p, qr: `PK-${p}` });
    }
    return { itemId: item as string, itemName, packages: out };
  });

export const packageStatus = (id: string) => db(async c => (await c.query(`SELECT status, "locationId" FROM "Packages" WHERE id = $1`, [id])).rows[0] as { status: string; locationId: string });

/** A Y4M (I420) clip of a QR code for Chromium's --use-file-for-fake-video-capture. */
export async function writeQrVideo(text: string, path: string, w = 640, h = 480, frames = 30) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const quiet = 4;
  // Keep the whole symbol inside the scanner's central 70% region (the app only decodes that crop).
  const cell = Math.floor((Math.min(w, h) * 0.6) / (size + quiet * 2));
  const total = cell * (size + quiet * 2);
  const ox = Math.floor((w - total) / 2), oy = Math.floor((h - total) / 2);
  const y = Buffer.alloc(w * h, 0x60); // grey background around a white label
  for (let py = 0; py < total; py++) for (let px = 0; px < total; px++) {
    const mx = Math.floor(px / cell) - quiet, my = Math.floor(py / cell) - quiet;
    const dark = mx >= 0 && my >= 0 && mx < size && my < size && qr.modules.get(my, mx);
    y[(oy + py) * w + ox + px] = dark ? 0x10 : 0xeb;
  }
  const uv = Buffer.alloc((w / 2) * (h / 2), 0x80);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv, uv]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F15:1 Ip A1:1 C420jpeg\n`), ...Array(frames).fill(frame)]));
}
