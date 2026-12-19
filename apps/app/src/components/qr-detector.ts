import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export type Detector = { detect: (source: CanvasImageSource | ImageBitmap) => Promise<Array<{ rawValue: string }>> };

/** Thrown when the bundled reader can't load (blocked wasm, CSP, slow network). */
export class ReaderLoadError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ReaderLoadError('timeout')), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e instanceof ReaderLoadError ? e : new ReaderLoadError(String(e))); });
  });
}

let zxingPromise: Promise<Detector> | null = null;

/** Bundled ZXing reader, served from the app itself (never a CDN). Warmed once by a test decode. */
function zxing(): Promise<Detector> {
  zxingPromise ??= (async () => {
    const { BarcodeDetector, setZXingModuleOverrides } = await import('barcode-detector/pure');
    setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) });
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    // Warm-up decode: forces the wasm to load now, so a blocked file surfaces as an error here, not as silence later.
    await d.detect(new ImageData(8, 8));
    return d as unknown as Detector;
  })();
  const p = withTimeout(zxingPromise, 8000);
  p.catch(() => { zxingPromise = null; });
  return p;
}

type NativeCtor = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  if (!Native) return null;
  try {
    const formats = (await Native.getSupportedFormats?.()) ?? [];
    return formats.includes('qr_code') ? new Native({ formats: ['qr_code'] }) : null;
  } catch {
    return null;
  }
}

/**
 * QR detector. Prefers the phone's built-in detector (Chrome Android) and keeps the bundled
 * WebAssembly reader as backup, because some phones report a native detector that never finds anything.
 * Throws ReaderLoadError only when neither is available.
 */
export async function createQrDetector(): Promise<Detector> {
  const native = await nativeDetector();
  let backup: Detector | null = null;
  try {
    backup = await zxing();
  } catch (e) {
    if (!native) throw e;
    console.error('ZXing reader failed to load; using native detector only', e);
  }
  if (!native) return backup!;
  if (!backup) return native;
  let turn = 0;
  return {
    detect: async src => {
      turn++;
      const [a, b] = turn % 3 === 0 ? [backup!, native] : [native, backup!];
      try {
        const r = await a.detect(src);
        if (r.length) return r;
      } catch { /* fall through */ }
      try {
        return turn % 2 === 0 ? await b.detect(src) : [];
      } catch {
        return [];
      }
    },
  };
}
