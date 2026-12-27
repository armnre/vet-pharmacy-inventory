import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import {
  createLayeredDetector,
  decodeJsQr,
  errorMessage,
  selfTestLayers,
  toGrayscale,
  type Layer,
  type LayerError,
  type LayerName,
  type LayeredDetector,
  type RgbaImage,
  type SelfTest,
} from '../lib/scan-layers';

export type DetectSource = CanvasImageSource | ImageBitmap | HTMLCanvasElement | ImageData;
export type Detector = {
  detect: (source: DetectSource) => Promise<Array<{ rawValue: string }>>;
  readonly layer?: LayerName;
};

/** Thrown when no reader layer can work (wasm blocked, CSP, no native detector, jsQR failed). */
export class ReaderLoadError extends Error {}

export type WasmProbe = { url: string; ok: boolean; status: number | null; contentType: string; bytes: number | null; error?: string };
export type DecoderProbe = { results: SelfTest[]; forced: LayerName | null; active: LayerName | null; testCode: string };
export type ScanLogEntry = LayerError & { kind: 'error' | 'promote' };

export const SELF_TEST_CODE = 'PK-ABCDEFGHJKLMNPQR';
const ROI = 0.7; // central share of the frame given to the pure-JS reader
const MAX_SIDE = 800; // upper bound for the jsQR input

/** Errors from every layer/phase are kept here (and echoed to the console) — never swallowed. */
const scanLog: ScanLogEntry[] = [];
function log(entry: ScanLogEntry) {
  scanLog.push(entry);
  if (scanLog.length > 100) scanLog.splice(0, scanLog.length - 100);
  if (entry.kind === 'error') console.warn(`[qr] ${entry.layer} ${entry.phase}: ${entry.message}`);
}
const logError = (e: LayerError) => log({ ...e, kind: 'error' });
export const getScanLog = (): ScanLogEntry[] => scanLog.slice();
export function clearScanLog() {
  scanLog.length = 0;
}

function forcedLayer(): LayerName | null {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem('vet_force_layer');
    return v === 'native' || v === 'zxing' || v === 'jsqr' ? v : null;
  } catch {
    return null;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ReaderLoadError('مهلت بارگذاری خواننده تمام شد')), ms);
    p.then(
      v => {
        clearTimeout(t);
        resolve(v);
      },
      e => {
        clearTimeout(t);
        reject(e instanceof ReaderLoadError ? e : new ReaderLoadError(errorMessage(e)));
      },
    );
  });
}

type NativeCtor = { new (o: { formats: string[] }): { detect: (s: CanvasImageSource) => Promise<Array<{ rawValue: string }>> }; getSupportedFormats?: () => Promise<string[]> };

async function nativeLayer(): Promise<Layer | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  if (!Native) return null;
  try {
    const formats = (await Native.getSupportedFormats?.()) ?? [];
    if (!formats.includes('qr_code')) return null;
    const d = new Native({ formats: ['qr_code'] });
    return { name: 'native', detect: async src => ((await d.detect(src as CanvasImageSource)) ?? []).map(r => r.rawValue).filter(Boolean) };
  } catch (e) {
    logError({ layer: 'native', phase: 'selftest', message: errorMessage(e), at: Date.now() });
    return null;
  }
}

/** Bundled ZXing reader, served from the app itself (never a CDN). Warmed once by a test decode. */
async function zxingLayer(): Promise<Layer> {
  const { BarcodeDetector: ZxingDetector, setZXingModuleOverrides } = await import('barcode-detector/pure');
  setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) });
  const d = new ZxingDetector({ formats: ['qr_code'] });
  // Warm-up decode: forces the wasm to load now, so a blocked file surfaces as an error here, not as silence later.
  await withTimeout(d.detect(new ImageData(8, 8)) as Promise<unknown>, 8000);
  return {
    name: 'zxing',
    detect: async src => ((await d.detect(src as CanvasImageSource)) ?? []).map(r => r.rawValue).filter(Boolean),
  };
}

let scratch: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
function scratchCtx() {
  if (!scratch) {
    const canvas = document.createElement('canvas');
    scratch = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
  }
  return scratch;
}

function isCanvasLike(src: unknown): src is HTMLCanvasElement | OffscreenCanvas {
  const s = src as { getContext?: unknown; width?: unknown; height?: unknown };
  return Boolean(s) && typeof s.getContext === 'function' && typeof s.width === 'number' && typeof s.height === 'number';
}

function sourceSize(src: unknown): { w: number; h: number } {
  const s = src as { videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  const w = s.videoWidth || s.naturalWidth || (typeof s.width === 'number' ? s.width : 0);
  const h = s.videoHeight || s.naturalHeight || (typeof s.height === 'number' ? s.height : 0);
  if (!w || !h) throw new Error('منبع تصویر برای خواندن QR قابل استفاده نیست');
  return { w, h };
}

/** Pixels for jsQR: central 70% of the frame, downscaled to at most 800 px on a side. */
function toRgba(src: unknown): RgbaImage {
  if (typeof ImageData !== 'undefined' && src instanceof ImageData) return { data: src.data, width: src.width, height: src.height };
  if (isCanvasLike(src)) {
    const ctx = src.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (ctx) return ctx.getImageData(0, 0, src.width, src.height);
  }
  const { w, h } = sourceSize(src);
  const side = Math.min(w, h) * ROI;
  const size = Math.max(1, Math.min(MAX_SIDE, Math.round(side)));
  const { canvas, ctx } = scratchCtx();
  canvas.width = canvas.height = size;
  ctx.drawImage(src as CanvasImageSource, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

const jsqrLayer: Layer = {
  name: 'jsqr',
  detect: async src => decodeJsQr(toGrayscale(toRgba(src))),
};

async function selfTestCanvas(): Promise<HTMLCanvasElement> {
  const QR = (await import('qrcode')).default;
  const qr = QR.create(SELF_TEST_CODE, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const quiet = 4;
  const scale = 6;
  const px = (n + quiet * 2) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    }
  }
  return canvas;
}

const ALL_LAYERS: LayerName[] = ['native', 'zxing', 'jsqr'];

/** Runs the self-test of every layer on a QR drawn by the app itself. Never throws. */
async function runProbe(): Promise<{ results: SelfTest[]; usable: Layer[]; forced: LayerName | null; image: HTMLCanvasElement }> {
  const pre: Record<string, string> = {};
  const layers: Layer[] = [];
  const native = await nativeLayer();
  if (native) layers.push(native);
  else pre.native = 'روی این مرورگر BarcodeDetector وجود ندارد یا qr_code را پشتیبانی نمی‌کند';
  try {
    layers.push(await zxingLayer());
  } catch (e) {
    const message = errorMessage(e);
    pre.zxing = message;
    logError({ layer: 'zxing', phase: 'selftest', message, at: Date.now() });
  }
  layers.push(jsqrLayer);

  const image = await selfTestCanvas();
  const { results, usable } = await selfTestLayers(layers, image, SELF_TEST_CODE, logError);
  const all: SelfTest[] = ALL_LAYERS.map(name => {
    const r = results.find(x => x.layer === name);
    if (r) return r;
    return { layer: name, ok: false, ms: 0, error: pre[name] || 'در دسترس نیست', missing: true };
  });
  const forced = forcedLayer();
  const chosen = forced ? usable.filter(l => l.name === forced) : usable;
  return { results: all, usable: chosen, forced, image };
}

let detectorPromise: Promise<{ detector: Detector; layered: LayeredDetector }> | null = null;
let lastProbe: DecoderProbe | null = null;

function build(): Promise<{ detector: Detector; layered: LayeredDetector }> {
  detectorPromise ??= (async () => {
    const { results, usable, forced } = await runProbe();
    const names = usable.map(l => l.name);
    if (!usable.length) {
      const why = results
        .filter(r => !r.ok && !r.missing)
        .map(r => `${r.layer}: ${r.error ?? 'نامشخص'}`)
        .join(' · ');
      throw new ReaderLoadError(why ? `هیچ خواننده‌ای آماده نشد (${why})` : 'هیچ خواننده‌ای آماده نشد');
    }
    const layered = createLayeredDetector(usable, {
      onError: logError,
      onPromote: layer => {
        log({ layer, phase: 'detect', message: 'خواننده‌ی جایگزین فعال شد', at: Date.now(), kind: 'promote' });
        if (lastProbe) lastProbe.active = layer;
      },
    });
    lastProbe = { results, forced, active: layered.active ?? names[0], testCode: SELF_TEST_CODE };
    const detector: Detector = {
      detect: async src => {
        const r = await layered.detect(src);
        return r ? [{ rawValue: r.rawValue }] : [];
      },
      get layer() {
        return layered.active ?? names[0];
      },
    };
    return { detector, layered };
  })().catch(e => {
    detectorPromise = null;
    throw e;
  });
  return detectorPromise;
}

/**
 * QR detector: native BarcodeDetector → bundled zxing-wasm → jsQR, chosen by self-test and swapped automatically
 * when the active layer stalls (3 s) or throws. Throws ReaderLoadError only when no layer is usable.
 */
export async function createQrDetector(): Promise<Detector> {
  return (await build()).detector;
}

/** Fresh self-test of every layer (diagnostics page). */
export async function probeDecoders(): Promise<DecoderProbe> {
  const { results, usable, forced } = await runProbe();
  if (lastProbe) lastProbe.active = usable[0]?.name ?? null;
  lastProbe = { results, forced, active: usable[0]?.name ?? null, testCode: SELF_TEST_CODE };
  return lastProbe;
}

/** Last self-test result, if a detector was already created. */
export function getLastProbe(): DecoderProbe | null {
  return lastProbe;
}

/** Fetches the bundled wasm and reports status + Content-Type (diagnostics page). */
export async function probeWasm(): Promise<WasmProbe> {
  try {
    const res = await fetch(wasmUrl, { cache: 'no-store' });
    const type = res.headers.get('content-type') || '';
    const body = res.ok ? await res.arrayBuffer() : null;
    return { url: wasmUrl, ok: res.ok, status: res.status, contentType: type, bytes: body ? body.byteLength : null };
  } catch (e) {
    return { url: wasmUrl, ok: false, status: null, contentType: '', bytes: null, error: errorMessage(e) };
  }
}
