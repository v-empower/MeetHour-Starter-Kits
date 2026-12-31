// The Electron main process: one window with the kit's screens (src/renderer, served from app://kit), the kit API
// calls (src/main/service.js), and the rules that keep the window safe:
//  - contextIsolation on, nodeIntegration off, sandboxed renderer; the page talks to the main process only through the
//    narrow API of src/preload/preload.cjs;
//  - camera and microphone (and screen sharing) only for the meeting's own origin, https://<join.domain>, and only while
//    a meeting is open (session.setPermissionRequestHandler); every other permission is refused;
//  - the window never navigates away from the app; web links open in the system browser (Stripe Checkout included).
import { app, BrowserWindow, desktopCapturer, ipcMain, Menu, nativeTheme, protocol, safeStorage, session, shell, systemPreferences } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '../shared/api.js';
import { serverUrl } from '../shared/join.js';
import {
  APP_ORIGIN, APP_SCHEME, appPath, contentSecurityPolicy, contentType, isAppUrl, isExternalUrlAllowed, originOf, permissionAllowed,
} from '../shared/security.js';
import { appNameFrom, defaultApiBase, loadBundled } from './config.js';
import { createService, errorForWindow } from './service.js';
import { createStore, plainCodec } from './store.js';

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
]);

// Tests and side-by-side runs keep their data apart (KIT_USER_DATA=<folder>).
if (process.env.KIT_USER_DATA) app.setPath('userData', process.env.KIT_USER_DATA);
else app.setPath('userData', app.getPath('userData'));

const appRoot = app.getAppPath();
const bundled = loadBundled(appRoot);
const appName = appNameFrom(bundled.config, bundled.catalog);
app.setName(appName);

if (!app.requestSingleInstanceLock()) app.quit();

/** @type {BrowserWindow | null} */
let win = null;
/** https://<join.domain> while a meeting is open: the only origin that gets the camera and microphone. */
let meetingOrigin = null;

function codec() {
  // KIT_PLAIN_STORAGE=1 (tests): no keychain prompt. Otherwise the system keychain encrypts the host code and tokens.
  if (process.env.KIT_PLAIN_STORAGE === '1' || !safeStorage.isEncryptionAvailable()) return plainCodec;
  return {
    encrypt: (s) => `enc:${safeStorage.encryptString(s).toString('base64')}`,
    decrypt: (v) => {
      if (typeof v !== 'string') return null;
      if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
      return plainCodec.decrypt(v);
    },
  };
}

let store;
let service;

function setUp() {
  store = createStore({ file: join(app.getPath('userData'), 'kit-store.json'), codec: codec() });
  service = createService({
    store,
    makeClient: (baseUrl) => createClient({ baseUrl }),
    defaultApiBase: defaultApiBase(bundled.config),
    onJoin: (j) => {
      meetingOrigin = serverUrl(j.domain);
    },
  });
  nativeTheme.themeSource = store.scheme();
}

/** Only the app's own page may call the main process (not the meeting frame, not anything else). */
const fromApp = (event) => isAppUrl(event.senderFrame?.url ?? '') && event.sender === win?.webContents;

function registerIpc() {
  ipcMain.handle('kit:boot', (event) => {
    if (!fromApp(event)) return null;
    return {
      config: bundled.config,
      catalog: bundled.catalog,
      problem: bundled.problem,
      appName,
      settings: { serverAddress: store.serverAddress(), apiBase: service.apiBase(), defaultApiBase: defaultApiBase(bundled.config) },
      scheme: store.scheme(),
      platform: process.platform,
      versions: { app: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome },
    };
  });
  ipcMain.handle('kit:call', async (event, method, args) => {
    if (!fromApp(event)) return { ok: false, error: errorForWindow(new Error('Not allowed.')) };
    try {
      return { ok: true, value: await service.call(String(method), Array.isArray(args) ? args : []) };
    } catch (e) {
      return { ok: false, error: errorForWindow(e) };
    }
  });
  ipcMain.handle('kit:open-external', async (event, url) => {
    if (!fromApp(event) || !isExternalUrlAllowed(url)) return false;
    await shell.openExternal(String(url));
    return true;
  });
  ipcMain.handle('kit:meeting-closed', (event) => {
    if (fromApp(event)) meetingOrigin = null;
    return true;
  });
  ipcMain.handle('kit:scheme', (event, scheme) => {
    if (!fromApp(event)) return store.scheme();
    store.setScheme(scheme);
    nativeTheme.themeSource = store.scheme();
    return store.scheme();
  });
  ipcMain.on('kit:title', (event, title) => {
    if (fromApp(event) && win && typeof title === 'string' && title.trim()) win.setTitle(title.trim().slice(0, 120));
  });
}

function registerProtocol() {
  const csp = contentSecurityPolicy();
  protocol.handle(APP_SCHEME, async (request) => {
    const rel = appPath(request.url);
    if (!rel) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(join(appRoot, 'src', rel));
      const headers = { 'content-type': contentType(rel), 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' };
      if (rel.endsWith('.html')) headers['content-security-policy'] = csp;
      return new Response(body, { status: 200, headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

const MAC_MEDIA = { audio: 'microphone', video: 'camera' };

function registerPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    const ok = permissionAllowed({
      permission, requestingUrl: details.requestingUrl, securityOrigin: details.securityOrigin, allowedOrigin: meetingOrigin, mediaTypes: details.mediaTypes,
    });
    if (!ok) return callback(false);
    // macOS asks the person once per app for the camera and the microphone (Info.plist NSCameraUsageDescription ...).
    if (permission === 'media' && process.platform === 'darwin') {
      for (const type of details.mediaTypes ?? []) {
        const device = MAC_MEDIA[type];
        if (device && systemPreferences.getMediaAccessStatus(device) === 'not-determined') {
          try {
            await systemPreferences.askForMediaAccess(device);
          } catch {
            /* the meeting shows its own "no camera" state */
          }
        }
      }
    }
    callback(true);
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    permissionAllowed({ permission, securityOrigin: requestingOrigin, allowedOrigin: meetingOrigin }));
  // Screen sharing from the meeting: the system picker on macOS 15+, else the first screen.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const origin = originOf(request.securityOrigin || request.frame?.url || '');
    if (!meetingOrigin || origin !== meetingOrigin) return callback(null);
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => callback(sources[0] ? { video: sources[0] } : null))
      .catch(() => callback(null));
  }, { useSystemPicker: true });
}

function guardContents() {
  app.on('web-contents-created', (_event, contents) => {
    // New windows: web links go to the system browser, nothing opens inside the app.
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalUrlAllowed(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (isAppUrl(url)) return;
      event.preventDefault();
      if (isExternalUrlAllowed(url)) shell.openExternal(url);
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ label: appName, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 390,
    minHeight: 560,
    title: appName,
    show: false,
    backgroundColor: dark ? '#0b1220' : '#ffffff',
    webPreferences: {
      preload: join(appRoot, 'src', 'preload', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  // Back in front (after Stripe Checkout in the browser, for example): the screens ask the kit server again.
  win.on('focus', () => win?.webContents.send('kit:focus'));
  win.on('closed', () => {
    win = null;
    meetingOrigin = null;
  });
  win.loadURL(`${APP_ORIGIN}/renderer/index.html`);
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  setUp();
  registerProtocol();
  registerPermissions();
  registerIpc();
  guardContents();
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
