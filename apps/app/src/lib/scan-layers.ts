/**
 * A2 — Error-aware, layered QR decoding.
 *
 * Layers are tried in preference order: native BarcodeDetector → bundled zxing-wasm → jsQR (pure JS, no wasm).
 * Nothing is swallowed: every layer error is reported through `onError` and kept in the detector's error list.
 * Runtime rule: when the active layer reads nothing for `fallbackAfterMs` (3 s by default), the other layers get
 * one try on the same frame; whichever reads first is promoted to active. A layer that throws is demoted at once
 * and the next layer tries the same frame.
 */
import jsQR from 'jsqr';

export type LayerName = 'native' | 'zxing' | 'jsqr';

export type RgbaImage = { data: Uint8ClampedArray; width: number; height: number };

export type Layer = {
  name: LayerName;
  /** Raw decoded strings; empty when nothing was found. Throws when the layer itself cannot run. */
  detect: (source: unknown) => Promise<string[]>;
};

export type LayerError = { layer: LayerName; phase: 'selftest' | 'detect'; message: string; at: number };

export type SelfTest = { layer: LayerName; ok: boolean; ms: number; code?: string; error?: string; missing?: boolean };

export type DecodeResult = { rawValue: string; layer: LayerName };

export type LayeredOptions = {
  fallbackAfterMs?: number;
  now?: () => number;
  onError?: (e: LayerError) => void;
  onPromote?: (layer: LayerName) => void;
};

export type LayeredDetector = {
  detect: (source: unknown) => Promise<DecodeResult | null>;
  readonly active: LayerName | undefined;
  readonly order: LayerName[];
  readonly errors: LayerError[];
};

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  return String(e);
}

function pick(list: unknown): string {
  if (!Array.isArray(list)) return '';
  for (const item of list) {
    const v = typeof item === 'string' ? item : (item as { rawValue?: unknown; data?: unknown })?.rawValue ?? (item as { data?: unknown })?.data;
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/** jsQR works on RGBA pixels; `inversionAttempts: 'attemptBoth'` also reads light-on-dark codes. */
export function decodeJsQr(image: RgbaImage): string[] {
  const { data, width, height } = image;
  if (!width || !height || data.length < width * height * 4) return [];
  const res = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  const v = res?.data?.trim();
  return v ? [v] : [];
}

/** Converts RGBA pixels to grayscale (kept in the alpha channel) so the pure-JS reader gets a uniform buffer. */
export function toGrayscale(image: RgbaImage): RgbaImage {
  const { data, width, height } = image;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const y = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    out[i] = y;
    out[i + 1] = y;
    out[i + 2] = y;
    out[i + 3] = 255;
  }
  return { data: out, width, height };
}

/** Runs every layer once against a clean, app-generated QR. Only layers that pass are usable at runtime. */
export async function selfTestLayers(
  layers: Layer[],
  image: unknown,
  expected: string,
  onError?: (e: LayerError) => void,
  now: () => number = Date.now,
): Promise<{ results: SelfTest[]; usable: Layer[] }> {
  const results: SelfTest[] = [];
  const usable: Layer[] = [];
  for (const layer of layers) {
    const t0 = now();
    try {
      const code = pick(await layer.detect(image));
      const ms = Math.max(0, Math.round((now() - t0) * 10) / 10);
      const ok = Boolean(code) && (!expected || code.toUpperCase() === expected.toUpperCase());
      if (ok) {
        usable.push(layer);
        results.push({ layer: layer.name, ok: true, ms, code });
      } else {
        const error = code ? `کد ناخوانا: ${code}` : 'کدی تشخیص داده نشد';
        onError?.({ layer: layer.name, phase: 'selftest', message: error, at: now() });
        results.push({ layer: layer.name, ok: false, ms, error });
      }
    } catch (e) {
      const ms = Math.max(0, Math.round((now() - t0) * 10) / 10);
      const error = errorMessage(e);
      onError?.({ layer: layer.name, phase: 'selftest', message: error, at: now() });
      results.push({ layer: layer.name, ok: false, ms, error });
    }
  }
  return { results, usable };
}

export function createLayeredDetector(layers: Layer[], opts: LayeredOptions = {}): LayeredDetector {
  const fallbackAfterMs = opts.fallbackAfterMs ?? 3000;
  const now = opts.now ?? Date.now;
  const order = layers.filter((l, i) => layers.findIndex(x => x.name === l.name) === i);
  const errors: LayerError[] = [];
  let lastReadAt = now();

  const report = (layer: LayerName, phase: LayerError['phase'], message: string) => {
    const e: LayerError = { layer, phase, message, at: now() };
    errors.push(e);
    if (errors.length > 100) errors.splice(0, errors.length - 100);
    opts.onError?.(e);
  };

  const moveTo = (layer: Layer, index: number) => {
    const from = order.indexOf(layer);
    if (from < 0) return;
    const to = Math.min(index, order.length - 1);
    if (from !== to) {
      order.splice(from, 1);
      order.splice(to, 0, layer);
    }
  };

  const run = async (layer: Layer, source: unknown): Promise<{ code: string; failed: boolean }> => {
    try {
      return { code: pick(await layer.detect(source)), failed: false };
    } catch (e) {
      report(layer.name, 'detect', errorMessage(e));
      return { code: '', failed: true };
    }
  };

  return {
    async detect(source) {
      const started = now();
      const primary = order[0];
      if (!primary) return null;
      const first = await run(primary, source);
      if (first.code) {
        lastReadAt = now();
        return { rawValue: first.code, layer: primary.name };
      }
      if (first.failed) {
        // A broken layer must not block the reader: send it to the back so the next layer leads.
        moveTo(primary, order.length - 1);
      } else if (started - lastReadAt < fallbackAfterMs) {
        return null;
      }
      // Stalled for `fallbackAfterMs` or the active layer failed: give the remaining layers one try on this frame.
      const rest = order.filter(l => l !== primary);
      for (const layer of rest) {
        const r = await run(layer, source);
        if (r.code) {
          moveTo(layer, 0);
          if (layer.name !== primary.name) opts.onPromote?.(layer.name);
          lastReadAt = now();
          return { rawValue: r.code, layer: layer.name };
        }
        if (r.failed) moveTo(layer, order.length - 1);
      }
      lastReadAt = now();
      return null;
    },
    get active() {
      return order[0]?.name;
    },
    get order() {
      return order.map(l => l.name);
    },
    get errors() {
      return errors.slice();
    },
  };
}
