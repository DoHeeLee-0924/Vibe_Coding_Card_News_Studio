const navItems = document.querySelectorAll('.sidebar-nav-item');
const views = document.querySelectorAll('.view');

navItems.forEach((navItem) => {
  navItem.addEventListener('click', () => {
    const target = navItem.dataset.view;

    navItems.forEach((item) => item.classList.toggle('active', item === navItem));
    views.forEach((view) => view.classList.toggle('active', view.id === `view-${target}`));
  });
});

const urlInput = document.getElementById('urlInput');
const startBtn = document.getElementById('startBtn');
const downloadBtn = document.getElementById('downloadBtn');
const loginBtn = document.getElementById('loginBtn');
const logPanel = document.getElementById('logPanel');
const resultsPanel = document.getElementById('resultsPanel');
const resultsToolbar = document.getElementById('resultsToolbar');
const sortRecentBtn = document.getElementById('sortRecentBtn');
const sortLikesBtn = document.getElementById('sortLikesBtn');

const EMPTY_RESULTS_HTML = resultsPanel.innerHTML;

// Full result set from the last search. The grid shows PAGE_SIZE at a time and pages
// through the rest with "더보기"; sorting is applied at render time so toggling
// latest/most-liked just re-renders the same set without searching again.
const PAGE_SIZE = 10;
let allResults = [];
let visibleCount = PAGE_SIZE;
let sortMode = 'recent'; // 'recent' = 최신순, 'likes' = 인기순(좋아요)

// Posts already saved to disk this session, so matching result cards can be marked.
const downloadedShortcodes = new Set();

function addLog(message) {
  const emptyNotice = logPanel.querySelector('.log-empty');
  if (emptyNotice) emptyNotice.remove();

  const time = new Date().toLocaleTimeString('ko-KR', { hour12: false });
  const line = document.createElement('p');
  line.className = 'log-line';
  line.textContent = `[${time}] ${message}`;
  logPanel.appendChild(line);
  logPanel.scrollTop = logPanel.scrollHeight;
}

function formatCount(n) {
  return Number(n ?? 0).toLocaleString('ko-KR');
}

function extractShortcodeFromUrl(url) {
  const match = /\/p\/([^/?]+)/.exec(url);
  return match ? match[1] : null;
}

function toFileUrl(filePath) {
  return 'file:///' + filePath.replace(/\\/g, '/');
}

function markDownloaded(shortcode) {
  if (!shortcode) return;
  downloadedShortcodes.add(shortcode);
  resultsPanel.querySelectorAll(`.result-tile[data-shortcode="${shortcode}"]`).forEach((tile) => {
    tile.classList.add('downloaded');
  });
}

function setLoggedInUI(loggedIn) {
  loginBtn.textContent = loggedIn ? '✓ 로그인됨' : '인스타그램 로그인';
  loginBtn.classList.toggle('connected', loggedIn);
}

function showResultsEmpty(message) {
  resultsPanel.innerHTML = EMPTY_RESULTS_HTML;
  if (message) resultsPanel.querySelector('.results-empty p').textContent = message;
}

function showResultsGrid(results) {
  if (!results.length) {
    showResultsEmpty('결과가 없습니다.');
    return;
  }

  resultsPanel.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'results-grid';

  results.forEach((item) => {
    const tile = document.createElement('div');
    tile.className = 'result-tile';
    tile.dataset.shortcode = item.shortcode;
    if (downloadedShortcodes.has(item.shortcode)) tile.classList.add('downloaded');

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'result-card';

    const cover = document.createElement('div');
    cover.className = 'result-cover';
    const img = document.createElement('img');
    img.src = item.thumbnail;
    img.alt = `@${item.username}`;
    cover.appendChild(img);
    if (item.isVideo) {
      const badge = document.createElement('span');
      badge.className = 'result-video-badge';
      badge.textContent = '▶ 영상';
      cover.appendChild(badge);
    }
    const downloadedBadge = document.createElement('span');
    downloadedBadge.className = 'result-downloaded-badge';
    downloadedBadge.textContent = '✓';
    cover.appendChild(downloadedBadge);

    const meta = document.createElement('div');
    meta.className = 'result-meta';
    meta.innerHTML = `
      <span class="result-likes">♥ ${formatCount(item.likes)}</span>
      <span class="result-username">@${item.username}</span>
    `;

    card.appendChild(cover);
    card.appendChild(meta);
    card.addEventListener('click', () => selectResult(item, card));

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'result-remove';
    removeBtn.setAttribute('aria-label', '결과에서 제거');
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      allResults = allResults.filter((r) => r.shortcode !== item.shortcode);
      renderResults();
    });

    tile.appendChild(card);
    tile.appendChild(removeBtn);
    grid.appendChild(tile);
  });

  resultsPanel.appendChild(grid);
}

function sortResults(list) {
  const arr = [...list];
  if (sortMode === 'likes') arr.sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
  else arr.sort((a, b) => (b.takenAt ?? 0) - (a.takenAt ?? 0));
  return arr;
}

// Renders the current sort of `allResults`, showing only the first `visibleCount` and a
// "더보기" button when more remain. Called on every search, sort change, "더보기" click,
// and result removal so the three stay in sync.
function renderResults() {
  resultsToolbar.hidden = allResults.length === 0;
  if (!allResults.length) {
    showResultsEmpty('결과가 없습니다.');
    return;
  }

  const sorted = sortResults(allResults);
  const visible = sorted.slice(0, visibleCount);
  showResultsGrid(visible);

  const remaining = sorted.length - visible.length;
  if (remaining > 0) {
    const moreWrap = document.createElement('div');
    moreWrap.className = 'results-more';
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn-secondary results-more-btn';
    moreBtn.textContent = `더보기 (${remaining}개 더)`;
    moreBtn.addEventListener('click', () => {
      visibleCount += PAGE_SIZE;
      renderResults();
    });
    moreWrap.appendChild(moreBtn);
    resultsPanel.appendChild(moreWrap);
  }
}

function setSortMode(mode) {
  if (sortMode === mode) return;
  sortMode = mode;
  sortRecentBtn.classList.toggle('active', mode === 'recent');
  sortLikesBtn.classList.toggle('active', mode === 'likes');
  visibleCount = PAGE_SIZE;
  renderResults();
}

function selectResult(item, card) {
  resultsPanel.querySelectorAll('.result-card.selected').forEach((c) => c.classList.remove('selected'));
  card.classList.add('selected');

  const url = `https://www.instagram.com/p/${item.shortcode}/`;
  urlInput.value = url;
  addLog(`선택됨: @${item.username} · 좋아요 ${formatCount(item.likes)}`);

  openPostModal(item);
}

const postModal = document.getElementById('postModal');
const postModalBackdrop = document.getElementById('postModalBackdrop');
const postModalClose = document.getElementById('postModalClose');
const postModalImage = document.getElementById('postModalImage');
const postModalPrev = document.getElementById('postModalPrev');
const postModalNext = document.getElementById('postModalNext');
const postModalUsername = document.getElementById('postModalUsername');
const postModalLikes = document.getElementById('postModalLikes');
const postModalDots = document.getElementById('postModalDots');
const postModalDownload = document.getElementById('postModalDownload');
const postModalProgress = document.getElementById('postModalProgress');
const postModalProgressBar = document.getElementById('postModalProgressBar');
const postModalProgressLabel = document.getElementById('postModalProgressLabel');

const MAX_EXPECTED_SLIDES = 20;

let modalSlides = [];
let modalIndex = 0;
let navigationLocked = true;

function renderModalSlide() {
  postModalImage.src = modalSlides[modalIndex] ?? '';
  postModalPrev.disabled = navigationLocked || modalIndex === 0;
  postModalNext.disabled = navigationLocked || modalIndex === modalSlides.length - 1;

  postModalDots.innerHTML = '';
  if (modalSlides.length > 1) {
    modalSlides.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `dot${i === modalIndex ? ' active' : ''}`;
      dot.disabled = navigationLocked;
      dot.addEventListener('click', () => {
        modalIndex = i;
        renderModalSlide();
      });
      postModalDots.appendChild(dot);
    });
  }
}

function setDownloadProgress(current, done) {
  const ratio = Math.min(current / MAX_EXPECTED_SLIDES, done ? 1 : 0.95);
  postModalProgressBar.style.width = `${Math.round(ratio * 100)}%`;
  postModalProgressLabel.textContent = done ? `${current}장 완료` : `${current}장 다운로드 중...`;
}

function openPostModal(item) {
  modalSlides = item.thumbnail ? [item.thumbnail] : [];
  modalIndex = 0;
  navigationLocked = true;
  postModalUsername.textContent = item.username ? `@${item.username}` : '';
  postModalLikes.textContent = item.likes !== undefined ? `♥ ${formatCount(item.likes)}` : '';
  postModalProgress.classList.add('hidden');
  postModalProgressBar.style.width = '0%';
  renderModalSlide();
  postModal.classList.remove('hidden');
}

function closePostModal() {
  postModal.classList.add('hidden');
  postModalImage.src = '';
}

postModalPrev.addEventListener('click', () => {
  if (!navigationLocked && modalIndex > 0) {
    modalIndex -= 1;
    renderModalSlide();
  }
});
postModalNext.addEventListener('click', () => {
  if (!navigationLocked && modalIndex < modalSlides.length - 1) {
    modalIndex += 1;
    renderModalSlide();
  }
});
postModalClose.addEventListener('click', closePostModal);
postModalBackdrop.addEventListener('click', closePostModal);
document.addEventListener('keydown', (e) => {
  if (postModal.classList.contains('hidden')) return;
  if (e.key === 'Escape') closePostModal();
  if (e.key === 'ArrowLeft') postModalPrev.click();
  if (e.key === 'ArrowRight') postModalNext.click();
});

async function startDownload(url) {
  const shortcode = extractShortcodeFromUrl(url);

  if (postModal.classList.contains('hidden')) {
    openPostModal({});
  }
  navigationLocked = true;
  modalSlides = [];
  modalIndex = 0;
  postModalDownload.disabled = true;
  postModalProgress.classList.remove('hidden');
  setDownloadProgress(0, false);
  renderModalSlide();

  addLog('시작합니다');

  const unsubscribe = window.api.onDownloadProgress((progress) => {
    if (!progress.done && progress.filePath) {
      modalSlides.push(toFileUrl(progress.filePath));
      modalIndex = modalSlides.length - 1;
      renderModalSlide();
    }
    setDownloadProgress(progress.current, progress.done);
  });

  try {
    const filePaths = await window.api.igDownloadImage(url);
    addLog(`저장 완료: ${filePaths.length}장`);
    filePaths.forEach((p) => addLog(`  - ${p}`));
    markDownloaded(shortcode);
  } catch (err) {
    addLog(`다운로드 실패: ${err.message}`);
  } finally {
    unsubscribe();
    navigationLocked = false;
    postModalDownload.disabled = false;
    postModalProgress.classList.add('hidden');
    renderModalSlide();
  }
}

function detectQueryType(query) {
  // '@handle' is an explicit account lookup; everything else — a bare keyword or a
  // '#tag' — is treated as a hashtag/topic search. Card news are searched by topic far
  // more than by an exact handle, and a bare keyword used to be sent as an exact
  // username (instagram.com/<word>/), which quietly loaded an unrelated page and
  // returned the same content for every keyword.
  if (query.startsWith('@')) return 'account';
  return 'hashtag';
}

async function handleSearch() {
  const query = urlInput.value.trim();
  if (!query) {
    addLog('검색어를 입력해주세요.');
    return;
  }

  if (/^https?:\/\//i.test(query)) {
    addLog('URL이 입력되어 있어요. 검색이 아니라 다운로드 버튼을 눌러주세요.');
    return;
  }

  const type = detectQueryType(query);
  addLog(`검색 중: ${query}`);
  startBtn.disabled = true;

  try {
    const results = await window.api.igSearch(type, query);
    allResults = Array.isArray(results) ? results : [];
    visibleCount = PAGE_SIZE;
    renderResults();
    addLog(`${allResults.length}개의 게시물을 찾았습니다.`);
  } catch (err) {
    addLog(`검색 실패: ${err.message}`);
    allResults = [];
    resultsToolbar.hidden = true;
    showResultsEmpty('검색에 실패했습니다.');
  } finally {
    startBtn.disabled = false;
  }
}

startBtn.addEventListener('click', handleSearch);
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleSearch();
});
sortRecentBtn.addEventListener('click', () => setSortMode('recent'));
sortLikesBtn.addEventListener('click', () => setSortMode('likes'));

downloadBtn.addEventListener('click', async () => {
  const url = urlInput.value.trim();
  if (!/^https?:\/\//i.test(url)) {
    addLog('먼저 게시물 URL을 입력하거나 검색 결과를 선택해주세요.');
    return;
  }
  downloadBtn.disabled = true;
  try {
    await startDownload(url);
  } finally {
    downloadBtn.disabled = false;
  }
});

postModalDownload.addEventListener('click', () => startDownload(urlInput.value));

loginBtn.addEventListener('click', async () => {
  addLog('인스타그램 로그인 창을 엽니다...');
  loginBtn.disabled = true;
  try {
    const { success } = await window.api.igLogin();
    setLoggedInUI(success);
    addLog(success ? '로그인되었습니다.' : '로그인이 취소되었습니다.');
  } finally {
    loginBtn.disabled = false;
  }
});

window.api.igCheckLogin().then(setLoggedInUI);

// ---------- analyzer view ----------

const analyzerImage = document.getElementById('analyzerImage');
const analyzerPrev = document.getElementById('analyzerPrev');
const analyzerNext = document.getElementById('analyzerNext');
const analyzerDots = document.getElementById('analyzerDots');
const analyzerResults = document.getElementById('analyzerResults');
const analyzeBtn = document.getElementById('analyzeBtn');

let analyzerSlides = [];
let analyzerIndex = 0;
let analyzerCaption = null;
let currentReport = null;

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showAnalyzerMessage(message) {
  analyzerResults.innerHTML = `<div class="analyzer-results-empty"><p>${escapeHtml(message)}</p></div>`;
}

function renderAnalyzerSkeleton() {
  const barRow = `
    <div class="skeleton-bar-row">
      <div class="skeleton skeleton-line skeleton-line-40"></div>
      <div class="skeleton skeleton-bar"></div>
    </div>
  `;
  analyzerResults.innerHTML = `
    <div class="report-skeleton">
      <div class="skeleton-row">
        <div class="skeleton skeleton-badge"></div>
        <div class="skeleton-lines">
          <div class="skeleton skeleton-line skeleton-line-sm"></div>
          <div class="skeleton skeleton-line skeleton-line-lg"></div>
        </div>
      </div>
      <div class="skeleton skeleton-line skeleton-line-full"></div>
      <div class="skeleton skeleton-line skeleton-line-full"></div>
      <div class="skeleton skeleton-line skeleton-line-70"></div>
      ${barRow.repeat(5)}
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
  `;
}

function renderAnalyzerSlide() {
  analyzerImage.src = analyzerSlides[analyzerIndex] ?? '';
  analyzerPrev.disabled = analyzerIndex === 0;
  analyzerNext.disabled = analyzerIndex === analyzerSlides.length - 1;

  analyzerDots.innerHTML = '';
  if (analyzerSlides.length > 1) {
    analyzerSlides.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `dot${i === analyzerIndex ? ' active' : ''}`;
      dot.addEventListener('click', () => {
        analyzerIndex = i;
        renderAnalyzerSlide();
      });
      analyzerDots.appendChild(dot);
    });
  }

  // Keep the per-page table's row highlight in sync with whatever slide is shown.
  if (currentReport) renderReport();
}

function loadAnalyzerSlides(slides, caption = null) {
  analyzerSlides = slides;
  analyzerIndex = 0;
  analyzerCaption = caption;
  currentReport = null;
  renderAnalyzerSlide();
  showAnalyzerMessage('아직 분석 결과가 없습니다.');
}

analyzerPrev.addEventListener('click', () => {
  if (analyzerIndex > 0) {
    analyzerIndex -= 1;
    renderAnalyzerSlide();
  }
});
analyzerNext.addEventListener('click', () => {
  if (analyzerIndex < analyzerSlides.length - 1) {
    analyzerIndex += 1;
    renderAnalyzerSlide();
  }
});

function reportCards(items, className) {
  if (!items?.length) return '<p class="report-section-body">없음</p>';
  return `<div class="report-cards ${className}">${items
    .map(
      (item) => `
      <div class="report-card">
        <div class="report-card-title">${escapeHtml(item.title)}</div>
        <p class="report-card-detail">${escapeHtml(item.detail)}</p>
      </div>
    `
    )
    .join('')}</div>`;
}

function buildOverallReportHtml(report) {
  const categoriesHtml = (report.categories || [])
    .map(
      (c) => `
      <div class="report-bar-row">
        <div class="report-bar-head">
          <span>${escapeHtml(c.label)}</span>
          <span class="report-bar-score">${c.score ?? '-'}</span>
        </div>
        <div class="report-bar-track">
          <div class="report-bar-fill" style="width:${Number(c.score) || 0}%"></div>
        </div>
        <p class="report-bar-reason">${escapeHtml(c.reason)}</p>
      </div>
    `
    )
    .join('');

  const actionPlanHtml = (report.actionPlan || [])
    .map(
      (a, i) => `
      <div class="report-action-item">
        <span class="report-action-num">${i + 1}</span>
        <div>
          <div class="report-action-title">${escapeHtml(a.title)}</div>
          <p class="report-action-detail">${escapeHtml(a.detail)}</p>
        </div>
      </div>
    `
    )
    .join('');

  return `
    <div class="report">
      <div class="report-header">
        <div class="report-grade-badge">${escapeHtml(report.grade ?? '-')}</div>
        <div>
          <div class="report-score-label">종합 점수</div>
          <div class="report-score-value">${report.overallScore ?? '-'}<span class="report-score-max">/100</span></div>
        </div>
      </div>

      <div class="report-save">
        <button type="button" class="btn-secondary report-save-btn" id="saveStrategyBtn">핵심 전략 저장하기</button>
        <div class="report-save-name hidden" id="saveStrategyNameRow">
          <input type="text" class="input-field" id="saveStrategyName" placeholder="전략 이름을 입력하세요" maxlength="40" />
          <button type="button" class="btn-primary" id="saveStrategyConfirm">저장</button>
          <button type="button" class="btn-secondary" id="saveStrategyCancel">취소</button>
        </div>
      </div>

      <div class="report-section">
        <h4 class="report-section-title">Executive Summary</h4>
        <p class="report-section-body">${escapeHtml(report.executiveSummary)}</p>
      </div>
      <hr class="report-divider" />

      <div class="report-section">
        <h4 class="report-section-title">타겟 오디언스</h4>
        <p class="report-section-body">${escapeHtml(report.targetAudience)}</p>
      </div>

      <div class="report-section">
        <h4 class="report-section-title">경쟁 콘텐츠 대비 차별점</h4>
        <p class="report-section-body">${escapeHtml(report.competitiveEdge)}</p>
      </div>
      <hr class="report-divider" />

      <div class="report-section">
        <h4 class="report-section-title">항목별 분석</h4>
        <div class="report-bars">${categoriesHtml}</div>
      </div>
      <hr class="report-divider" />

      <div class="report-section report-strengths">
        <h4 class="report-section-title">잘한 점</h4>
        ${reportCards(report.strengths, 'report-strengths')}
      </div>

      <div class="report-section report-weaknesses">
        <h4 class="report-section-title">아쉬운 점</h4>
        ${reportCards(report.weaknesses, 'report-weaknesses')}
      </div>
      <hr class="report-divider" />

      <div class="report-section">
        <h4 class="report-section-title">액션 플랜</h4>
        <div class="report-action-list">${actionPlanHtml}</div>
      </div>
    </div>
  `;
}

function buildPerPageTableHtml(report) {
  const pages = report.perPage || [];
  if (!pages.length) return '<p class="analyzer-results-empty"><p>페이지별 분석이 없습니다.</p></p>';

  const rowsHtml = pages
    .map((p) => {
      const thumb = analyzerSlides[p.index - 1] ?? '';
      const active = p.index - 1 === analyzerIndex ? ' active' : '';
      return `
        <tr class="report-page-row${active}" data-index="${p.index - 1}">
          <td class="report-page-cell">
            <div class="report-page-thumb"><img src="${thumb}" alt="" /></div>
            <span>페이지 ${p.index}</span>
          </td>
          <td class="report-page-analysis">
            <div class="report-page-score">${p.score ?? '-'}점</div>
            <p>${escapeHtml(p.comment)}</p>
          </td>
        </tr>
      `;
    })
    .join('');

  return `<table class="report-page-table"><tbody>${rowsHtml}</tbody></table>`;
}

// Overall analysis and the per-page table are both always visible, in their own
// permanent sections, rather than behind a tab switch.
function renderReport() {
  if (!currentReport) return;

  analyzerResults.innerHTML = `
    <div class="report-block">
      <h3 class="report-block-title">전체 분석</h3>
      ${buildOverallReportHtml(currentReport)}
    </div>
    <hr class="report-block-divider" />
    <div class="report-block">
      <h3 class="report-block-title">페이지별 분석</h3>
      ${buildPerPageTableHtml(currentReport)}
    </div>
  `;

  analyzerResults.querySelectorAll('.report-page-row').forEach((row) => {
    row.addEventListener('click', () => {
      analyzerIndex = Number(row.dataset.index);
      renderAnalyzerSlide();
    });
  });

  const saveStrategyBtn = document.getElementById('saveStrategyBtn');
  const saveNameRow = document.getElementById('saveStrategyNameRow');
  const saveNameInput = document.getElementById('saveStrategyName');
  const saveConfirmBtn = document.getElementById('saveStrategyConfirm');
  const saveCancelBtn = document.getElementById('saveStrategyCancel');

  if (saveStrategyBtn && saveNameRow && saveNameInput) {
    const defaultName = () => {
      const d = new Date();
      const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
      return `${currentReport.grade ?? '-'} 전략 · ${date}`;
    };

    const openNamePrompt = () => {
      saveNameInput.value = defaultName();
      saveNameRow.classList.remove('hidden');
      saveStrategyBtn.classList.add('hidden');
      saveNameInput.focus();
      saveNameInput.select();
    };

    const closeNamePrompt = () => {
      saveNameRow.classList.add('hidden');
      saveStrategyBtn.classList.remove('hidden');
    };

    const confirmSave = () => {
      saveStrategy(currentReport, saveNameInput.value.trim() || defaultName());
      closeNamePrompt();
      saveStrategyBtn.textContent = '저장됨 ✓';
      saveStrategyBtn.disabled = true;
      setTimeout(() => {
        saveStrategyBtn.textContent = '핵심 전략 저장하기';
        saveStrategyBtn.disabled = false;
      }, 1500);
    };

    saveStrategyBtn.addEventListener('click', openNamePrompt);
    saveConfirmBtn.addEventListener('click', confirmSave);
    saveCancelBtn.addEventListener('click', closeNamePrompt);
    saveNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmSave();
      } else if (e.key === 'Escape') {
        closeNamePrompt();
      }
    });
  }
}

analyzeBtn.addEventListener('click', async () => {
  if (analyzerSlides.length === 0) {
    showAnalyzerMessage('먼저 카드뉴스를 불러와주세요.');
    return;
  }
  analyzeBtn.disabled = true;
  renderAnalyzerSkeleton();
  try {
    currentReport = await window.api.analyzeCardNews(analyzerSlides, analyzerCaption);
    renderReport();
    saveLastAnalysis();
  } catch (err) {
    showAnalyzerMessage(`분석에 실패했습니다: ${err.message}`);
  } finally {
    analyzeBtn.disabled = false;
  }
});

// ---------- analyzer import methods ----------

const importArchiveBtn = document.getElementById('importArchiveBtn');
const importLinkToggleBtn = document.getElementById('importLinkToggleBtn');
const importUploadBtn = document.getElementById('importUploadBtn');
const importLinkRow = document.getElementById('importLinkRow');
const importLinkInput = document.getElementById('importLinkInput');
const importLinkConfirmBtn = document.getElementById('importLinkConfirmBtn');

const archiveModal = document.getElementById('archiveModal');
const archiveModalBackdrop = document.getElementById('archiveModalBackdrop');
const archiveModalClose = document.getElementById('archiveModalClose');
const archiveModalList = document.getElementById('archiveModalList');

function closeArchiveModal() {
  archiveModal.classList.add('hidden');
}

importArchiveBtn.addEventListener('click', async () => {
  archiveModalList.innerHTML = '<p class="analyzer-results-empty">불러오는 중...</p>';
  archiveModal.classList.remove('hidden');

  const posts = await window.api.igListArchive();
  if (!posts.length) {
    archiveModalList.innerHTML = '<p class="analyzer-results-empty">보관함이 비어 있습니다. 탐색 탭에서 먼저 다운로드해주세요.</p>';
    return;
  }

  archiveModalList.innerHTML = '';
  posts.forEach((post) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'archive-item';
    item.innerHTML = `
      <div class="archive-item-cover"><img src="${toFileUrl(post.images[0])}" alt="" /></div>
      <div class="archive-item-meta">
        <span class="archive-item-code">${escapeHtml(post.shortcode)}</span>
        <span class="archive-item-count">${post.count}장</span>
      </div>
    `;
    item.addEventListener('click', () => {
      loadAnalyzerSlides(post.images.map(toFileUrl), null);
      closeArchiveModal();
    });
    archiveModalList.appendChild(item);
  });
});
archiveModalClose.addEventListener('click', closeArchiveModal);
archiveModalBackdrop.addEventListener('click', closeArchiveModal);

importLinkToggleBtn.addEventListener('click', () => {
  importLinkRow.classList.toggle('hidden');
  if (!importLinkRow.classList.contains('hidden')) importLinkInput.focus();
});

importLinkConfirmBtn.addEventListener('click', async () => {
  const url = importLinkInput.value.trim();
  const shortcode = extractShortcodeFromUrl(url);
  if (!shortcode) {
    showAnalyzerMessage('올바른 게시물 링크가 아니에요.');
    return;
  }

  importLinkConfirmBtn.disabled = true;
  showAnalyzerMessage('불러오는 중...');
  try {
    const detail = await window.api.igPostDetail(shortcode);
    if (detail?.slides?.length) {
      loadAnalyzerSlides(detail.slides, detail.caption ?? null);
      importLinkRow.classList.add('hidden');
      importLinkInput.value = '';
    } else {
      showAnalyzerMessage('이미지를 찾지 못했습니다.');
    }
  } catch (err) {
    showAnalyzerMessage(`가져오지 못했습니다: ${err.message}`);
  } finally {
    importLinkConfirmBtn.disabled = false;
  }
});

importUploadBtn.addEventListener('click', async () => {
  const paths = await window.api.igPickImages();
  if (paths.length) loadAnalyzerSlides(paths.map(toFileUrl), null);
});

// Restore the most recently saved analysis result, if any; otherwise fall back
// to a bundled sample card so the analyzer has something to show right away.
const lastAnalysis = loadLastAnalysis();
if (lastAnalysis?.slides?.length && lastAnalysis?.report) {
  analyzerSlides = lastAnalysis.slides;
  analyzerIndex = 0;
  analyzerCaption = lastAnalysis.caption ?? null;
  currentReport = lastAnalysis.report;
  renderAnalyzerSlide();
} else {
  loadAnalyzerSlides(['assets/sample-card-1.svg']);
}

// ---------- last analysis persistence ----------

const LAST_ANALYSIS_STORAGE_KEY = 'cardNewsLastAnalysis';

function saveLastAnalysis() {
  if (!currentReport) return;
  const payload = {
    slides: analyzerSlides,
    caption: analyzerCaption,
    report: currentReport,
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LAST_ANALYSIS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // localStorage unavailable or over quota; skip persistence silently.
  }
}

function loadLastAnalysis() {
  try {
    return JSON.parse(localStorage.getItem(LAST_ANALYSIS_STORAGE_KEY));
  } catch {
    return null;
  }
}

// ---------- strategy save / create defaults ----------

const STRATEGY_STORAGE_KEY = 'cardNewsStrategies';

const strategyList = document.getElementById('strategyList');
const defaultHookField = document.getElementById('defaultHook');
const defaultCompositionField = document.getElementById('defaultComposition');
const defaultToneField = document.getElementById('defaultTone');
const defaultColorField = document.getElementById('defaultColor');

function getSavedStrategies() {
  try {
    return JSON.parse(localStorage.getItem(STRATEGY_STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveStrategy(report, name) {
  const categories = report.categories || [];
  const byKey = (key) => categories.find((c) => c.key === key)?.reason ?? '';

  const strategy = {
    id: `${Date.now()}`,
    createdAt: new Date().toISOString(),
    name: (name && name.trim()) || `${report.grade ?? '-'} 전략`,
    grade: report.grade ?? '-',
    overallScore: report.overallScore ?? null,
    hook: byKey('hook'),
    composition: byKey('composition'),
    tone: byKey('tone'),
    color: byKey('color'),
  };

  const strategies = getSavedStrategies();
  strategies.unshift(strategy);
  localStorage.setItem(STRATEGY_STORAGE_KEY, JSON.stringify(strategies));
  renderStrategyList();
  return strategy;
}

function deleteStrategy(id) {
  const strategies = getSavedStrategies().filter((s) => s.id !== id);
  localStorage.setItem(STRATEGY_STORAGE_KEY, JSON.stringify(strategies));
  renderStrategyList();
}

function applyStrategyDefaults(strategy) {
  defaultHookField.value = strategy.hook;
  defaultCompositionField.value = strategy.composition;
  defaultToneField.value = strategy.tone;
  defaultColorField.value = strategy.color;

  strategyList.querySelectorAll('.strategy-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.id === strategy.id);
  });
}

function formatStrategyDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

function renderStrategyList() {
  const strategies = getSavedStrategies();
  if (!strategies.length) {
    strategyList.innerHTML = '<p class="analyzer-results-empty">저장된 전략이 없습니다. 분석 탭에서 먼저 저장해주세요.</p>';
    return;
  }

  strategyList.innerHTML = '';
  strategies.forEach((strategy) => {
    const item = document.createElement('div');
    item.className = 'strategy-item';
    item.dataset.id = strategy.id;
    item.innerHTML = `
      <div class="strategy-item-main">
        <span class="strategy-item-grade">${escapeHtml(strategy.grade)}</span>
        <div class="strategy-item-text">
          <span class="strategy-item-name">${escapeHtml(strategy.name ?? `${strategy.grade} 전략`)}</span>
          <span class="strategy-item-date">${formatStrategyDate(strategy.createdAt)}</span>
        </div>
      </div>
      <button type="button" class="strategy-item-delete" aria-label="삭제">×</button>
    `;
    item.addEventListener('click', () => applyStrategyDefaults(strategy));
    item.querySelector('.strategy-item-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteStrategy(strategy.id);
    });
    strategyList.appendChild(item);
  });
}

renderStrategyList();

// Prefill the create-view defaults from the most recently saved strategy so the
// editor starts from real analyzed hook/composition/tone/color, not blank fields.
function autoApplyLatestStrategyIfEmpty() {
  if (defaultHookField.value || defaultCompositionField.value || defaultToneField.value || defaultColorField.value) return;
  const strategies = getSavedStrategies();
  if (!strategies.length) return;
  applyStrategyDefaults(strategies[0]);
}
autoApplyLatestStrategyIfEmpty();

// ---------- create view / draft generation ----------

const createTopicInput = document.getElementById('createTopicInput');
const createContentInput = document.getElementById('createContentInput');
const createGenerateBtn = document.getElementById('createGenerateBtn');
const createGallery = document.getElementById('createGallery');
const createPageCountInput = document.getElementById('createPageCount');
const createMoodOptions = document.getElementById('createMoodOptions');
const createEditSelectedBtn = document.getElementById('createEditSelectedBtn');
const createSelectionHint = document.getElementById('createSelectionHint');
const createExportZipBtn = document.getElementById('createExportZipBtn');
const createExportPdfBtn = document.getElementById('createExportPdfBtn');
const createExportStatus = document.getElementById('createExportStatus');
const libraryGrid = document.getElementById('libraryGrid');

const draftModal = document.getElementById('draftModal');
const draftModalBackdrop = document.getElementById('draftModalBackdrop');
const draftModalClose = document.getElementById('draftModalClose');
const draftModalPrev = document.getElementById('draftModalPrev');
const draftModalNext = document.getElementById('draftModalNext');
const draftModalDots = document.getElementById('draftModalDots');
const draftModalFrame = document.getElementById('draftModalFrame');
const draftPaletteRow = document.getElementById('draftPaletteRow');
const draftFontSearch = document.getElementById('draftFontSearch');
const draftFontList = document.getElementById('draftFontList');
const draftBgPromptInput = document.getElementById('draftBgPromptInput');
const draftRegenerateBgBtn = document.getElementById('draftRegenerateBgBtn');
const draftToolStatus = document.getElementById('draftToolStatus');
const draftEditInstruction = document.getElementById('draftEditInstruction');
const draftEditApplyBtn = document.getElementById('draftEditApplyBtn');
const draftRegeneratePageBtn = document.getElementById('draftRegeneratePageBtn');
const draftEyebrowInput = document.getElementById('draftEyebrowInput');
const draftHeadlineInput = document.getElementById('draftHeadlineInput');
const draftBodyInput = document.getElementById('draftBodyInput');
const draftLayoutBtns = document.getElementById('draftLayoutBtns');
const draftAlignBtns = document.getElementById('draftAlignBtns');
const draftSaveBtn = document.getElementById('draftSaveBtn');
const draftExportZipBtn = document.getElementById('draftExportZipBtn');
const draftExportPdfBtn = document.getElementById('draftExportPdfBtn');
const draftActionStatus = document.getElementById('draftActionStatus');
const draftEditToggleBtn = document.getElementById('draftEditToggleBtn');
const draftModalCardEl = document.querySelector('.draft-modal-card');

const GOOGLE_FONTS = [
  { name: 'Noto Sans KR', css: "'Noto Sans KR', sans-serif" },
  { name: 'Noto Serif KR', css: "'Noto Serif KR', serif" },
  { name: 'Black Han Sans', css: "'Black Han Sans', sans-serif" },
  { name: 'Do Hyeon', css: "'Do Hyeon', sans-serif" },
  { name: 'Gowun Dodum', css: "'Gowun Dodum', sans-serif" },
  { name: 'Gowun Batang', css: "'Gowun Batang', serif" },
  { name: 'Gaegu', css: "'Gaegu', cursive" },
  { name: 'Jua', css: "'Jua', sans-serif" },
  { name: 'Sunflower', css: "'Sunflower', sans-serif" },
  { name: 'Nanum Gothic', css: "'Nanum Gothic', sans-serif" },
  { name: 'Nanum Myeongjo', css: "'Nanum Myeongjo', serif" },
  { name: 'Nanum Pen Script', css: "'Nanum Pen Script', cursive" },
  { name: 'Poor Story', css: "'Poor Story', cursive" },
  { name: 'Stylish', css: "'Stylish', sans-serif" },
  { name: 'Song Myung', css: "'Song Myung', serif" },
  { name: 'Roboto', css: "'Roboto', sans-serif" },
  { name: 'Montserrat', css: "'Montserrat', sans-serif" },
  { name: 'Poppins', css: "'Poppins', sans-serif" },
  { name: 'Playfair Display', css: "'Playfair Display', serif" },
  { name: 'Lora', css: "'Lora', serif" },
  { name: 'Oswald', css: "'Oswald', sans-serif" },
  { name: 'Inter', css: "'Inter', sans-serif" },
  { name: 'Bebas Neue', css: "'Bebas Neue', sans-serif" },
  { name: 'Raleway', css: "'Raleway', sans-serif" },
];

let drafts = [];
let selectedDraftId = null;
let currentMood = 'info';
let currentDraft = null;
let currentDraftPageIndex = 0;
let exporting = false;

// Where the currently open edit modal came from, so edits/saves route correctly.
let modalSource = 'create'; // 'create' | 'library'
let editingLibraryId = null;
let libraryItems = [];
let librarySaveTimer = null;

// ---------- Replicate API key (entered once, remembered in userData) ----------
const apiKeyInput = document.getElementById('apiKeyInput');
const apiKeySaveBtn = document.getElementById('apiKeySaveBtn');
const apiKeyStatus = document.getElementById('apiKeyStatus');

function renderTokenStatus(status) {
  const hasToken = !!status?.hasToken;
  apiKeyStatus.classList.toggle('error', !hasToken);
  apiKeyStatus.textContent = hasToken
    ? `저장됨: ${status.preview} — 앱을 껐다 켜도 유지됩니다.`
    : '키가 없습니다. 생성·분석을 하려면 Replicate 키를 한 번 저장해주세요.';
  apiKeyInput.placeholder = hasToken ? '키를 바꾸려면 새 키를 입력하세요' : 'r8_... 키를 붙여넣으세요';
}

async function initTokenStatus() {
  try {
    renderTokenStatus(await window.api.getTokenStatus());
  } catch {
    renderTokenStatus({ hasToken: false });
  }
}

apiKeySaveBtn.addEventListener('click', async () => {
  const token = apiKeyInput.value.trim();
  if (!token) {
    apiKeyStatus.classList.add('error');
    apiKeyStatus.textContent = '저장할 키를 입력해주세요.';
    return;
  }
  apiKeySaveBtn.disabled = true;
  apiKeySaveBtn.textContent = '저장 중...';
  try {
    renderTokenStatus(await window.api.setToken(token));
    apiKeyInput.value = '';
    apiKeySaveBtn.textContent = '저장됨 ✓';
    setTimeout(() => {
      apiKeySaveBtn.textContent = '키 저장';
    }, 1500);
  } catch {
    apiKeySaveBtn.textContent = '키 저장';
  } finally {
    apiKeySaveBtn.disabled = false;
  }
});

initTokenStatus();

// ---------- auto-save / restore of create work ----------
// Generated drafts carry embedded base64 background images (too big for localStorage), so
// the whole create-view state is persisted to a file in userData via the main process and
// restored on the next launch.
let autoSaveEnabled = false;
let workSaveTimer = null;

function buildWorkPayload() {
  return {
    topic: createTopicInput.value,
    content: createContentInput.value,
    pageCount: Number(createPageCountInput.value) || 4,
    mood: currentMood,
    selectedDraftId,
    drafts,
  };
}

function scheduleWorkSave() {
  if (!autoSaveEnabled) return;
  clearTimeout(workSaveTimer);
  workSaveTimer = setTimeout(() => {
    window.api.saveWork(buildWorkPayload()).catch(() => {});
  }, 600);
}

// Immediate flush (for the explicit "저장하기" button); returns a promise.
function saveWorkNow() {
  clearTimeout(workSaveTimer);
  return window.api.saveWork(buildWorkPayload()).catch(() => {});
}

async function restoreCreateWork() {
  try {
    const saved = await window.api.loadWork();
    if (saved && Array.isArray(saved.drafts) && saved.drafts.length) {
      drafts = saved.drafts;
      selectedDraftId = saved.selectedDraftId ?? null;
      if (typeof saved.topic === 'string') createTopicInput.value = saved.topic;
      if (typeof saved.content === 'string') createContentInput.value = saved.content;
      if (saved.pageCount) createPageCountInput.value = saved.pageCount;
      if (saved.mood) {
        currentMood = saved.mood;
        createMoodOptions
          .querySelectorAll('.mood-option')
          .forEach((b) => b.classList.toggle('active', b.dataset.mood === saved.mood));
      }
      renderGallery();
      createGenerateBtn.textContent = '다시 생성';
    }
  } catch {
    // no saved work / unreadable — start fresh
  }
  autoSaveEnabled = true;
}

function googleFontHref(fontName) {
  const family = encodeURIComponent(fontName).replace(/%20/g, '+');
  return `https://fonts.googleapis.com/css2?family=${family}:wght@400;700;900&display=swap`;
}

function normalizeHex(hex) {
  let h = (hex || '').trim();
  if (/^#([0-9a-f]{3})$/i.test(h)) {
    h = `#${h.slice(1).split('').map((c) => c + c).join('')}`;
  }
  return /^#([0-9a-f]{6})$/i.test(h) ? h : '#888888';
}

function hexToHsl(hex) {
  const h6 = normalizeHex(hex);
  const r = parseInt(h6.slice(1, 3), 16) / 255;
  const g = parseInt(h6.slice(3, 5), 16) / 255;
  const b = parseInt(h6.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

function hslToHex(h, s, l) {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n) => lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function buildPaletteRecommendations(baseAccent) {
  const [h, s] = hexToHsl(baseAccent);
  const hueDeltas = [0, 30, -30, 150, 180];
  return hueDeltas.map((delta) => {
    const hue = (h + delta + 360) % 360;
    return {
      accent: hslToHex(hue, Math.max(s, 55), 52),
      text: hslToHex(hue, 15, 94),
    };
  });
}

function replaceRootVars(css, { accent, text, font }) {
  const rootBlock = `:root {\n  --accent: ${accent};\n  --text: ${text};\n  --font: ${font};\n}`;
  return /:root\s*\{[^}]*\}/.test(css) ? css.replace(/:root\s*\{[^}]*\}/, rootBlock) : `${rootBlock}\n${css}`;
}

function showDraftToolStatus(message, isError = false) {
  draftToolStatus.textContent = message;
  draftToolStatus.classList.toggle('error', isError);
  draftToolStatus.classList.remove('hidden');
  if (!isError) {
    setTimeout(() => draftToolStatus.classList.add('hidden'), 2000);
  }
}

function buildPageDocument(page, draft) {
  const fontLink = draft?.fontHref ? `<link rel="stylesheet" href="${draft.fontHref}" />` : '';
  return `<!doctype html><html><head><meta charset="utf-8" />${fontLink}<style>${page.css}</style></head><body>${page.html}<script>${page.js}</script></body></html>`;
}

// The card CSS uses fixed px sizes tuned for the small preview (~360px wide). Rendering it
// straight at the 1080px export size made text/padding look ~3x smaller and wrap
// differently than the preview. So for export we lay the card out at the 360×450 design
// size and scale it up 3x — identical proportions to the preview, at full resolution.
const EXPORT_DESIGN_W = 360;
const EXPORT_DESIGN_H = 450;
const EXPORT_SCALE = 3; // 360*3 = 1080, 450*3 = 1350 (must match exporter CARD_W/H)
function buildExportDocument(page, draft) {
  const fontLink = draft?.fontHref ? `<link rel="stylesheet" href="${draft.fontHref}" />` : '';
  return `<!doctype html><html><head><meta charset="utf-8" />${fontLink}<style>html,body{margin:0;padding:0;background:#000;overflow:hidden;}#export-stage{width:${EXPORT_DESIGN_W}px;height:${EXPORT_DESIGN_H}px;transform:scale(${EXPORT_SCALE});transform-origin:top left;overflow:hidden;}${page.css}</style></head><body><div id="export-stage">${page.html}</div><script>${page.js}</script></body></html>`;
}

// ---------- direct (manual) text & position editing ----------
// Overlay gradients mirror creator.js buildCss so a manual align change matches generation.
const OVERLAY_GRADIENTS = {
  left: 'linear-gradient(100deg, rgba(0,0,0,0.7) 15%, rgba(0,0,0,0.15) 65%)',
  right: 'linear-gradient(260deg, rgba(0,0,0,0.7) 15%, rgba(0,0,0,0.15) 65%)',
  center: 'linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.3) 40%, rgba(0,0,0,0.65) 100%)',
};

function escapeHtmlText(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function decodeHtmlText(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

// Replaces the inner text of the .eyebrow / .headline / .body-text element, preserving
// everything else on the page (background image, styles, scripts).
function setPageText(page, tag, className, value) {
  const re = new RegExp(`(<${tag}[^>]*class="${className}"[^>]*>)([\\s\\S]*?)(</${tag}>)`, 'i');
  if (re.test(page.html)) page.html = page.html.replace(re, `$1${escapeHtmlText(value)}$3`);
}

// Vertical position (text block) — patches only the justify-content property.
function setPageLayout(page, layout) {
  const justify = { start: 'flex-start', center: 'center', end: 'flex-end' }[layout] || 'center';
  page.css = page.css.replace(/(\.content-layer\s*\{[^}]*?justify-content:\s*)[^;]+/, `$1${justify}`);
}

// Horizontal alignment — patches align-items, text-align, and the overlay gradient.
function setPageAlign(page, align) {
  const alignItems = { left: 'flex-start', center: 'center', right: 'flex-end' }[align] || 'flex-start';
  const overlay = OVERLAY_GRADIENTS[align] || OVERLAY_GRADIENTS.center;
  page.css = page.css
    .replace(/(\.content-layer\s*\{[^}]*?align-items:\s*)[^;]+/, `$1${alignItems}`)
    .replace(/(\.eyebrow,\s*\.headline,\s*\.body-text\s*\{[^}]*?text-align:\s*)[^;]+/, `$1${align}`)
    .replace(/(\.bg-overlay\s*\{[^}]*?background:\s*)[^;]+/, `$1${overlay}`);
}

function readLayout(css) {
  const m = /\.content-layer\s*\{[^}]*?justify-content:\s*([^;]+)/.exec(css || '');
  const v = m ? m[1].trim() : '';
  return v === 'flex-start' ? 'start' : v === 'flex-end' ? 'end' : 'center';
}

function readAlign(css) {
  const m = /\.eyebrow,\s*\.headline,\s*\.body-text\s*\{[^}]*?text-align:\s*([^;]+)/.exec(css || '');
  const v = m ? m[1].trim() : '';
  return v === 'right' ? 'right' : v === 'center' ? 'center' : 'left';
}

function setActivePosBtn(container, dataKey, value) {
  container.querySelectorAll('.pos-btn').forEach((b) => b.classList.toggle('active', b.dataset[dataKey] === value));
}

// Fills the manual-edit fields from the current page (called whenever the shown page changes).
function syncEditorFields(page) {
  draftEyebrowInput.value = decodeHtmlText(extractPageText(page.html, 'eyebrow'));
  draftHeadlineInput.value = decodeHtmlText(extractPageText(page.html, 'headline'));
  draftBodyInput.value = decodeHtmlText(extractPageText(page.html, 'body-text'));
  setActivePosBtn(draftLayoutBtns, 'layout', readLayout(page.css));
  setActivePosBtn(draftAlignBtns, 'align', readAlign(page.css));
}

let editorPreviewTimer = null;
function refreshEditorPreviewSoon() {
  clearTimeout(editorPreviewTimer);
  editorPreviewTimer = setTimeout(() => {
    if (!currentDraft) return;
    const page = currentDraft.pages[currentDraftPageIndex];
    draftModalFrame.srcdoc = buildPageDocument(page, currentDraft);
    persistDraftEdit();
  }, 250);
}

function onDirectTextInput() {
  if (!currentDraft) return;
  const page = currentDraft.pages[currentDraftPageIndex];
  setPageText(page, 'div', 'eyebrow', draftEyebrowInput.value);
  setPageText(page, 'h1', 'headline', draftHeadlineInput.value);
  setPageText(page, 'p', 'body-text', draftBodyInput.value);
  refreshEditorPreviewSoon();
}

function applyPosition(page, kind, value) {
  if (kind === 'layout') setPageLayout(page, value);
  else setPageAlign(page, value);
  draftModalFrame.srcdoc = buildPageDocument(page, currentDraft);
  onDraftEdited();
}

draftEyebrowInput.addEventListener('input', onDirectTextInput);
draftHeadlineInput.addEventListener('input', onDirectTextInput);
draftBodyInput.addEventListener('input', onDirectTextInput);

draftLayoutBtns.addEventListener('click', (e) => {
  const btn = e.target.closest('.pos-btn');
  if (!btn || !currentDraft) return;
  setActivePosBtn(draftLayoutBtns, 'layout', btn.dataset.layout);
  applyPosition(currentDraft.pages[currentDraftPageIndex], 'layout', btn.dataset.layout);
});

draftAlignBtns.addEventListener('click', (e) => {
  const btn = e.target.closest('.pos-btn');
  if (!btn || !currentDraft) return;
  setActivePosBtn(draftAlignBtns, 'align', btn.dataset.align);
  applyPosition(currentDraft.pages[currentDraftPageIndex], 'align', btn.dataset.align);
});

draftSaveBtn.addEventListener('click', saveCurrentToLibrary);

draftExportZipBtn.addEventListener('click', () => runDraftExport(currentDraft, 'zip', setDraftActionStatus));
draftExportPdfBtn.addEventListener('click', () => runDraftExport(currentDraft, 'pdf', setDraftActionStatus));

// View mode = clean preview only; edit mode reveals the editing tools for the current page.
let editMode = false;
function setEditMode(on) {
  editMode = on;
  draftModalCardEl.classList.toggle('editing', on);
  draftEditToggleBtn.textContent = on ? '미리보기로 돌아가기' : '이 페이지 수정하기';
}
draftEditToggleBtn.addEventListener('click', () => setEditMode(!editMode));

function updateEditSelectedBtn() {
  const hasSelection = drafts.some((d) => d.id === selectedDraftId);
  createEditSelectedBtn.disabled = !hasSelection;
  createExportZipBtn.disabled = !hasSelection || exporting;
  createExportPdfBtn.disabled = !hasSelection || exporting;
  createSelectionHint.textContent = hasSelection
    ? '선택한 시안을 편집하거나 ZIP·PDF로 내보낼 수 있어요.'
    : '마음에 드는 시안을 클릭해 선택하세요.';
}

function renderGallery() {
  if (!drafts.length) {
    createGallery.innerHTML = `
      <div class="results-empty">
        <p>주제를 입력하고 생성 버튼을 누르면 시안이 여기에 표시됩니다.</p>
      </div>
    `;
    updateEditSelectedBtn();
    scheduleWorkSave();
    return;
  }

  createGallery.innerHTML = '';
  drafts.forEach((draft) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `draft-card${draft.id === selectedDraftId ? ' selected' : ''}`;

    const preview = document.createElement('div');
    preview.className = 'draft-card-preview';
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.srcdoc = buildPageDocument(draft.pages[0], draft);
    preview.appendChild(iframe);

    if (draft.id === selectedDraftId) {
      const check = document.createElement('div');
      check.className = 'draft-card-check';
      check.textContent = '✓';
      preview.appendChild(check);
    }

    const label = document.createElement('div');
    label.className = 'draft-card-label';
    label.textContent = draft.title;

    const meta = document.createElement('div');
    meta.className = 'draft-card-meta';
    meta.textContent = `${draft.pages.length}장`;

    card.appendChild(preview);
    card.appendChild(label);
    card.appendChild(meta);
    card.addEventListener('click', () => {
      selectedDraftId = draft.id;
      renderGallery();
    });
    createGallery.appendChild(card);
  });

  updateEditSelectedBtn();
  scheduleWorkSave();
}

createMoodOptions.querySelectorAll('.mood-option').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentMood = btn.dataset.mood;
    createMoodOptions.querySelectorAll('.mood-option').forEach((b) => b.classList.toggle('active', b === btn));
    scheduleWorkSave();
  });
});

async function generateCardNews() {
  const topic = createTopicInput.value.trim();
  const content = createContentInput.value.trim();
  if (!topic && !content) {
    createGallery.innerHTML = '<div class="results-empty"><p>먼저 만들고 싶은 카드뉴스를 한 줄로 적거나, 긴 내용을 붙여넣어주세요.</p></div>';
    return;
  }
  const pageCount = Math.min(10, Math.max(2, Number(createPageCountInput.value) || 4));
  const strategy = {
    hook: defaultHookField.value.trim(),
    composition: defaultCompositionField.value.trim(),
    tone: defaultToneField.value.trim(),
    color: defaultColorField.value.trim(),
  };

  createGenerateBtn.disabled = true;
  createGenerateBtn.textContent = '생성 중...';
  selectedDraftId = null;
  createGallery.innerHTML = `
    <div class="results-empty">
      <p>Gemini가 시안을 기획하고 nano banana pro가 배경을 그리는 중입니다. 잠시만 기다려주세요...</p>
    </div>
  `;

  try {
    const result = await window.api.generateCardNews({ topic, content, pageCount, mood: currentMood, strategy });
    drafts = (result.drafts || []).map((draft) => ({
      ...draft,
      fontHref: googleFontHref('Noto Sans KR'),
    }));
    renderGallery();
  } catch (err) {
    createGallery.innerHTML = `<div class="results-empty"><p>생성에 실패했습니다: ${escapeHtml(err.message)}</p></div>`;
  } finally {
    createGenerateBtn.disabled = false;
    createGenerateBtn.textContent = drafts.length ? '다시 생성' : '생성';
  }
}

createGenerateBtn.addEventListener('click', generateCardNews);
createTopicInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') generateCardNews();
});
createEditSelectedBtn.addEventListener('click', () => {
  const draft = drafts.find((d) => d.id === selectedDraftId);
  if (draft) openDraftModal(draft);
});

function showExportStatus(message, isError = false) {
  createExportStatus.textContent = message;
  createExportStatus.classList.toggle('error', isError);
  createExportStatus.classList.remove('hidden');
}

function setDraftActionStatus(message, isError = false) {
  draftActionStatus.textContent = message;
  draftActionStatus.classList.toggle('error', isError);
}

function updateModalActionButtons() {
  const disabled = exporting || !currentDraft;
  draftExportZipBtn.disabled = disabled;
  draftExportPdfBtn.disabled = disabled;
  draftSaveBtn.disabled = exporting;
}

// Shared export core used by both the gallery toolbar and the edit modal. Each page is a
// full standalone HTML document (same as the preview), rendered and captured to an image in
// the main process, then bundled into a ZIP or PDF.
async function runDraftExport(draft, kind, setStatus) {
  if (exporting || !draft) return;
  const docs = draft.pages.map((p) => buildExportDocument(p, draft));
  const title = createTopicInput.value.trim() || draft.title || 'cardnews';
  const label = kind === 'zip' ? 'ZIP' : 'PDF';

  exporting = true;
  updateEditSelectedBtn();
  updateModalActionButtons();
  setStatus(`${label} 내보내는 중... 페이지를 이미지로 만드는 중입니다.`);
  const unsubscribe = window.api.onExportProgress(({ cur, total }) => {
    setStatus(`${label} 내보내는 중... (${cur}/${total} 페이지)`);
  });
  try {
    const result =
      kind === 'zip' ? await window.api.exportZip({ docs, title }) : await window.api.exportPdf({ docs, title });
    if (result?.canceled) {
      setStatus('내보내기를 취소했습니다.');
    } else if (result?.ok) {
      setStatus(`저장 완료 (${result.count}장) → ${result.filePath}`);
    } else {
      setStatus('내보내기에 실패했습니다.', true);
    }
  } catch (err) {
    setStatus(`내보내기에 실패했습니다: ${err.message}`, true);
  } finally {
    unsubscribe();
    exporting = false;
    updateEditSelectedBtn();
    updateModalActionButtons();
  }
}

createExportZipBtn.addEventListener('click', () =>
  runDraftExport(drafts.find((d) => d.id === selectedDraftId), 'zip', showExportStatus)
);
createExportPdfBtn.addEventListener('click', () =>
  runDraftExport(drafts.find((d) => d.id === selectedDraftId), 'pdf', showExportStatus)
);

function closeDraftModal() {
  draftModal.classList.add('hidden');
  const wasLibrary = modalSource === 'library';
  const libId = editingLibraryId;
  const draftRef = currentDraft;
  currentDraft = null;
  if (wasLibrary && libId && draftRef) {
    // Flush any pending edits back to the saved card news, then refresh the library grid.
    clearTimeout(librarySaveTimer);
    window.api
      .librarySave(libraryEntryFor(libId, draftRef))
      .then((list) => {
        if (list) libraryItems = list;
        renderLibrary();
      })
      .catch(() => {});
  } else {
    renderGallery();
  }
}

function renderDraftModalPage() {
  if (!currentDraft) return;
  const page = currentDraft.pages[currentDraftPageIndex];
  draftModalFrame.srcdoc = buildPageDocument(page, currentDraft);
  draftBgPromptInput.value = page.backgroundPrompt || '';
  syncEditorFields(page);

  draftModalPrev.disabled = currentDraftPageIndex === 0;
  draftModalNext.disabled = currentDraftPageIndex === currentDraft.pages.length - 1;

  draftModalDots.innerHTML = '';
  currentDraft.pages.forEach((_, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = `dot${i === currentDraftPageIndex ? ' active' : ''}`;
    dot.addEventListener('click', () => {
      currentDraftPageIndex = i;
      renderDraftModalPage();
    });
    draftModalDots.appendChild(dot);
  });
}

function renderPaletteRow() {
  if (!currentDraft) return;
  const palettes = buildPaletteRecommendations(currentDraft.accentColor || '#ff7a59');
  draftPaletteRow.innerHTML = '';
  palettes.forEach((palette) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'palette-swatch';
    btn.style.background = `linear-gradient(135deg, ${palette.accent} 50%, ${palette.text} 50%)`;
    btn.title = `${palette.accent} / ${palette.text}`;
    btn.addEventListener('click', () => applyPalette(palette));
    draftPaletteRow.appendChild(btn);
  });
}

function renderFontList(query) {
  const q = query.trim().toLowerCase();
  const filtered = GOOGLE_FONTS.filter((f) => f.name.toLowerCase().includes(q));
  draftFontList.innerHTML = '';
  if (!filtered.length) {
    draftFontList.innerHTML = '<p class="analyzer-results-empty">일치하는 글꼴이 없습니다.</p>';
    return;
  }
  filtered.forEach((font) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'font-list-item';
    item.textContent = font.name;
    item.addEventListener('click', () => applyFont(font));
    draftFontList.appendChild(item);
  });
}

draftFontSearch.addEventListener('input', () => renderFontList(draftFontSearch.value));

function applyPalette(palette) {
  if (!currentDraft) return;
  currentDraft.accentColor = palette.accent;
  currentDraft.textColor = palette.text;
  currentDraft.pages = currentDraft.pages.map((page) => ({
    ...page,
    css: replaceRootVars(page.css, { accent: palette.accent, text: palette.text, font: currentDraft.font }),
  }));
  renderDraftModalPage();
  renderPaletteRow();
  onDraftEdited();
  showDraftToolStatus('색 팔레트를 카드 전체에 적용했습니다.');
}

function applyFont(font) {
  if (!currentDraft) return;
  currentDraft.font = font.css;
  currentDraft.fontHref = googleFontHref(font.name);
  currentDraft.pages = currentDraft.pages.map((page) => ({
    ...page,
    css: replaceRootVars(page.css, { accent: currentDraft.accentColor, text: currentDraft.textColor, font: font.css }),
  }));
  renderDraftModalPage();
  onDraftEdited();
  showDraftToolStatus(`글꼴을 "${font.name}"(으)로 적용했습니다.`);
}

// Pull the visible text of a known element out of a built page's HTML, for context when
// regenerating a single page (so the fresh page can avoid repeating sibling headlines).
function extractPageText(html, className) {
  const re = new RegExp(`<[^>]*class="${className}"[^>]*>([\\s\\S]*?)<`, 'i');
  const m = re.exec(html || '');
  return m ? m[1].replace(/<[^>]*>/g, '').trim() : '';
}

draftRegeneratePageBtn.addEventListener('click', async () => {
  if (!currentDraft) return;
  const pageIndex = currentDraftPageIndex;
  const currentPage = currentDraft.pages[pageIndex];
  const logoText = extractPageText(currentPage.html, 'logo-layer');
  const topic = createTopicInput.value.trim() || currentDraft.title || logoText || '카드뉴스';
  const strategy = {
    hook: defaultHookField.value.trim(),
    composition: defaultCompositionField.value.trim(),
    tone: defaultToneField.value.trim(),
    color: defaultColorField.value.trim(),
  };
  const siblingHeadlines = currentDraft.pages
    .filter((_, i) => i !== pageIndex)
    .map((p) => extractPageText(p.html, 'headline'));

  draftRegeneratePageBtn.disabled = true;
  draftRegeneratePageBtn.textContent = '다시 만드는 중...';
  showDraftToolStatus('Gemini가 이 장을 새로 기획하고 nano banana pro가 배경을 그리는 중입니다...');
  try {
    const { page } = await window.api.regenerateCardPage({
      topic,
      mood: currentMood,
      strategy,
      pageCount: currentDraft.pages.length,
      pageIndex,
      accentColor: currentDraft.accentColor,
      textColor: currentDraft.textColor,
      font: currentDraft.font,
      logoText,
      siblingHeadlines,
    });
    currentDraft.pages[pageIndex] = page;
    renderDraftModalPage();
    onDraftEdited();
    showDraftToolStatus('이 장만 새로 만들었어요. 다른 페이지는 그대로예요.');
  } catch (err) {
    showDraftToolStatus(`다시 만들기에 실패했습니다: ${err.message}`, true);
  } finally {
    draftRegeneratePageBtn.disabled = false;
    draftRegeneratePageBtn.textContent = '이 장 다시 만들기';
  }
});

draftRegenerateBgBtn.addEventListener('click', async () => {
  if (!currentDraft) return;
  const prompt = draftBgPromptInput.value.trim();
  if (!prompt) {
    showDraftToolStatus('배경 프롬프트를 입력해주세요.', true);
    return;
  }

  draftRegenerateBgBtn.disabled = true;
  draftRegenerateBgBtn.textContent = '생성 중...';
  showDraftToolStatus('nano banana pro로 이 페이지의 배경을 새로 그리는 중입니다...');
  try {
    const bgDataUri = await window.api.regenerateBackground({ prompt });
    const page = currentDraft.pages[currentDraftPageIndex];
    page.backgroundPrompt = prompt;
    page.html = page.html.replace(/<img class="bg-layer" src="[^"]*"/, `<img class="bg-layer" src="${bgDataUri}"`);
    renderDraftModalPage();
    onDraftEdited();
    showDraftToolStatus('이 페이지의 배경을 새로 적용했습니다.');
  } catch (err) {
    showDraftToolStatus(`배경 생성에 실패했습니다: ${err.message}`, true);
  } finally {
    draftRegenerateBgBtn.disabled = false;
    draftRegenerateBgBtn.textContent = '배경 다시 생성';
  }
});

function openDraftModal(draft, source = 'create', libraryId = null) {
  currentDraft = draft;
  modalSource = source;
  editingLibraryId = libraryId;
  currentDraftPageIndex = 0;
  draftFontSearch.value = '';
  draftEditInstruction.value = '';
  draftSaveBtn.textContent = source === 'library' ? '저장' : '내 카드뉴스에 저장';
  renderPaletteRow();
  renderFontList('');
  renderDraftModalPage();
  setDraftActionStatus('');
  updateModalActionButtons();
  setEditMode(false); // open in clean preview mode; tools revealed by "이 페이지 수정하기"
  draftModal.classList.remove('hidden');
}

draftModalPrev.addEventListener('click', () => {
  if (currentDraftPageIndex > 0) {
    currentDraftPageIndex -= 1;
    renderDraftModalPage();
  }
});
draftModalNext.addEventListener('click', () => {
  if (currentDraft && currentDraftPageIndex < currentDraft.pages.length - 1) {
    currentDraftPageIndex += 1;
    renderDraftModalPage();
  }
});

draftEditApplyBtn.addEventListener('click', async () => {
  if (!currentDraft) return;
  const instruction = draftEditInstruction.value.trim();
  if (!instruction) {
    showDraftToolStatus('어떻게 수정할지 요청 내용을 입력해주세요.', true);
    return;
  }

  const page = currentDraft.pages[currentDraftPageIndex];
  draftEditApplyBtn.disabled = true;
  draftEditApplyBtn.textContent = '수정 중...';
  showDraftToolStatus('Gemini가 코드를 수정하는 중입니다...');
  try {
    const result = await window.api.editCardPage({
      html: page.html,
      css: page.css,
      js: page.js,
      instruction,
      backgroundPrompt: page.backgroundPrompt,
    });

    page.html = result.html;
    page.css = result.css;
    page.js = result.js;

    if (result.backgroundChanged && result.bgDataUri) {
      page.backgroundPrompt = result.backgroundPrompt;
    }

    renderDraftModalPage();
    onDraftEdited();
    draftEditInstruction.value = '';
    showDraftToolStatus('요청하신 대로 수정했습니다.');
  } catch (err) {
    showDraftToolStatus(`수정에 실패했습니다: ${err.message}`, true);
  } finally {
    draftEditApplyBtn.disabled = false;
    draftEditApplyBtn.textContent = 'AI로 수정 적용';
  }
});

draftModalClose.addEventListener('click', closeDraftModal);
draftModalBackdrop.addEventListener('click', closeDraftModal);

// Persist topic/content/page-count edits too (not just generated drafts).
createTopicInput.addEventListener('input', scheduleWorkSave);
createContentInput.addEventListener('input', scheduleWorkSave);
createPageCountInput.addEventListener('change', scheduleWorkSave);

// ---------- 내 카드뉴스 (library) ----------
// Routes edit-time persistence: a create-tab draft saves to the working set, a library
// item saves back to its saved entry.
function persistDraftEdit() {
  if (modalSource === 'library') scheduleLibrarySave();
  else scheduleWorkSave();
}

// Called after a heavier edit: persist and refresh whichever gallery the draft belongs to.
function onDraftEdited() {
  if (modalSource === 'library') scheduleLibrarySave();
  else renderGallery();
}

function libraryEntryFor(id, draft) {
  const existing = libraryItems.find((it) => it.id === id);
  return { id, name: existing?.name || draft.title || '카드뉴스', savedAt: Date.now(), draft };
}

function scheduleLibrarySave() {
  if (!editingLibraryId || !currentDraft) return;
  clearTimeout(librarySaveTimer);
  const id = editingLibraryId;
  const draft = currentDraft;
  librarySaveTimer = setTimeout(async () => {
    const list = await window.api.librarySave(libraryEntryFor(id, draft)).catch(() => null);
    if (list) libraryItems = list;
  }, 600);
}

async function saveCurrentToLibrary() {
  if (!currentDraft) return;
  const id = editingLibraryId || `lib-${Date.now()}`;
  const list = await window.api.librarySave(libraryEntryFor(id, currentDraft)).catch(() => null);
  if (list) libraryItems = list;
  // Once saved, further edits update this same saved card news.
  editingLibraryId = id;
  modalSource = 'library';
  draftSaveBtn.textContent = '저장';
  setDraftActionStatus('내 카드뉴스에 저장했어요 ✓');
  setTimeout(() => setDraftActionStatus(''), 1800);
}

function renderLibrary() {
  if (!libraryItems.length) {
    libraryGrid.innerHTML =
      '<div class="results-empty"><p>아직 저장한 카드뉴스가 없습니다. 창작 탭에서 만든 뒤 "내 카드뉴스에 저장"을 눌러보세요.</p></div>';
    return;
  }
  libraryGrid.innerHTML = '';
  libraryItems.forEach((item) => {
    const draft = item.draft;
    if (!draft || !Array.isArray(draft.pages) || draft.pages.length === 0) return;

    const card = document.createElement('div');
    card.className = 'library-card';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'library-card-open';

    const preview = document.createElement('div');
    preview.className = 'draft-card-preview';
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.srcdoc = buildPageDocument(draft.pages[0], draft);
    preview.appendChild(iframe);

    const label = document.createElement('div');
    label.className = 'library-card-label';
    label.textContent = item.name || draft.title || '카드뉴스';

    const meta = document.createElement('div');
    meta.className = 'library-card-meta';
    meta.textContent = `${draft.pages.length}장`;

    openBtn.appendChild(preview);
    openBtn.appendChild(label);
    openBtn.appendChild(meta);
    openBtn.addEventListener('click', () => openDraftModal(draft, 'library', item.id));

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'library-card-delete';
    del.setAttribute('aria-label', '삭제');
    del.textContent = '×';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      const list = await window.api.libraryDelete(item.id).catch(() => null);
      if (list) libraryItems = list;
      renderLibrary();
    });

    card.appendChild(openBtn);
    card.appendChild(del);
    libraryGrid.appendChild(card);
  });
}

async function loadLibrary() {
  try {
    libraryItems = (await window.api.libraryList()) || [];
  } catch {
    libraryItems = [];
  }
  renderLibrary();
}

const libraryNavItem = document.querySelector('.sidebar-nav-item[data-view="library"]');
if (libraryNavItem) libraryNavItem.addEventListener('click', loadLibrary);

renderGallery();
restoreCreateWork();
loadLibrary();
