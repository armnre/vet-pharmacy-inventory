import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

/**
 * QR detector that never reaches out to a CDN: uses the phone's built-in detector when it has one
 * (Android Chrome), otherwise the bundled WebAssembly reader served from this site.
 */
export async function createQrDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (Native) {
    try {
      const formats = (await Native.getSupportedFormats?.()) ?? [];
      if (formats.includes('qr_code')) return new Native({ formats: ['qr_code'] });
    } catch {
      /* fall through to the bundled reader */
    }
  }
  const { BarcodeDetector, setZXingModuleOverrides } = await import('barcode-detector/pure');
  setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) });
  return new BarcodeDetector({ formats: ['qr_code'] });
}
