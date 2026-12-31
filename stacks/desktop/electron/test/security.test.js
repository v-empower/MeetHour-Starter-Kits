// The window's security rules (src/shared/security.js), applied by the main process: camera and microphone only for
// the meeting's own origin, links to the browser (https), the app's own files only, and the page's CSP.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appPath, contentSecurityPolicy, contentType, isAppUrl, isExternalUrlAllowed, originOf, permissionAllowed } from '../src/shared/security.js';
import { serverUrl } from '../src/shared/join.js';

const meeting = serverUrl('meethour.io');

describe('permissions: only the meeting origin, only while a meeting is open', () => {
  it('grants camera and microphone to https://<join.domain>', () => {
    expect(meeting).toBe('https://meethour.io');
    expect(permissionAllowed({ permission: 'media', requestingUrl: 'https://meethour.io/MHR1?mt=x', allowedOrigin: meeting, mediaTypes: ['audio', 'video'] })).toBe(true);
    expect(permissionAllowed({ permission: 'media', securityOrigin: 'https://meethour.io', allowedOrigin: meeting })).toBe(true);
    expect(permissionAllowed({ permission: 'fullscreen', requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting })).toBe(true);
    expect(permissionAllowed({ permission: 'display-capture', requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting })).toBe(true);
    expect(permissionAllowed({ permission: 'storage-access', requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting })).toBe(true);
  });

  it('refuses every other origin, the app page itself, and any time no meeting is open', () => {
    const ask = (over) => permissionAllowed({ permission: 'media', requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting, ...over });
    expect(ask({ allowedOrigin: null })).toBe(false);
    expect(ask({ requestingUrl: 'https://evil.example/x' })).toBe(false);
    expect(ask({ requestingUrl: 'https://meethour.io.evil.example/x' })).toBe(false);
    expect(ask({ requestingUrl: 'http://meethour.io/x' })).toBe(false);
    expect(ask({ requestingUrl: 'app://kit/renderer/index.html' })).toBe(false);
    expect(ask({ requestingUrl: 'https://api.meethour.io/x' })).toBe(false);
    expect(ask({ allowedOrigin: 'http://meethour.io' })).toBe(false);
    expect(ask({ securityOrigin: 'https://evil.example', requestingUrl: 'https://meethour.io/x' })).toBe(false);
  });

  it('refuses what a meeting does not need', () => {
    for (const permission of ['geolocation', 'notifications', 'midi', 'midiSysex', 'pointerLock', 'openExternal', 'hid', 'serial', 'usb', 'clipboard-read']) {
      expect(permissionAllowed({ permission, requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting })).toBe(false);
    }
    expect(permissionAllowed({ permission: 'media', requestingUrl: 'https://meethour.io/x', allowedOrigin: meeting, mediaTypes: ['video', 'screen'] })).toBe(false);
  });

  it('the meeting origin comes from the join domain, whatever form it has', () => {
    expect(serverUrl('https://meethour.io/')).toBe('https://meethour.io');
    expect(serverUrl('Video.Example.com')).toBe('https://video.example.com');
    expect(serverUrl('')).toBe('https://meethour.io');
    expect(serverUrl('bad domain/<x>')).toBe('https://meethour.io');
    expect(originOf('not a url')).toBe('');
  });
});

describe('links and navigation', () => {
  it('opens https links (Stripe Checkout) and the kit server on this computer in the browser, nothing else', () => {
    expect(isExternalUrlAllowed('https://checkout.stripe.com/c/pay/cs_test_1')).toBe(true);
    expect(isExternalUrlAllowed('http://localhost:3730/host')).toBe(true);
    expect(isExternalUrlAllowed('http://127.0.0.1:3730/host')).toBe(true);
    for (const url of ['http://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'smb://share', 'https://user:pw@example.com', 'mailto:x@example.com', 'nope']) {
      expect(isExternalUrlAllowed(url)).toBe(false);
    }
  });

  it('keeps the window on the app pages', () => {
    expect(isAppUrl('app://kit/renderer/index.html#/book')).toBe(true);
    expect(isAppUrl('https://meethour.io/')).toBe(false);
    expect(isAppUrl('app://other/renderer/index.html')).toBe(false);
    expect(isAppUrl('file:///Users/x/index.html')).toBe(false);
  });

  it('serves renderer/ and shared/ files only', () => {
    expect(appPath('app://kit/renderer/index.html')).toBe('renderer/index.html');
    expect(appPath('app://kit/')).toBe('renderer/index.html');
    expect(appPath('app://kit/shared/api.js')).toBe('shared/api.js');
    expect(appPath('app://kit/renderer/screens/home.js?x=1')).toBe('renderer/screens/home.js');
    for (const url of ['app://kit/main/main.js', 'app://kit/preload/preload.cjs', 'app://kit/renderer/../main/main.js', 'app://kit/renderer/%2e%2e/main/main.js',
      'app://kit/renderer/.hidden', 'app://kit/renderer/a%5Cb', 'app://other/renderer/index.html', 'https://kit/renderer/index.html', 'app://kit/renderer//x.js', 'app://kit/renderer/%zz']) {
      expect(appPath(url)).toBeNull();
    }
    expect(contentType('renderer/app.js')).toMatch(/javascript/);
    expect(contentType('renderer/kit.css')).toMatch(/css/);
    expect(contentType('renderer/feather.json')).toMatch(/json/);
    expect(contentType('renderer/x.bin')).toBe('application/octet-stream');
  });
});

describe('Content-Security-Policy', () => {
  it('allows its own scripts, the https External API script and https meeting frames; no plugins, no inline scripts', () => {
    const csp = contentSecurityPolicy();
    expect(csp).toContain("script-src 'self' https:");
    expect(csp).toContain('frame-src https:');
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(csp).not.toMatch(/script-src[^;]*http:/);
  });

  it('is the same in index.html as the header the main process sends', () => {
    const html = readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
    const meta = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    expect(meta).toBe(contentSecurityPolicy());
  });
});

describe('the main process window settings', () => {
  const main = readFileSync(new URL('../src/main/main.js', import.meta.url), 'utf8');
  it('isolates the page: contextIsolation on, nodeIntegration off, sandbox on, a preload script', () => {
    expect(main).toMatch(/contextIsolation: true/);
    expect(main).toMatch(/nodeIntegration: false/);
    expect(main).toMatch(/sandbox: true/);
    expect(main).toMatch(/preload: join\(appRoot, 'src', 'preload', 'preload\.cjs'\)/);
    expect(main).toMatch(/setPermissionRequestHandler/);
    expect(main).not.toMatch(/setInterfaceConfigOverride/);
  });
  it('exposes only the narrow API in the preload script', () => {
    const preload = readFileSync(new URL('../src/preload/preload.cjs', import.meta.url), 'utf8');
    expect(preload).toMatch(/contextBridge\.exposeInMainWorld\('kit'/);
    expect(preload.match(/exposeInMainWorld/g)).toHaveLength(1);
    expect(preload).not.toMatch(/ipcRenderer:\s*ipcRenderer|send:\s*\(channel|invoke:\s*\(channel/);
  });
});
