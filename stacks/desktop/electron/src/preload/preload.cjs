// The window's only door to the main process: a narrow API on window.kit (contextIsolation keeps the page and this
// script apart; the page gets no Node.js and no ipcRenderer). Every kit API call goes through kit.call(method, ...args),
// which the main process checks against its list of methods (src/main/service.js).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kit', {
  /** The packaged kit (kit.config.json, catalog), the server address, the light / dark choice. */
  boot: () => ipcRenderer.invoke('kit:boot'),
  /** One kit API call: { ok: true, value } or { ok: false, error: { message, code, status, url, body } }. */
  call: (method, ...args) => ipcRenderer.invoke('kit:call', String(method), args),
  /** Open a web page (Stripe Checkout, the web host dashboard) in the system browser. */
  openExternal: (url) => ipcRenderer.invoke('kit:open-external', String(url)),
  /** The meeting closed: the camera and microphone are no longer granted to its origin. */
  meetingClosed: () => ipcRenderer.invoke('kit:meeting-closed'),
  /** 'system', 'light' or 'dark'. */
  setScheme: (scheme) => ipcRenderer.invoke('kit:scheme', String(scheme)),
  setTitle: (title) => ipcRenderer.send('kit:title', String(title)),
  /** The window came back to the front. Returns a function that stops listening. */
  onFocus: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('kit:focus', listener);
    return () => ipcRenderer.removeListener('kit:focus', listener);
  },
});
