const { BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { createZip, buildImagePdf } = require('./pdfzip.js');

// Card news are authored at a 4:5 ratio; render/export at 1080×1350 (Instagram-friendly).
const CARD_W = 1080;
const CARD_H = 1350;
// Give web fonts a moment to load and the entrance animations to finish before capturing.
const SETTLE_MS = 1200;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function safeName(title) {
  const cleaned = (title || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 40);
  return cleaned || 'cardnews';
}

// Renders each full-page HTML document in one off-screen window (positioned off-screen but
// shown, so Chromium doesn't throttle painting) and captures it to a JPEG buffer.
async function renderDocsToJpegs(docs, onProgress) {
  const tmpDir = path.join(os.tmpdir(), 'CardNewsExport');
  await fs.mkdir(tmpDir, { recursive: true });

  // Offscreen rendering: an off-screen-positioned normal window has no display surface, so
  // capturePage() fails with "Current display surface not available for capture". Offscreen
  // mode renders to an in-memory bitmap that capturePage can read, with no visible window.
  const win = new BrowserWindow({
    width: CARD_W,
    height: CARD_H,
    useContentSize: true,
    show: false,
    frame: false,
    skipTaskbar: true,
    webPreferences: { backgroundThrottling: false, offscreen: true },
  });

  const images = [];
  try {
    for (let i = 0; i < docs.length; i++) {
      const file = path.join(tmpDir, `export-page-${i}.html`);
      await fs.writeFile(file, docs[i], 'utf-8');
      await win.loadFile(file);
      await delay(SETTLE_MS);

      let image = await win.webContents.capturePage();
      const size = image.getSize();
      if (size.width !== CARD_W || size.height !== CARD_H) {
        image = image.resize({ width: CARD_W, height: CARD_H, quality: 'best' });
      }
      images.push(image.toJPEG(92));
      onProgress?.(i + 1, docs.length);
      await fs.unlink(file).catch(() => {});
    }
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
  return images;
}

async function exportZip({ docs, title }, onProgress) {
  if (!Array.isArray(docs) || docs.length === 0) throw new Error('내보낼 페이지가 없습니다.');
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'ZIP으로 내보내기',
    defaultPath: `${safeName(title)}.zip`,
    filters: [{ name: 'ZIP', extensions: ['zip'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const images = await renderDocsToJpegs(docs, onProgress);
  const files = images.map((data, i) => ({ name: `image_${String(i + 1).padStart(2, '0')}.jpg`, data }));
  await fs.writeFile(filePath, createZip(files));
  return { ok: true, filePath, count: images.length };
}

async function exportPdf({ docs, title }, onProgress) {
  if (!Array.isArray(docs) || docs.length === 0) throw new Error('내보낼 페이지가 없습니다.');
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'PDF로 내보내기',
    defaultPath: `${safeName(title)}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const images = await renderDocsToJpegs(docs, onProgress);
  await fs.writeFile(filePath, buildImagePdf(images, CARD_W, CARD_H));
  return { ok: true, filePath, count: images.length };
}

module.exports = { exportZip, exportPdf };
