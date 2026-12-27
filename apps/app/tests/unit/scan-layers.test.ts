import { describe, expect, it, vi } from 'vitest';
import QRCode from 'qrcode';
import {
  createLayeredDetector,
  decodeJsQr,
  selfTestLayers,
  toGrayscale,
  type Layer,
  type LayerError,
  type RgbaImage,
} from '../../src/lib/scan-layers';

const CODE = 'PK-ABCDEFGHJKLMNPQR';

/** Draws a QR as RGBA pixels (same algorithm as the in-app self-test). */
function qrImage(text: string, { scale = 6, quiet = 4, invert = false } = {}): RgbaImage {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const side = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  const dark = invert ? 255 : 0;
  const light = invert ? 0 : 255;
  for (let py = 0; py < side; py++) {
    for (let px = 0; px < side; px++) {
      const mx = Math.floor(px / scale) - quiet;
      const my = Math.floor(py / scale) - quiet;
      const on = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx);
      const v = on ? dark : light;
      const i = (py * side + px) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: side, height: side };
}

const blank = (w = 64, h = 64): RgbaImage => ({ data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h });

const layer = (name: Layer['name'], detect: Layer['detect']): Layer => ({ name, detect });
const reads = (name: Layer['name'], value: string, spy?: () => void): Layer => layer(name, async () => { spy?.(); return [value]; });
const empty = (name: Layer['name'], spy?: () => void): Layer => layer(name, async () => { spy?.(); return []; });
const fails = (name: Layer['name'], message: string, spy?: () => void): Layer => layer(name, async () => { spy?.(); throw new Error(message); });

describe('jsQR layer (pure JS, no wasm)', () => {
  it('reads a clean QR image', () => {
    expect(decodeJsQr(qrImage(CODE))).toEqual([CODE]);
  });
  it('reads a light-on-dark QR (inversionAttempts: attemptBoth)', () => {
    expect(decodeJsQr(qrImage(CODE, { invert: true }))).toEqual([CODE]);
  });
  it('reads a grayscaled copy (the runtime path)', () => {
    const img = qrImage(CODE);
    const g = toGrayscale(img);
    expect(g.data.length).toBe(img.data.length);
    expect(g.data[3]).toBe(255);
    expect(decodeJsQr(g)).toEqual([CODE]);
  });
  it('returns nothing for a blank image or malformed input', () => {
    expect(decodeJsQr(blank())).toEqual([]);
    expect(decodeJsQr({ data: new Uint8ClampedArray(4), width: 0, height: 0 })).toEqual([]);
  });
});

describe('self-test of layers', () => {
  it('accepts only the layer that reads the expected code and reports every failure', async () => {
    const errors: LayerError[] = [];
    const { results, usable } = await selfTestLayers(
      [empty('native'), fails('zxing', 'wasm blocked'), reads('jsqr', CODE)],
      'image',
      CODE,
      e => errors.push(e),
    );
    expect(usable.map(l => l.name)).toEqual(['jsqr']);
    expect(results.map(r => [r.layer, r.ok])).toEqual([['native', false], ['zxing', false], ['jsqr', true]]);
    expect(results[0].error).toContain('کدی تشخیص داده نشد');
    expect(results[1].error).toBe('wasm blocked');
    expect(results[2].code).toBe(CODE);
    // Nothing is swallowed: both failures reached the error callback.
    expect(errors.map(e => [e.layer, e.phase, e.message])).toEqual([
      ['native', 'selftest', 'کدی تشخیص داده نشد'],
      ['zxing', 'selftest', 'wasm blocked'],
    ]);
  });
  it('rejects a layer that reads a different code', async () => {
    const errors: LayerError[] = [];
    const { usable, results } = await selfTestLayers([reads('native', 'PK-WRONG')], 'x', CODE, e => errors.push(e));
    expect(usable).toEqual([]);
    expect(results[0].error).toContain('کد ناخوانا');
    expect(errors).toHaveLength(1);
  });
  it('measures time with the injected clock', async () => {
    let t = 100;
    const slow = layer('zxing', async () => { t += 42; return [CODE]; });
    const { results } = await selfTestLayers([slow], 'x', CODE, undefined, () => t);
    expect(results[0]).toMatchObject({ layer: 'zxing', ok: true, ms: 42 });
  });
});

describe('layered detector at runtime', () => {
  function setup(layers: Layer[], fallbackAfterMs = 3000) {
    let t = 0;
    const errors: LayerError[] = [];
    const promoted: string[] = [];
    const d = createLayeredDetector(layers, {
      fallbackAfterMs,
      now: () => t,
      onError: e => errors.push(e),
      onPromote: layer => promoted.push(layer),
    });
    return { d, errors, promoted, set: (v: number) => { t = v; }, advance: (v: number) => { t += v; } };
  }

  it('uses the first layer while it reads, and never touches the others', async () => {
    const spy = vi.fn();
    const { d } = setup([reads('native', CODE), empty('zxing', spy), empty('jsqr', spy)]);
    expect(d.active).toBe('native');
    expect(await d.detect('frame')).toEqual({ rawValue: CODE, layer: 'native' });
    expect(spy).not.toHaveBeenCalled();
    expect(d.errors).toEqual([]);
  });

  it('does not fall back before 3 s of silence, then tries the next layers on the same frame', async () => {
    let zxingCalls = 0;
    const { d, set, promoted } = setup([empty('native'), reads('zxing', CODE, () => { zxingCalls++; }), empty('jsqr')]);
    expect(await d.detect('frame')).toBeNull();
    set(2999);
    expect(await d.detect('frame')).toBeNull();
    expect(zxingCalls).toBe(0);
    set(3000);
    expect(await d.detect('frame')).toEqual({ rawValue: CODE, layer: 'zxing' });
    expect(zxingCalls).toBe(1);
    // Promoted: later frames go straight to zxing.
    expect(d.active).toBe('zxing');
    expect(d.order[0]).toBe('zxing');
    expect(promoted).toEqual(['zxing']);
    set(3500);
    expect(await d.detect('frame')).toEqual({ rawValue: CODE, layer: 'zxing' });
    expect(zxingCalls).toBe(2);
  });

  it('a successful read resets the silence clock', async () => {
    let n = 0;
    const primary = layer('native', async () => (++n === 1 ? [CODE] : []));
    const spy = vi.fn();
    const { d, set } = setup([primary, reads('zxing', CODE, spy)]);
    expect(await d.detect('f')).toEqual({ rawValue: CODE, layer: 'native' });
    set(2500);
    expect(await d.detect('f')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    set(5500);
    expect(await d.detect('f')).toEqual({ rawValue: CODE, layer: 'zxing' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a throwing layer is reported (never swallowed) and the next layer takes over immediately', async () => {
    const { d, errors, promoted } = setup([fails('native', 'BarcodeDetector crashed'), reads('zxing', CODE)]);
    expect(await d.detect('frame')).toEqual({ rawValue: CODE, layer: 'zxing' });
    expect(errors).toEqual([{ layer: 'native', phase: 'detect', message: 'BarcodeDetector crashed', at: 0 }]);
    expect(promoted).toEqual(['zxing']);
    expect(d.active).toBe('zxing');
    expect(d.order).toEqual(['zxing', 'native']);
    expect(d.errors).toHaveLength(1);
  });

  it('reports every sequential failure when all layers fail', async () => {
    const { d, errors } = setup([fails('native', 'boom-native'), fails('zxing', 'wasm missing'), fails('jsqr', 'bad buffer')]);
    expect(await d.detect('frame')).toBeNull();
    expect(errors.map(e => e.layer)).toEqual(['native', 'zxing', 'jsqr']);
    expect(errors.map(e => e.message)).toEqual(['boom-native', 'wasm missing', 'bad buffer']);
    expect(d.errors).toHaveLength(3);
  });

  it('when a fallback throws, it is demoted and the last fallback still gets its try', async () => {
    let calls = '';
    const { d, errors, promoted, set } = setup([empty('native', () => { calls += 'n'; }), fails('zxing', 'compile error', () => { calls += 'z'; }), reads('jsqr', CODE, () => { calls += 'j'; })]);
    set(3000); // the active layer has been silent for the fallback window
    const r = await d.detect('frame');
    expect(r).toEqual({ rawValue: CODE, layer: 'jsqr' });
    expect(calls).toBe('nzj');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ layer: 'zxing', phase: 'detect', message: 'compile error' });
    expect(promoted).toEqual(['jsqr']);
    expect(d.order).toEqual(['jsqr', 'native', 'zxing']);
  });

  it('after the fallback window expired, each frame retries the remaining layers and reports repeated errors', async () => {
    let t = 0;
    const errs: LayerError[] = [];
    const d = createLayeredDetector([fails('native', 'x'), empty('zxing'), empty('jsqr')], { fallbackAfterMs: 1000, now: () => t, onError: e => errs.push(e) });
    expect(await d.detect('f')).toBeNull();
    expect(d.active).toBe('zxing'); // native sent to the back after throwing
    t = 1000;
    expect(await d.detect('f')).toBeNull();
    expect(d.order).toEqual(['zxing', 'jsqr', 'native']);
    t = 2000;
    expect(await d.detect('f')).toBeNull();
    // native threw on the first frame and again on each retry after the window: three reports, nothing swallowed
    expect(errs.filter(e => e.layer === 'native')).toHaveLength(3);
  });

  it('deduplicates layer names and keeps the error ring bounded', async () => {
    let t = 0;
    const d = createLayeredDetector([fails('native', 'e'), fails('native', 'e')], { fallbackAfterMs: 1, now: () => t });
    expect(d.order).toEqual(['native']);
    for (let i = 0; i < 130; i++) {
      t += 10;
      await d.detect('f');
    }
    expect(d.errors.length).toBe(100);
  });

  it('returns null without calling anything when no layer is usable', async () => {
    const d = createLayeredDetector([]);
    expect(await d.detect('f')).toBeNull();
    expect(d.active).toBeUndefined();
  });

  it('integrates a real jsQR layer behind a dead primary layer', async () => {
    const img = qrImage(CODE);
    const d = createLayeredDetector([
      layer('zxing', async () => { throw new Error('WebAssembly blocked by CSP'); }),
      layer('jsqr', async src => decodeJsQr(toGrayscale(src as RgbaImage))),
    ]);
    expect(await d.detect(img)).toEqual({ rawValue: CODE, layer: 'jsqr' });
    expect(d.errors[0]).toMatchObject({ layer: 'zxing', phase: 'detect', message: 'WebAssembly blocked by CSP' });
    expect(d.order).toEqual(['jsqr', 'zxing']);
  });
});
