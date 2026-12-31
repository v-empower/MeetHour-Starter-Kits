// The theme photo (src/lib/photo.ts): native HTTP on phones, shown from a blob: URL; the URL itself in a browser.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('@capacitor/core');
  vi.resetModules();
});

async function withNative(native: boolean, request: (o: Record<string, unknown>) => Promise<unknown>) {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => native, getPlatform: () => (native ? 'android' : 'web') },
    CapacitorHttp: { request },
  }));
  return import('../src/lib/photo');
}

describe('the theme photo', () => {
  it('is fetched with native HTTP on a phone and shown from memory', async () => {
    const request = vi.fn(async () => ({ status: 200, data: btoa('\xff\xd8\xff jpeg bytes'), headers: { 'Content-Type': 'image/jpeg' }, url: '' }));
    // jsdom has no createObjectURL: stand in for it.
    const created = vi.fn((_blob: Blob) => 'blob:photo-1');
    Object.defineProperty(URL, 'createObjectURL', { value: created, configurable: true, writable: true });
    const { loadPhoto } = await withNative(true, request);
    expect(await loadPhoto('http://10.0.2.2:3830/themes/clinic.jpg')).toBe('blob:photo-1');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: 'http://10.0.2.2:3830/themes/clinic.jpg', method: 'GET', responseType: 'blob' }));
    const blob = created.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe('\xff\xd8\xff jpeg bytes'.length);
  });

  it('gives up quietly (the theme gradient stays) when the server answers no image', async () => {
    const { loadPhoto } = await withNative(true, async () => ({ status: 404, data: '', headers: {}, url: '' }));
    expect(await loadPhoto('http://10.0.2.2:3830/themes/x.jpg')).toBeNull();
    const html = await withNative(true, async () => ({ status: 200, data: btoa('<html>'), headers: { 'content-type': 'text/html' }, url: '' }));
    expect(await html.loadPhoto('http://10.0.2.2:3830/themes/x.jpg')).toBeNull();
    const down = await withNative(true, async () => { throw new Error('offline'); });
    expect(await down.loadPhoto('http://10.0.2.2:3830/themes/x.jpg')).toBeNull();
    expect(await down.loadPhoto(null)).toBeNull();
  });

  it('is the URL itself in a desktop browser', async () => {
    const request = vi.fn();
    const { loadPhoto } = await withNative(false, request);
    expect(await loadPhoto('http://localhost:8100/themes/clinic.jpg')).toBe('http://localhost:8100/themes/clinic.jpg');
    expect(request).not.toHaveBeenCalled();
  });
});
