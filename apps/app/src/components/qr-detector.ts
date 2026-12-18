import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

async function zxing(): Promise<Detector> {
  const { BarcodeDetector, setZXingModuleOverrides } = await import('barcode-detector/pure');
  setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) });
  return new BarcodeDetector({ formats: ['qr_code'] });
}

/**
 * QR detector that never reaches out to a CDN. Uses the phone's built-in detector when it has one,
 * and always keeps the bundled WebAssembly reader as a backup: some phones report a native detector
 * that never finds anything, so frames alternate between the two until one succeeds.
 */
export async function createQrDetector(): Promise<Detector> {
  const fallback = zxing();
  const Native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  let native: Detector | null = null;
  if (Native) {
    try {
      const formats = (await Native.getSupportedFormats?.()) ?? [];
      if (formats.includes('qr_code')) native = new Native({ formats: ['qr_code'] });
    } catch {
      native = null;
    }
  }
  const backup = await fallback;
  if (!native) return backup;
  let turn = 0;
  return {
    detect: async src => {
      turn++;
      const first = turn % 2 ? native! : backup;
      try {
        const r = await first.detect(src);
        if (r.length) return r;
      } catch {
        /* try the other one */
      }
      return turn % 4 === 0 ? backup.detect(src) : [];
    },
  };
}
