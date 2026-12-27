import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

/**
 * Helpers for the QR E2E: turns a real PNG screenshot of an app-rendered label into
 * (a) a degraded PNG for the «اسکن از روی عکس» path, or (b) a Y4M (I420) clip for Chromium's fake camera.
 * All pixel work (scale, rotate, blur, noise, low light) happens in a blank browser canvas, so no image library is needed.
 */
export type FrameSpec = {
  w?: number;
  h?: number;
  /** Share of the central 70% camera region the label may occupy (default 0.92). */
  fit?: number;
  /** Size multiplier on top of the fit (smaller = farther from the camera). */
  scale?: number;
  rotateDeg?: number;
  blurPx?: number;
  /** Additive ± noise amplitude (0..255). */
  noise?: number;
  /** Brightness multiplier (1 = unchanged, 0.5 = low light). */
  brightness?: number;
  seed?: number;
};

type FrameOut = { w: number; h: number; rgba: string } | { w: number; h: number; dataUrl: string };

async function render(page: Page, png: Buffer, spec: FrameSpec, want: 'rgba' | 'png'): Promise<FrameOut> {
  return page.evaluate(
    async ({ src, spec, want }) => {
      const bin = atob(src);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const w = spec.w ?? 1280;
      const h = spec.h ?? 720;
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#606060';
      ctx.fillRect(0, 0, w, h);
      const roi = Math.min(w, h) * 0.7 * (spec.fit ?? 0.92);
      const s = Math.min(roi / img.width, roi / img.height) * (spec.scale ?? 1);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(((spec.rotateDeg ?? 0) * Math.PI) / 180);
      if (spec.blurPx) ctx.filter = `blur(${spec.blurPx}px)`;
      ctx.drawImage(img, (-img.width * s) / 2, (-img.height * s) / 2, img.width * s, img.height * s);
      ctx.restore();
      const id = ctx.getImageData(0, 0, w, h);
      const d = id.data;
      const b = spec.brightness ?? 1;
      const noise = spec.noise ?? 0;
      if (b !== 1 || noise) {
        let seed = (spec.seed ?? 12345) >>> 0;
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
        for (let i = 0; i < d.length; i += 4) {
          const n = (rnd() - 0.5) * 2 * noise;
          d[i] = clamp(d[i] * b + n);
          d[i + 1] = clamp(d[i + 1] * b + n);
          d[i + 2] = clamp(d[i + 2] * b + n);
          d[i + 3] = 255;
        }
      }
      if (want === 'png') return { w, h, dataUrl: cv.toDataURL('image/png') };
      let out = '';
      const chunk = 0x8000;
      for (let i = 0; i < d.length; i += chunk) out += String.fromCharCode.apply(null, Array.from(d.subarray(i, i + chunk)));
      return { w, h, rgba: btoa(out) };
    },
    { src: png.toString('base64'), spec, want },
  );
}

/** RGB→YUV (BT.601 video range) I420 frames in a Y4M container, looping-friendly for Chromium's fake camera. */
export function writeRgbaVideo(rgba: Buffer, w: number, h: number, path: string, frames = 20) {
  const ySize = w * h;
  const cSize = (w / 2) * (h / 2);
  const y = Buffer.alloc(ySize);
  const u = Buffer.alloc(cSize);
  const v = Buffer.alloc(cSize);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      y[py * w + px] = Math.max(0, Math.min(255, 16 + 0.257 * r + 0.504 * g + 0.098 * b));
    }
  }
  for (let cy = 0; cy < h / 2; cy++) {
    for (let cx = 0; cx < w / 2; cx++) {
      let sr = 0, sg = 0, sb = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = ((cy * 2 + dy) * w + (cx * 2 + dx)) * 4;
          sr += rgba[i];
          sg += rgba[i + 1];
          sb += rgba[i + 2];
        }
      }
      const r = sr / 4, g = sg / 4, b = sb / 4;
      u[cy * (w / 2) + cx] = Math.max(0, Math.min(255, 128 - 0.148 * r - 0.291 * g + 0.439 * b));
      v[cy * (w / 2) + cx] = Math.max(0, Math.min(255, 128 + 0.439 * r - 0.368 * g - 0.071 * b));
    }
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, u, v]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F15:1 Ip A1:1 C420jpeg\n`), ...Array(frames).fill(frame)]));
}

/** Real label screenshot → (optionally degraded) Y4M clip for the simulated camera. */
export async function labelToVideo(page: Page, png: Buffer, spec: FrameSpec, path: string, frames = 20) {
  const out = (await render(page, png, spec, 'rgba')) as Extract<FrameOut, { rgba: string }>;
  writeRgbaVideo(Buffer.from(out.rgba, 'base64'), out.w, out.h, path, frames);
  return { w: out.w, h: out.h };
}

/** Real label screenshot → (optionally degraded) PNG file for the «اسکن از روی عکس» path. */
export async function labelToPng(page: Page, png: Buffer, spec: FrameSpec, path: string) {
  const out = (await render(page, png, spec, 'png')) as Extract<FrameOut, { dataUrl: string }>;
  writeFileSync(path, Buffer.from(out.dataUrl.split(',')[1], 'base64'));
  return { w: out.w, h: out.h };
}
