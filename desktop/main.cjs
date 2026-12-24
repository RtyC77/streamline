const { app, BrowserWindow, desktopCapturer, ipcMain, shell } = require('electron');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { release } = require('node:os');
const { chooseSource } = require('./picker.cjs');
const { updateDesktop } = require('./update.cjs');

const site = new URL(!app.isPackaged && process.env.STREAMLINE_DEV_URL || 'https://streamlite-live.netlify.app');
const canIsolate = process.platform === 'win32' && process.arch === 'x64' && Number(release().split('.')[2]) >= 20348;
const audioSessions = new Map();
let window;
let prepared;
let choosing = false;

function fromSite(url) {
  return URL.canParse(url) && new URL(url).origin === site.origin;
}

function isAppFrame(frame) {
  return window && !window.isDestroyed() && frame === window.webContents.mainFrame && fromSite(frame.url);
}

function stopAudio(id) {
  const session = audioSessions.get(id);
  audioSessions.delete(id);
  if (prepared?.id === id) prepared = undefined;
  if (!session) return;
  clearInterval(session.check);
  try { session.capture.stop(); } catch (error) { console.warn('Encerramento de áudio:', error.message); }
}

function resetAudio() {
  prepared = undefined;
  for (const id of audioSessions.keys()) stopAudio(id);
}

function startAudio(id, source, frame) {
  const match = /^window:(\d+):/.exec(source.id);
  if (!match || audioSessions.size >= 2) throw new Error('Fonte de áudio indisponível.');
  const user32 = require('koffi').load('user32.dll');
  const owner = user32.func('uint32_t GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32_t *pid)');
  const pid = [0];
  if (!owner(BigInt(match[1]), pid) || !pid[0] || pid[0] === process.pid) throw new Error('Janela indisponível.');

  const { LoopbackCapture } = require('loopback-capture');
  const capture = new LoopbackCapture();
  capture.start(pid[0], chunk => {
    if (audioSessions.has(id) && !frame.isDestroyed()) frame.send('streamline:pcm', id, chunk);
  });
  const check = setInterval(() => {
    const currentPid = [0];
    if (!capture.lastError && owner(BigInt(match[1]), currentPid) && currentPid[0] === pid[0]) return;
    stopAudio(id);
    if (!frame.isDestroyed()) frame.send('streamline:audio-ended', id);
  }, 500);
  audioSessions.set(id, { capture, check });
}

ipcMain.on('streamline:can-isolate', event => {
  event.returnValue = canIsolate && isAppFrame(event.senderFrame);
});
ipcMain.handle('streamline:prepare-audio', event => {
  if (!canIsolate || !isAppFrame(event.senderFrame) || choosing) throw new Error('Captura indisponível.');
  const id = randomUUID();
  prepared = { id, expires: Date.now() + 5000 };
  return id;
});
ipcMain.handle('streamline:has-audio', (event, id) => isAppFrame(event.senderFrame) && audioSessions.has(id));
ipcMain.on('streamline:stop-audio', (event, id) => {
  if (isAppFrame(event.senderFrame)) stopAudio(id);
});
ipcMain.handle('streamline:update-desktop', event => {
  if (isAppFrame(event.senderFrame)) return updateDesktop(window);
});

function openWindow() {
  window = new BrowserWindow({
    title: 'StreamLine Desktop', width: 1240, height: 820,
    backgroundColor: '#0b0e17', autoHideMenuBar: true,
    icon: join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), partition: 'persist:streamline',
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  const contents = window.webContents;
  const allowed = new Set(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write']);
  contents.session.setPermissionCheckHandler((sender, permission, origin, details) =>
    sender === contents && fromSite(origin) && details.isMainFrame === true && allowed.has(permission));
  contents.session.setPermissionRequestHandler((sender, permission, grant, details) =>
    grant(sender === contents && details.isMainFrame === true && fromSite(details.requestingUrl) && allowed.has(permission)));
  contents.session.setDisplayMediaRequestHandler(async (request, grant) => {
    if (!isAppFrame(request.frame) || !request.userGesture || !request.videoRequested || choosing) return grant({});
    const isolated = !request.audioRequested && prepared?.expires >= Date.now() ? prepared.id : undefined;
    prepared = undefined;
    choosing = true;
    let response = {};
    try {
      const sources = await desktopCapturer.getSources({ types: isolated ? ['window'] : ['window', 'screen'], thumbnailSize: { width: 240, height: 136 } });
      const ownWindow = window.getMediaSourceId().split(':').slice(0, 2).join(':');
      const options = sources.filter(source => !source.id.startsWith(`${ownWindow}:`));
      const selection = await chooseSource(window, options, { isolated: Boolean(isolated), systemAudio: request.audioRequested });
      if (selection && isAppFrame(request.frame)) {
        const video = options.find(source => source.id === selection.id);
        if (video && isolated) startAudio(isolated, video, request.frame);
        if (video) response = { video, ...(selection.systemAudio && request.audioRequested ? { audio: 'loopback' } : {}) };
      }
    } catch (error) {
      if (isolated) stopAudio(isolated);
      console.warn('Captura:', error.message);
    } finally {
      choosing = false;
      grant(response);
    }
  });

  const navigate = event => { if (!fromSite(event.url)) event.preventDefault(); };
  contents.on('will-navigate', navigate);
  contents.on('will-redirect', navigate);
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) resetAudio();
  });
  contents.on('render-process-gone', resetAudio);
  window.on('closed', resetAudio);
  void window.loadURL(site.href).catch(error => console.error('Carregamento do StreamLine:', error.message));
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  void app.whenReady().then(openWindow);
  app.on('window-all-closed', () => app.quit());
} else app.quit();
