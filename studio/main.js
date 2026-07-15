const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fsp = require('node:fs/promises');
const ig = require('./ig.js');
const analyzer = require('./analyzer.js');
const creator = require('./creator.js');
const exporter = require('./exporter.js');
const config = require('./config.js');

function maskToken(token) {
  if (!token) return '';
  return token.length <= 12 ? '••••' : `${token.slice(0, 6)}…${token.slice(-4)}`;
}

function workFilePath() {
  return path.join(app.getPath('userData'), 'last-work.json');
}

function libraryFilePath() {
  return path.join(app.getPath('userData'), 'library.json');
}

async function readLibrary() {
  try {
    const list = JSON.parse(await fsp.readFile(libraryFilePath(), 'utf-8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeLibrary(list) {
  await fsp.writeFile(libraryFilePath(), JSON.stringify(list), 'utf-8');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

ipcMain.handle('ig:check-login', () => ig.isLoggedIn());
ipcMain.handle('ig:login', () => ig.openLoginWindow());
ipcMain.handle('ig:search', (event, { type, query }) => ig.search(type, query));
ipcMain.handle('ig:post-detail', (event, shortcode) => ig.getPostDetail(shortcode));
ipcMain.handle('ig:download-image', (event, url) =>
  ig.downloadPostImage(url, (progress) => event.sender.send('download:progress', progress))
);
ipcMain.handle('ig:list-archive', () => ig.listArchive());
ipcMain.handle('ig:pick-images', () => ig.pickImages());
ipcMain.handle('analyze:cardnews', (event, { images, caption }) => analyzer.analyzeCardNews(images, caption));
ipcMain.handle('settings:get-token-status', () => {
  const token = config.get('REPLICATE_API_TOKEN') || '';
  return { hasToken: !!token, preview: maskToken(token) };
});
ipcMain.handle('settings:set-token', (event, token) => {
  const t = (token || '').trim();
  config.set('REPLICATE_API_TOKEN', t);
  return { hasToken: !!t, preview: maskToken(t) };
});

ipcMain.handle('work:save', async (event, payload) => {
  try {
    await fsp.writeFile(workFilePath(), JSON.stringify(payload), 'utf-8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});
ipcMain.handle('work:load', async () => {
  try {
    return JSON.parse(await fsp.readFile(workFilePath(), 'utf-8'));
  } catch {
    return null;
  }
});
ipcMain.handle('work:clear', async () => {
  try {
    await fsp.unlink(workFilePath());
  } catch {
    // nothing to clear
  }
  return { ok: true };
});

ipcMain.handle('library:list', () => readLibrary());
ipcMain.handle('library:save', async (event, entry) => {
  const list = await readLibrary();
  const idx = list.findIndex((x) => x.id === entry.id);
  if (idx >= 0) list[idx] = entry;
  else list.unshift(entry);
  await writeLibrary(list);
  return list;
});
ipcMain.handle('library:delete', async (event, id) => {
  const list = (await readLibrary()).filter((x) => x.id !== id);
  await writeLibrary(list);
  return list;
});

ipcMain.handle('creator:generate', (event, params) => creator.generateCardNewsDrafts(params));
ipcMain.handle('creator:regenerate-page', (event, params) => creator.regenerateCardPage(params));
ipcMain.handle('export:zip', (event, params) =>
  exporter.exportZip(params, (cur, total) => event.sender.send('export:progress', { cur, total }))
);
ipcMain.handle('export:pdf', (event, params) =>
  exporter.exportPdf(params, (cur, total) => event.sender.send('export:progress', { cur, total }))
);
ipcMain.handle('creator:regenerate-background', (event, params) => creator.regenerateBackground(params));
ipcMain.handle('creator:edit-page', (event, params) => creator.editCardPage(params));

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
