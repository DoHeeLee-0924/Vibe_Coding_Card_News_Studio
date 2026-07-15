const { BrowserWindow, session, ipcMain, app, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

// Instagram's private web endpoints move around often enough that hard-coding a
// path is fragile. Instead we let a real page load and make its own requests —
// captured by patching fetch/XHR from a preload script, since the initial HTML
// doesn't embed the actual post data — then look at whatever comes back for
// anything shaped like a post.
const IG_SESSION_PARTITION = 'persist:instagram-session';
const SCRAPE_PRELOAD_PATH = path.join(__dirname, 'preload-scrape.js');

function getIgSession() {
  return session.fromPartition(IG_SESSION_PARTITION);
}

async function isLoggedIn() {
  const cookies = await getIgSession().cookies.get({ domain: '.instagram.com', name: 'sessionid' });
  return cookies.length > 0;
}

function openLoginWindow() {
  return new Promise((resolve) => {
    const igSession = getIgSession();
    const loginWin = new BrowserWindow({
      width: 480,
      height: 720,
      title: '인스타그램 로그인',
      autoHideMenuBar: true,
      webPreferences: { session: igSession },
    });

    let settled = false;
    const finish = (success) => {
      if (settled) return;
      settled = true;
      resolve({ success });
    };

    const checkLogin = async () => {
      if (await isLoggedIn()) {
        finish(true);
        loginWin.close();
      }
    };

    loginWin.webContents.on('did-navigate', checkLogin);
    loginWin.webContents.on('did-finish-load', checkLogin);
    loginWin.on('closed', () => finish(false));

    loginWin.loadURL('https://www.instagram.com/accounts/login/');
  });
}

function isMediaLike(item) {
  if (!item || typeof item !== 'object') return false;
  const hasCode = typeof item.code === 'string' || typeof item.shortcode === 'string';
  const hasImage = !!item.display_url || !!item.thumbnail_src || !!item.image_versions2 || !!item.thumbnail_url;
  // Instagram has been dropping like counts from grid/timeline responses (hidden-likes
  // rollout), so a real post now often arrives with only a code + image and no like field.
  // Treat likes as a bonus signal, not a requirement — code + image is already a strong
  // post fingerprint, and normalizeMedia defaults a missing like count to 0.
  return hasCode && hasImage;
}

// Instagram wraps each item in list responses differently depending on the endpoint:
// `{ media: {...} }` in the private API, `{ node: {...} }` in GraphQL, and newer feed
// responses double-wrap as `{ node: { media: {...} } }`. Peel these known wrappers
// recursively (a few levels deep) before giving up, instead of unwrapping just one level.
const MEDIA_WRAPPER_KEYS = ['media', 'node', 'item'];
function unwrapMediaCandidate(item, depth = 0) {
  if (isMediaLike(item)) return item;
  if (depth >= 3 || !item || typeof item !== 'object') return null;
  for (const key of MEDIA_WRAPPER_KEYS) {
    const found = unwrapMediaCandidate(item[key], depth + 1);
    if (found) return found;
  }
  return null;
}

// A response can contain several arrays that happen to look media-shaped (a small
// "related" tray alongside the real post grid) — collect every match and let the
// caller pick the largest, instead of returning whichever is found first.
function findAllMediaArrays(node, depth = 0, seen = new Set(), out = []) {
  if (depth > 30 || node == null || typeof node !== 'object' || seen.has(node)) return out;
  seen.add(node);

  if (Array.isArray(node)) {
    if (node.length > 0) {
      const media = node.map((item) => unwrapMediaCandidate(item)).filter(Boolean);
      // A real grid/timeline array is mostly — not necessarily entirely — media, since
      // Instagram now interleaves ads and "suggested" placeholders. Accept the array when
      // most of it is media and keep only the real posts, instead of rejecting the whole
      // array for a single non-media outlier (the old `every(Boolean)` behavior).
      if (media.length >= 1 && media.length >= node.length * 0.6) {
        out.push(media);
        return out;
      }
    }
    for (const item of node) findAllMediaArrays(item, depth + 1, seen, out);
    return out;
  }

  for (const key of Object.keys(node)) findAllMediaArrays(node[key], depth + 1, seen, out);
  return out;
}

function findMediaArray(node) {
  const all = findAllMediaArrays(node);
  if (all.length === 0) return null;
  return all.reduce((best, arr) => (arr.length > best.length ? arr : best));
}

// Last-resort collector: when no clean grid array matches (Instagram sometimes scatters
// posts across the response — e.g. reel/clips-heavy profiles — instead of packing them
// into one tidy edges array), walk the whole tree and gather every distinct media-shaped
// object, deduped by shortcode. Carousel children are skipped naturally since they carry
// no code of their own. Used only as a fallback so the array detector's precision (which
// avoids unrelated "suggested" trays) still wins whenever it finds something.
function collectAllMedia(node, depth = 0, seen = new Set(), out = [], codes = new Set()) {
  if (depth > 30 || node == null || typeof node !== 'object' || seen.has(node)) return out;
  seen.add(node);

  const media = unwrapMediaCandidate(node);
  if (media) {
    const code = media.code ?? media.shortcode;
    if (code && !codes.has(code)) {
      codes.add(code);
      out.push(media);
    }
  }

  const entries = Array.isArray(node) ? node : Object.values(node);
  for (const value of entries) collectAllMedia(value, depth + 1, seen, out, codes);
  return out;
}

function findPostObject(node, shortcode, depth = 0, seen = new Set()) {
  if (depth > 30 || node == null || typeof node !== 'object' || seen.has(node)) return null;
  seen.add(node);

  if (!Array.isArray(node)) {
    const code = node.code ?? node.shortcode;
    if (
      code === shortcode &&
      (node.image_versions2 || node.display_url || node.carousel_media || node.edge_sidecar_to_children)
    ) {
      return node;
    }
  }

  const entries = Array.isArray(node) ? node : Object.values(node);
  for (const value of entries) {
    const found = findPostObject(value, shortcode, depth + 1, seen);
    if (found) return found;
  }
  return null;
}

function isVideoMedia(item) {
  // media_type 2 = video, 8 = carousel/sidecar ("card news") in Instagram's private API;
  // GraphVideo/is_video/video_versions cover the older GraphQL shape and reels. Newer
  // responses use the XDT-prefixed typename (XDTGraphVideo), so match that too.
  if (item.media_type === 2) return true;
  if (item.is_video === true) return true;
  if (item.__typename === 'GraphVideo' || item.__typename === 'XDTGraphVideo') return true;
  if (item.product_type === 'clips' || item.product_type === 'igtv') return true;
  if (Array.isArray(item.video_versions) && item.video_versions.length > 0) return true;
  return false;
}

function normalizeMedia(item) {
  const shortcode = item.code ?? item.shortcode ?? '';
  const thumbnail =
    item.display_url ?? item.thumbnail_src ?? item.image_versions2?.candidates?.[0]?.url ?? item.thumbnail_url ?? '';
  const likes = item.like_count ?? item.edge_liked_by?.count ?? item.edge_media_preview_like?.count ?? 0;
  const username = item.user?.username ?? item.owner?.username ?? '';
  // taken_at (private API, unix seconds) / taken_at_timestamp (GraphQL) drive the
  // "latest" sort in the UI; 0 sinks undated items to the bottom.
  const takenAt = item.taken_at ?? item.taken_at_timestamp ?? item.device_timestamp ?? 0;
  return { id: item.id ?? shortcode, shortcode, thumbnail, likes, username, takenAt, isVideo: isVideoMedia(item) };
}

function extractSlides(media) {
  if (Array.isArray(media.carousel_media) && media.carousel_media.length > 0) {
    return media.carousel_media
      .map((slide) => slide.image_versions2?.candidates?.[0]?.url ?? slide.display_url)
      .filter(Boolean);
  }
  if (media.edge_sidecar_to_children?.edges?.length > 0) {
    return media.edge_sidecar_to_children.edges.map((e) => e.node.display_url ?? e.node.thumbnail_src).filter(Boolean);
  }
  const single = media.display_url ?? media.image_versions2?.candidates?.[0]?.url ?? media.thumbnail_url;
  return single ? [single] : [];
}

// Relay/GraphQL responses are sometimes streamed as newline-delimited JSON objects
// rather than one JSON document, so a plain JSON.parse on the whole body silently
// fails and we'd lose the response entirely. Fall back to parsing line by line.
function parseJsonBlobs(text) {
  try {
    return [JSON.parse(text)];
  } catch {
    // fall through to line-by-line parsing below
  }
  const results = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      results.push(JSON.parse(trimmed));
    } catch {
      // Not a JSON line either — skip it.
    }
  }
  return results;
}

const SCAN_SCRIPT = `Array.from(document.querySelectorAll('script[type="application/json"]')).map(s => s.textContent).filter(Boolean)`;

// Re-scan a few times after load: Instagram hydrates some content client-side a
// beat after the initial HTML arrives, so the data we want isn't always present
// in the very first pass.
const RESCAN_DELAYS_MS = [800, 2000, 4000, 7000, 10000, 14000];

// Runs `url` in a real page. A preload script patches fetch/XHR so every response
// body the page itself requests gets reported back over IPC (the hashtag/profile
// data isn't in the initial HTML — the page fetches it client-side after load).
// We also scan <script> JSON as a cheap secondary source. `onJson(json)` returns
// `{ result }` to resolve immediately, `{ fallback }` to record a value to use only
// if nothing better shows up before the timeout, or nothing to keep waiting.
function scrapeInstagramPage(url, onJson, timeoutMs = 15000) {
  const igSession = getIgSession();
  const win = new BrowserWindow({
    // Positioned off-screen but still "shown" — a truly hidden (show: false) window
    // gets throttled by Chromium and the page never fires its data requests.
    x: -2400,
    y: -2400,
    width: 1200,
    height: 1400,
    show: true,
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      session: igSession,
      backgroundThrottling: false,
      preload: SCRAPE_PRELOAD_PATH,
      contextIsolation: false,
    },
  });

  const QUIET_MS = 2500;

  return new Promise((resolve, reject) => {
    let resolved = false;
    let jsonResponseCount = 0;
    let hasFallback = false;
    let fallbackValue;
    let lastFallbackSize = -1;
    let quietTimer = null;
    const timers = [];
    const diagnosticSnippets = [];

    const cleanup = () => {
      timers.forEach(clearTimeout);
      clearTimeout(quietTimer);
      ipcMain.removeListener('scrape:json-blob', onBlob);
      // Destroying while an executeJavaScript() call from scanPage() is still in
      // flight can crash the renderer instead of cleanly rejecting it — give any
      // in-flight call a beat to settle first.
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy();
      }, 300);
    };

    const finish = (err, value) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      if (err) reject(err);
      else resolve(value);
    };

    // Keep the 3 most media-relevant excerpts seen, scored so a genuine grid/timeline
    // payload (which carries image_versions2 / like_count) displaces the early
    // bootstrap-config JSON that merely mentions "shortcode" in a URL mapping. On a
    // failure this makes the sample show why a real post was rejected, not just noise.
    const recordDiagnostic = (json) => {
      const text = JSON.stringify(json);
      let anchor = text.indexOf('image_versions2');
      let score = 3;
      if (anchor === -1) { anchor = text.indexOf('"like_count"'); score = 2; }
      if (anchor === -1) { anchor = text.indexOf('shortcode'); score = 1; }
      if (anchor === -1) { anchor = text.indexOf('"code":'); score = 1; }
      if (anchor === -1) return;
      const snippet = text.slice(Math.max(0, anchor - 150), anchor + 300);
      diagnosticSnippets.push({ score, snippet });
      diagnosticSnippets.sort((a, b) => b.score - a.score);
      if (diagnosticSnippets.length > 3) diagnosticSnippets.length = 3;
    };

    const handleJson = (json) => {
      if (resolved) return;
      jsonResponseCount += 1;
      const outcome = onJson(json);
      if (!outcome) {
        recordDiagnostic(json);
        return;
      }
      if ('result' in outcome) finish(null, outcome.result);
      else if ('fallback' in outcome) {
        const candidate = outcome.fallback;
        const candidateSize = outcome.size ?? (Array.isArray(candidate) ? candidate.length : 1);
        if (!hasFallback || candidateSize > lastFallbackSize) {
          hasFallback = true;
          lastFallbackSize = candidateSize;
          fallbackValue = candidate;
          // A bigger/better candidate just arrived — give it a short window in case
          // something even bigger is still on its way, instead of waiting the full timeout.
          clearTimeout(quietTimer);
          quietTimer = setTimeout(() => finish(null, fallbackValue), QUIET_MS);
        }
      }
    };

    const onBlob = (event, text) => {
      if (event.sender !== win.webContents) return;
      for (const json of parseJsonBlobs(text)) {
        if (resolved) break;
        handleJson(json);
      }
    };
    ipcMain.on('scrape:json-blob', onBlob);

    const scanPage = async () => {
      if (resolved || win.isDestroyed()) return;
      try {
        const blobs = await win.webContents.executeJavaScript(SCAN_SCRIPT);
        for (const text of blobs) {
          if (resolved) break;
          for (const json of parseJsonBlobs(text)) {
            if (resolved) break;
            handleJson(json);
          }
        }
      } catch {
        // Page not ready yet.
      }
    };

    // Instagram's hashtag/profile grids lazy-load: the first page (and each next page)
    // only fetches as the viewport nears the bottom. Scrolling the off-screen window
    // triggers those fetches so the preload's fetch/XHR patch can capture the grid —
    // without this a freshly loaded page often exposes only a stray preloaded post
    // (e.g. a followed account from the home shell) and nothing tag-specific.
    const scrollPage = async () => {
      if (resolved || win.isDestroyed()) return;
      try {
        await win.webContents.executeJavaScript('window.scrollTo(0, document.body.scrollHeight); true;');
      } catch {
        // Page not ready / navigated away.
      }
    };

    timers.push(
      setTimeout(() => {
        if (hasFallback) {
          finish(null, fallbackValue);
          return;
        }
        const hint = diagnosticSnippets.length
          ? ' | 샘플: ' + diagnosticSnippets.map((s, i) => `#${i + 1} ${s.snippet}`).join(' /// ')
          : '';
        finish(new Error(`데이터를 찾지 못했습니다. (JSON ${jsonResponseCount}건 확인함, 시간 초과)${hint}`));
      }, timeoutMs)
    );

    win.webContents.on('did-finish-load', () => {
      scanPage();
      RESCAN_DELAYS_MS.forEach((delay) =>
        timers.push(
          setTimeout(() => {
            scrollPage();
            scanPage();
          }, delay)
        )
      );
    });

    win.webContents.on('did-fail-load', (_event, code, description) => {
      finish(new Error(`페이지를 불러오지 못했습니다: ${description} (${code})`));
    });

    win.loadURL(url).catch((err) => finish(err));
  });
}

// Stop the scrape early once we've gathered a healthy batch; the UI shows 10 at a time
// and pages through the rest ("더보기") client-side, so ~30 covers several pages without
// needing to drive Instagram's infinite scroll.
const SEARCH_TARGET = 30;

// Pull image/carousel posts out of one response — from a clean grid array if there is one,
// otherwise from media scattered anywhere in the tree — drop videos, and merge the rest
// into `byCode` (deduped by shortcode).
// Instagram now redirects /explore/tags/<tag>/ to its unified search ("SERP"), which
// returns posts as grid *units*: an `edges` array where each node carries an `items`
// array of media dicts — not one flat grid. Collect media from every such unit across
// the whole response so we don't end up with just one unit's worth (or a stray
// recommendation). Matching on the items-array shape rather than the exact container
// name (xdt_fbsearch__top_serp_graphql today) keeps working if the key is renamed, and
// ignores feed-recommendation edges, which wrap a single media, never an items array.
function findSerpMedia(json, out = [], seen = new Set(), depth = 0) {
  if (depth > 30 || json == null || typeof json !== 'object' || seen.has(json)) return out;
  seen.add(json);

  if (Array.isArray(json)) {
    for (const v of json) findSerpMedia(v, out, seen, depth + 1);
    return out;
  }

  if (Array.isArray(json.items) && json.items.length > 0) {
    const media = json.items.map((it) => unwrapMediaCandidate(it)).filter(Boolean);
    if (media.length > 0 && media.length >= json.items.length * 0.6) out.push(...media);
  }

  for (const key of Object.keys(json)) findSerpMedia(json[key], out, seen, depth + 1);
  return out;
}

function harvestSearchMedia(json, byCode) {
  // Primary: unified-search SERP grid units. Fall back to a clean grid array, then to
  // anything scattered, for account pages and any layout that isn't the search SERP.
  let media = findSerpMedia(json);
  if (media.length === 0) {
    const arr = findMediaArray(json);
    media = arr && arr.length ? arr : collectAllMedia(json);
  }
  for (const raw of media) {
    const m = normalizeMedia(raw);
    if (m.isVideo || !m.shortcode) continue;
    if (!byCode.has(m.shortcode)) byCode.set(m.shortcode, m);
  }
}

// Load a grid page and accumulate posts across *every* response Instagram sends during the
// load — the grid usually arrives in several chunks, and settling on the first/one response
// is why searches used to return just a single post. Sorting (latest / most-liked) is left
// to the UI so the same result set can be reordered without re-scraping.
async function searchGrid(url) {
  const byCode = new Map();
  return scrapeInstagramPage(
    url,
    (json) => {
      harvestSearchMedia(json, byCode);
      const collected = [...byCode.values()];
      if (collected.length >= SEARCH_TARGET) return { result: collected };
      // Report the growing set as a fallback: each bigger batch resets the "quiet timer",
      // so the scrape settles a couple of seconds after posts stop arriving.
      if (collected.length > 0) return { fallback: collected, size: collected.length };
      return undefined;
    },
    // Longer window than a post lookup: scrolling paginates the grid over several seconds.
    20000
  );
}

async function searchHashtag(tag) {
  const cleanTag = tag.replace(/^#/, '').trim();
  return searchGrid(`https://www.instagram.com/explore/tags/${encodeURIComponent(cleanTag)}/`);
}

async function searchAccount(account) {
  const username = account.replace(/^@/, '').trim();
  return searchGrid(`https://www.instagram.com/${encodeURIComponent(username)}/`);
}

async function search(type, query) {
  if (!(await isLoggedIn())) {
    throw new Error('로그인이 필요합니다. 먼저 인스타그램 로그인을 진행해주세요.');
  }
  if (type === 'hashtag') return searchHashtag(query);
  return searchAccount(query);
}

// Instagram's current post-detail page fetches this exact path — a targeted, unambiguous
// match beats the generic shortcode search (which can pick up an unrelated related-post).
function findShortcodeWebInfo(node, depth = 0, seen = new Set()) {
  if (depth > 30 || node == null || typeof node !== 'object' || seen.has(node)) return null;
  seen.add(node);

  const items = node.xdt_api__v1__media__shortcode__web_info?.items;
  if (Array.isArray(items) && items.length > 0) return items[0];

  const entries = Array.isArray(node) ? node : Object.values(node);
  for (const value of entries) {
    const found = findShortcodeWebInfo(value, depth + 1, seen);
    if (found) return found;
  }
  return null;
}

async function getPostDetail(shortcode) {
  const url = `https://www.instagram.com/p/${encodeURIComponent(shortcode)}/`;
  return scrapeInstagramPage(url, (json) => {
    const media = findShortcodeWebInfo(json) ?? findPostObject(json, shortcode);
    if (!media) return undefined;
    const slides = extractSlides(media);
    if (slides.length === 0) return undefined;

    const caption =
      media.caption?.text ??
      media.edge_media_to_caption?.edges?.[0]?.node?.text ??
      null;

    const detail = {
      shortcode,
      username: media.user?.username ?? media.owner?.username ?? '',
      likes: media.like_count ?? media.edge_liked_by?.count ?? media.edge_media_preview_like?.count ?? 0,
      slides,
      caption,
    };

    // A single slide might just be an early/partial response — wait briefly to see
    // if a fuller carousel response shows up before settling for a lone image.
    if (slides.length > 1) return { result: detail };
    return { fallback: detail, size: slides.length };
  });
}

function extractShortcodeFromUrl(url) {
  const match = /\/p\/([^/?]+)/.exec(url);
  return match ? match[1] : 'post';
}

async function nextImageFilePath(dir) {
  await fs.mkdir(dir, { recursive: true });
  const files = await fs.readdir(dir);
  let max = 0;
  for (const file of files) {
    const match = /^image_(\d+)\.jpg$/.exec(file);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return path.join(dir, `image_${String(max + 1).padStart(3, '0')}.jpg`);
}

async function fetchImageBuffer(imageUrl) {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error(`이미지를 내려받지 못했습니다 (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// Cleans up an old bug's leftovers: some folders downloaded before the API-based
// fix ended up with the exact same image saved under multiple filenames. Hash each
// file's actual bytes and delete any later file that matches one already kept.
async function dedupeImagesInDir(dir) {
  let files;
  try {
    files = (await fs.readdir(dir)).filter((f) => /^image_\d+\.jpg$/i.test(f)).sort();
  } catch {
    return [];
  }

  const seenHashes = new Set();
  const kept = [];
  for (const file of files) {
    const filePath = path.join(dir, file);
    const buffer = await fs.readFile(filePath);
    const hash = crypto.createHash('md5').update(buffer).digest('hex');
    if (seenHashes.has(hash)) {
      await fs.unlink(filePath);
    } else {
      seenHashes.add(hash);
      kept.push(file);
    }
  }
  return kept;
}

// Earlier versions tried to visually page through ?img_index=N and scrape whatever
// rendered — fragile, and on a real account the biggest on-page image was often an
// unrelated "recommended post" thumbnail, not the carousel itself, since the actual
// photo isn't reliably present as a plain <img>. getPostDetail's slide list comes
// straight from Instagram's own API response instead, so it's exactly right and
// already deduplicated — no DOM guessing, no repeat detection needed.
async function downloadPostImage(url, onProgress) {
  const shortcode = extractShortcodeFromUrl(url);
  const detail = await getPostDetail(shortcode);
  if (!detail?.slides?.length) {
    throw new Error('이미지를 찾지 못했습니다.');
  }

  // Grouped per post so a whole card news set can be reopened together later.
  const dir = path.join(app.getPath('downloads'), 'CardNewsStudio', shortcode);
  const savedPaths = [];

  for (const imageUrl of detail.slides) {
    const buffer = await fetchImageBuffer(imageUrl);
    const filePath = await nextImageFilePath(dir);
    await fs.writeFile(filePath, buffer);
    savedPaths.push(filePath);

    onProgress?.({ current: savedPaths.length, filePath, done: false });
  }

  onProgress?.({ current: savedPaths.length, done: true });

  const deduped = await dedupeImagesInDir(dir);
  return deduped.map((f) => path.join(dir, f));
}

async function listArchive() {
  const rootDir = path.join(app.getPath('downloads'), 'CardNewsStudio');
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const posts = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(rootDir, entry.name);
    const files = await dedupeImagesInDir(dir);
    if (files.length === 0) continue;
    const stat = await fs.stat(dir);
    posts.push({
      shortcode: entry.name,
      images: files.map((f) => path.join(dir, f)),
      count: files.length,
      mtimeMs: stat.mtimeMs,
    });
  }

  posts.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return posts.map(({ mtimeMs, ...rest }) => rest);
}

async function pickImages() {
  const result = await dialog.showOpenDialog({
    title: '이미지 선택',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }],
  });
  if (result.canceled) return [];
  return result.filePaths;
}

module.exports = {
  isLoggedIn,
  openLoginWindow,
  search,
  getPostDetail,
  downloadPostImage,
  listArchive,
  pickImages,
};
