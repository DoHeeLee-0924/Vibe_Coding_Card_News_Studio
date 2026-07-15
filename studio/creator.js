const config = require('./config.js');

const TEXT_MODEL = 'google/gemini-3-flash';
const IMAGE_MODEL = 'google/nano-banana-pro';
const DRAFT_COUNT = 3;
const DEFAULT_FONT_NAME = 'Noto Sans KR';
const DEFAULT_FONT = `'${DEFAULT_FONT_NAME}', 'Apple SD Gothic Neo', sans-serif`;

const MOOD_GUIDES = {
  info: '정보형: 사실과 팁을 명확하고 간결하게 전달하는 톤. 숫자와 리스트형 문장을 활용하세요.',
  emotional: '감성형: 공감과 여운을 주는 부드럽고 서정적인 문체를 사용하세요.',
  playful: '발랄형: 유쾌하고 통통 튀는 말투, 리듬감 있고 친근한 반말체를 사용하세요.',
};

function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const raw = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(raw);
  } catch (err) {
    const looksTruncated = !raw.trim().endsWith('}');
    throw new Error(
      looksTruncated
        ? `시안 생성 응답이 중간에 잘렸습니다. ${err.message}`
        : `시안 생성 응답을 해석하지 못했습니다: ${err.message}`
    );
  }
}

async function pollPrediction(token, prediction, maxAttempts = 30) {
  let attempts = 0;
  while (!['succeeded', 'failed', 'canceled'].includes(prediction.status) && attempts < maxAttempts) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const pollRes = await fetch(prediction.urls.get, { headers: { Authorization: `Bearer ${token}` } });
    prediction = await pollRes.json();
    attempts += 1;
  }
  return prediction;
}

async function callGeminiText(token, prompt, maxOutputTokens = 4096) {
  const res = await fetch(`https://api.replicate.com/v1/models/${TEXT_MODEL}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    },
    body: JSON.stringify({
      input: {
        prompt,
        images: [],
        temperature: 0.85,
        thinking_level: 'low',
        max_output_tokens: maxOutputTokens,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`시안 생성 요청이 실패했습니다 (${res.status}) ${text.slice(0, 200)}`);
  }

  const prediction = await pollPrediction(token, await res.json());
  if (prediction.status !== 'succeeded') {
    throw new Error(`시안 생성에 실패했습니다: ${prediction.error || prediction.status}`);
  }
  return Array.isArray(prediction.output) ? prediction.output.join('') : String(prediction.output || '');
}

async function callNanoBananaProOnce(token, prompt) {
  const res = await fetch(`https://api.replicate.com/v1/models/${IMAGE_MODEL}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    },
    body: JSON.stringify({
      input: {
        prompt,
        aspect_ratio: '4:5',
        resolution: '1K',
        output_format: 'jpg',
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`배경 이미지 생성 요청이 실패했습니다 (${res.status}) ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  // Under heavy concurrent load a generation can still be running after the
  // initial 60s Prefer:wait — keep polling for a while longer before giving up.
  const prediction = await pollPrediction(token, await res.json(), 90);
  if (prediction.status !== 'succeeded') {
    const err = new Error(`배경 이미지 생성에 실패했습니다: ${prediction.error || prediction.status}`);
    if (prediction.status === 'starting' || prediction.status === 'processing') err.retryable = true;
    throw err;
  }
  return prediction.output;
}

async function callNanoBananaPro(token, prompt, attempt = 1) {
  try {
    return await callNanoBananaProOnce(token, prompt);
  } catch (err) {
    if ((err.status === 429 || err.retryable) && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 4000));
      return callNanoBananaPro(token, prompt, attempt + 1);
    }
    throw err;
  }
}

// Replicate throttles bursts once account credit is low, so background image
// generations (which can number in the dozens for a single "생성" click) run
// through a small concurrency queue instead of all firing at once.
const IMAGE_CONCURRENCY = 3;

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await fn(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function urlToDataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`이미지를 불러오지 못했습니다 (${res.status})`);
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const buffer = Buffer.from(await res.arrayBuffer());
  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

function escapeForHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildDraftsPrompt({ topic, pageCount, mood, strategy, content }) {
  const moodGuide = MOOD_GUIDES[mood] || MOOD_GUIDES.info;
  const hasStrategy = strategy && (strategy.hook || strategy.composition || strategy.tone || strategy.color);
  const strategyBlock = hasStrategy
    ? `참고할 실제 인기 게시물 분석 결과(가능한 반영하세요):
- 후킹 전략: ${strategy.hook || '(없음)'}
- 구성 전략: ${strategy.composition || '(없음)'}
- 말투 전략: ${strategy.tone || '(없음)'}
- 색 전략: ${strategy.color || '(없음)'}`
    : '참고할 기존 분석 데이터는 없습니다. 주제와 분위기에 맞게 자유롭게 구성하세요.';

  const contentBlock = content
    ? `사용자가 아래의 원본 내용을 직접 제공했습니다. 이 내용의 순서와 핵심 의미를 유지하면서, 정확히 ${pageCount}장에 맞게 자연스럽게 나누어 배치하세요 (문장을 카드뉴스 문체로 다듬는 것은 괜찮지만 새로운 내용을 지어내지 마세요):
"""
${content}
"""`
    : `주제 한 줄만 주어졌습니다. 주제와 분위기에 맞는 내용을 ${pageCount}장 분량으로 직접 기획해 작성하세요.`;

  return `당신은 인스타그램 카드뉴스 아트디렉터입니다. 아래 주제로 서로 완전히 다른 ${DRAFT_COUNT}가지 완성 시안을 기획하세요.

주제: ${topic}
분위기: ${moodGuide}
페이지 수: 각 시안 ${pageCount}장

${contentBlock}

${strategyBlock}

각 시안은 배경 이미지 위에 제목·본문·로고 배지가 층층이 겹쳐진 카드 형태입니다. ${DRAFT_COUNT}개 시안은 색과 문구가 서로 뚜렷하게 달라야 합니다. 그리고 같은 시안 안에서도 페이지마다 텍스트 레이아웃과 배경 이미지, 연출을 서로 다르게 구성해서 한 장 한 장 새로운 느낌을 주어야 합니다 (같은 배경, 같은 배치가 반복되면 안 됩니다).

각 시안마다 다음을 작성하세요:
- title: 시안을 설명하는 한글 스타일명 (예: "미니멀 화이트")
- accentColor: hex 색상 코드 (포인트 색, 시안 전체에서 통일)
- textColor: hex 색상 코드 (본문 텍스트 색, 어두운 배경 위에서도 잘 읽혀야 함)
- pages: 정확히 ${pageCount}개, 각 페이지마다 다음을 모두 포함하고 페이지끼리 서로 다르게 구성하세요:
  - eyebrow: 상단 라벨(3~10자)
  - headline: 큰 제목 문장
  - body: 본문(1~2문장)
  - layout: "start" | "center" | "end" 중 하나 (텍스트 블록의 세로 위치, 페이지마다 바꿔가며 사용)
  - align: "left" | "center" | "right" 중 하나 (텍스트 정렬, 페이지마다 바꿔가며 사용)
  - backgroundPrompt: 이 페이지 전용 배경 이미지를 위한 영어 이미지 프롬프트 (사진 또는 일러스트 스타일, 텍스트나 글자 없이 배경 요소만 묘사, 세로 4:5 카드뉴스 배경에 어울리게, 같은 시안의 다른 페이지와는 촬영 구도·소재·앵글이 달라야 하지만 전체적인 톤·색감은 이 시안과 어울려야 함)
  첫 장은 강한 후킹 문구와 눈에 띄는 배경으로, 마지막 장은 마무리 또는 CTA 문구로 작성하세요.

다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요:
{
  "drafts": [
    {"title": string, "accentColor": string, "textColor": string, "pages": [{"eyebrow": string, "headline": string, "body": string, "layout": "start"|"center"|"end", "align": "left"|"center"|"right", "backgroundPrompt": string}]}
  ]
}`;
}

function buildEditPrompt({ html, css, js, instruction, backgroundPrompt }) {
  return `당신은 카드뉴스 슬라이드 하나의 HTML/CSS/JS 코드를 수정하는 프론트엔드 개발자입니다. 아래는 현재 페이지의 코드와 사용자의 자연어 수정 요청입니다.

[현재 HTML]
${html}

[현재 CSS]
${css}

[현재 JS]
${js}

[현재 배경 이미지를 생성할 때 사용한 프롬프트]
${backgroundPrompt || '(없음)'}

[사용자 요청]
${instruction}

요청받은 부분만 수정하고 나머지 구조·클래스명·:root 변수(--accent, --text, --font)는 최대한 유지하세요. 배경 이미지(.bg-layer), 오버레이(.bg-overlay), 로고 배지(.logo-layer), 본문 텍스트 블록(.content-layer)이 서로 겹치지 않도록 유지하세요.

만약 사용자 요청이 배경 사진/이미지 자체의 내용을 바꿔달라는 의미라면(예: "배경을 벚꽃 사진으로", "배경을 밤하늘로 바꿔줘"), newBackgroundPrompt에 새 배경을 생성하기 위한 영어 이미지 프롬프트를 작성하세요 (텍스트/글자 없이 배경 요소만 묘사, 세로 4:5 카드뉴스 배경에 어울리게). 배경 사진 내용을 바꾸는 요청이 아니라면(색상 오버레이, 어둡기, 텍스트, 레이아웃 등 CSS로 처리 가능한 요청이라면) newBackgroundPrompt는 null로 두고 CSS만으로 처리하세요 (예: "더 어둡게"는 .bg-overlay의 rgba 투명도를 올리는 CSS 수정으로 처리).

html의 <img class="bg-layer" src="..."> 태그는 절대 직접 수정하지 마세요 (src는 시스템이 자동으로 교체합니다). 다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요:
{"html": string, "css": string, "js": string, "newBackgroundPrompt": string|null}`;
}

function buildCss({ accentColor, textColor, font, justify, align }) {
  const overlayGradient = {
    left: 'linear-gradient(100deg, rgba(0,0,0,0.7) 15%, rgba(0,0,0,0.15) 65%)',
    right: 'linear-gradient(260deg, rgba(0,0,0,0.7) 15%, rgba(0,0,0,0.15) 65%)',
    center: 'linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.3) 40%, rgba(0,0,0,0.65) 100%)',
  }[align] || 'linear-gradient(180deg, rgba(0,0,0,0.1), rgba(0,0,0,0.6))';
  const alignItems = { left: 'flex-start', center: 'center', right: 'flex-end' }[align] || 'flex-start';

  return `
:root {
  --accent: ${accentColor};
  --text: ${textColor};
  --font: ${font};
}
html, body { margin: 0; height: 100%; }
body { font-family: var(--font); color: var(--text); height: 100%; overflow: hidden; }
.card { position: relative; width: 100%; height: 100%; }
.bg-layer { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; }
.bg-overlay { position: absolute; inset: 0; background: ${overlayGradient}; z-index: 1; }
.logo-layer {
  position: absolute; top: 20px; left: 20px; z-index: 2;
  padding: 6px 12px; border-radius: 999px;
  background: rgba(255,255,255,0.18); backdrop-filter: blur(4px);
  font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--text);
}
.content-layer {
  position: absolute; inset: 0; z-index: 2; box-sizing: border-box;
  padding: 80px 28px 68px; display: flex; flex-direction: column; justify-content: ${justify}; align-items: ${alignItems}; gap: 14px;
  overflow: hidden;
}
.eyebrow, .headline, .body-text { max-width: 84%; text-align: ${align}; }
.eyebrow { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); opacity: 0; animation: rise 0.6s ease forwards; }
.headline { font-size: 28px; font-weight: 800; line-height: 1.35; margin: 0; opacity: 0; animation: rise 0.6s ease 0.1s forwards; }
.body-text { font-size: 15px; line-height: 1.6; opacity: 0; animation: rise 0.6s ease 0.2s forwards; }
@keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
.deco { position: absolute; bottom: 24px; right: 24px; width: 40px; height: 40px; border-radius: 50%; background: var(--accent); opacity: 0.55; z-index: 2; }
  `.trim();
}

function buildJs() {
  return `
(function () {
  var deco = document.querySelector('.deco');
  if (!deco) return;
  var t = 0;
  function tick() {
    t += 0.02;
    deco.style.transform = 'translateY(' + Math.sin(t) * 10 + 'px)';
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
  `.trim();
}

function buildPageAssets({ eyebrow, headline, body, bgDataUri, backgroundPrompt, accentColor, textColor, layout, align, logoText, font }) {
  const justify = { start: 'flex-start', center: 'center', end: 'flex-end' }[layout] || 'center';

  const html = `
    <div class="card">
      <img class="bg-layer" src="${bgDataUri}" alt="" />
      <div class="bg-overlay"></div>
      <div class="logo-layer">${escapeForHtml(logoText)}</div>
      <div class="content-layer">
        <div class="eyebrow">${escapeForHtml(eyebrow)}</div>
        <h1 class="headline">${escapeForHtml(headline)}</h1>
        <p class="body-text">${escapeForHtml(body)}</p>
      </div>
      <div class="deco"></div>
    </div>
  `.trim();

  return {
    html,
    css: buildCss({ accentColor, textColor, font, justify, align }),
    js: buildJs(),
    backgroundPrompt: backgroundPrompt || '',
  };
}

async function generateCardNewsDrafts({ topic, pageCount, mood, strategy, content }) {
  const token = config.get('REPLICATE_API_TOKEN');
  if (!token) throw new Error('Replicate API 토큰이 설정되지 않았습니다.');
  const trimmedContent = (content || '').trim();
  let trimmedTopic = (topic || '').trim();
  if (!trimmedTopic && !trimmedContent) throw new Error('주제 또는 내용을 입력해주세요.');
  if (!trimmedTopic) trimmedTopic = trimmedContent.split(/\r?\n/)[0].slice(0, 30);

  const safePageCount = Math.min(10, Math.max(2, Number(pageCount) || 4));
  const prompt = buildDraftsPrompt({ topic: trimmedTopic, pageCount: safePageCount, mood, strategy, content: trimmedContent });
  const outputText = await callGeminiText(token, prompt, 8192);
  const parsed = extractJson(outputText);
  const specs = (parsed.drafts || []).slice(0, DRAFT_COUNT);
  if (!specs.length) throw new Error('시안을 생성하지 못했습니다.');

  const logoText = trimmedTopic.slice(0, 12);
  const layouts = ['start', 'center', 'end'];
  const aligns = ['left', 'right', 'center'];

  const draftMeta = specs.map((spec) => {
    const accentColor = spec.accentColor || '#ff7a59';
    const textColor = spec.textColor || '#ffffff';
    const specPages = (spec.pages || []).slice(0, safePageCount);
    while (specPages.length < safePageCount) {
      const idx = specPages.length;
      specPages.push({
        eyebrow: spec.title || '',
        headline: trimmedTopic,
        body: '',
        layout: layouts[idx % layouts.length],
        align: aligns[idx % aligns.length],
        backgroundPrompt: `${trimmedTopic}, aesthetic background, no text, no letters`,
      });
    }
    return { spec, accentColor, textColor, specPages };
  });

  // Flatten every (draft, page) pair into one task list so the concurrency cap
  // applies globally, not per-draft (which would still burst past the limit).
  const tasks = [];
  draftMeta.forEach((meta, draftIndex) => {
    meta.specPages.forEach((p, pageIndex) => {
      tasks.push({ meta, draftIndex, p, pageIndex });
    });
  });

  const builtPages = await mapWithConcurrency(tasks, IMAGE_CONCURRENCY, async ({ meta, p, pageIndex }) => {
    const layout = ['start', 'center', 'end'].includes(p.layout) ? p.layout : layouts[pageIndex % layouts.length];
    const align = ['left', 'center', 'right'].includes(p.align) ? p.align : aligns[pageIndex % aligns.length];
    const backgroundPrompt = p.backgroundPrompt || `${trimmedTopic}, aesthetic background, no text, no letters`;

    const imageUrl = await callNanoBananaPro(token, backgroundPrompt);
    const bgDataUri = await urlToDataUri(imageUrl);

    return buildPageAssets({
      eyebrow: p.eyebrow || meta.spec.title || '',
      headline: p.headline || trimmedTopic,
      body: p.body || '',
      bgDataUri,
      backgroundPrompt,
      accentColor: meta.accentColor,
      textColor: meta.textColor,
      layout,
      align,
      logoText,
      font: DEFAULT_FONT,
    });
  });

  const drafts = draftMeta.map((meta, i) => {
    const pages = builtPages.filter((_, taskIndex) => tasks[taskIndex].draftIndex === i);
    return {
      id: `draft-${Date.now()}-${i}`,
      title: meta.spec.title || `시안 ${i + 1}`,
      accentColor: meta.accentColor,
      textColor: meta.textColor,
      font: DEFAULT_FONT,
      pages,
    };
  });

  return { drafts };
}

function buildSinglePagePrompt({ topic, mood, pageCount, pageIndex, strategy, siblingHeadlines }) {
  const moodGuide = MOOD_GUIDES[mood] || MOOD_GUIDES.info;
  const role =
    pageIndex === 0
      ? '표지 — 강한 후킹 문구와 눈에 띄는 배경'
      : pageIndex === pageCount - 1
        ? '마무리 또는 CTA'
        : '본문';
  const hasStrategy = strategy && (strategy.hook || strategy.composition || strategy.tone || strategy.color);
  const strategyBlock = hasStrategy
    ? `참고할 전략(가능한 반영):
- 후킹: ${strategy.hook || '(없음)'}
- 구성: ${strategy.composition || '(없음)'}
- 말투: ${strategy.tone || '(없음)'}
- 색: ${strategy.color || '(없음)'}`
    : '';
  const siblings = (siblingHeadlines || []).map((h) => (h || '').trim()).filter(Boolean);
  const avoidBlock = siblings.length
    ? `이미 다른 페이지에서 쓰인 제목들입니다. 이것들과 겹치거나 비슷하지 않게, 새로운 내용으로 만드세요:
${siblings.map((h) => `- ${h}`).join('\n')}`
    : '';

  return `당신은 인스타그램 카드뉴스 아트디렉터입니다. 아래 카드뉴스에서 전체 ${pageCount}장 중 ${pageIndex + 1}번째 페이지 "한 장만" 새로 디자인합니다. 나머지 페이지는 그대로 유지되니, 전체 톤과는 어울리되 이 페이지는 지금까지와 다른 신선한 문구·레이아웃·배경으로 만들어주세요.

주제: ${topic}
분위기: ${moodGuide}
이 페이지 역할: ${role}
${avoidBlock}

${strategyBlock}

색상은 이미 정해져 있어 시스템이 그대로 적용하니, 당신은 문구·레이아웃·배경 프롬프트만 새로 설계하세요.

다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요:
{"eyebrow": string(3~10자), "headline": string(큰 제목), "body": string(본문 1~2문장), "layout": "start"|"center"|"end", "align": "left"|"center"|"right", "backgroundPrompt": string(이 페이지 배경용 영어 이미지 프롬프트, 글자/텍스트 없이 배경 요소만, 세로 4:5 카드뉴스에 어울리게)}`;
}

// Regenerates a single page of a draft in place: Gemini re-plans just that page's copy and
// layout (kept distinct from the sibling pages), then nano banana pro paints a fresh
// background — every other page is untouched. Reuses the draft's existing accent/text/font
// so the new page still matches the set.
async function regenerateCardPage({
  topic,
  mood,
  strategy,
  pageCount,
  pageIndex,
  accentColor,
  textColor,
  font,
  logoText,
  siblingHeadlines,
}) {
  const token = config.get('REPLICATE_API_TOKEN');
  if (!token) throw new Error('Replicate API 토큰이 설정되지 않았습니다.');

  const safeTopic = (topic || '').trim() || '카드뉴스';
  const safeCount = Math.min(10, Math.max(1, Number(pageCount) || 1));
  const idx = Math.min(safeCount - 1, Math.max(0, Number(pageIndex) || 0));

  const prompt = buildSinglePagePrompt({ topic: safeTopic, mood, pageCount: safeCount, pageIndex: idx, strategy, siblingHeadlines });
  const outputText = await callGeminiText(token, prompt, 2048);
  const parsed = extractJson(outputText);

  const layouts = ['start', 'center', 'end'];
  const aligns = ['left', 'right', 'center'];
  const layout = layouts.includes(parsed.layout) ? parsed.layout : layouts[idx % layouts.length];
  const align = aligns.includes(parsed.align) ? parsed.align : aligns[idx % aligns.length];
  const backgroundPrompt = (parsed.backgroundPrompt || `${safeTopic}, aesthetic background, no text, no letters`).trim();

  const imageUrl = await callNanoBananaPro(token, backgroundPrompt);
  const bgDataUri = await urlToDataUri(imageUrl);

  const page = buildPageAssets({
    eyebrow: parsed.eyebrow || '',
    headline: parsed.headline || safeTopic,
    body: parsed.body || '',
    bgDataUri,
    backgroundPrompt,
    accentColor: accentColor || '#ff7a59',
    textColor: textColor || '#ffffff',
    layout,
    align,
    logoText: (logoText || safeTopic).slice(0, 12),
    font: font || DEFAULT_FONT,
  });

  return { page };
}

async function regenerateBackground({ prompt }) {
  const token = config.get('REPLICATE_API_TOKEN');
  if (!token) throw new Error('Replicate API 토큰이 설정되지 않았습니다.');
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) throw new Error('배경 프롬프트가 없습니다.');

  const imageUrl = await callNanoBananaPro(token, trimmedPrompt);
  return urlToDataUri(imageUrl);
}

const BG_PLACEHOLDER = 'BG_IMAGE_PLACEHOLDER';

async function editCardPage({ html, css, js, instruction, backgroundPrompt }) {
  const token = config.get('REPLICATE_API_TOKEN');
  if (!token) throw new Error('Replicate API 토큰이 설정되지 않았습니다.');
  const trimmedInstruction = (instruction || '').trim();
  if (!trimmedInstruction) throw new Error('수정 요청 내용을 입력해주세요.');

  const bgMatch = /<img class="bg-layer" src="([^"]*)"/.exec(html);
  const originalBgSrc = bgMatch ? bgMatch[1] : null;
  const htmlForModel = originalBgSrc ? html.replace(originalBgSrc, BG_PLACEHOLDER) : html;

  const prompt = buildEditPrompt({ html: htmlForModel, css, js, instruction: trimmedInstruction, backgroundPrompt });
  const outputText = await callGeminiText(token, prompt, 4096);
  const parsed = extractJson(outputText);
  if (!parsed.html || !parsed.css) throw new Error('수정된 코드를 받지 못했습니다.');

  let resultHtml = parsed.html;
  let resultBackgroundPrompt = backgroundPrompt || '';
  let backgroundChanged = false;
  let bgDataUri = null;

  const newBackgroundPrompt = typeof parsed.newBackgroundPrompt === 'string' ? parsed.newBackgroundPrompt.trim() : '';
  if (newBackgroundPrompt) {
    const imageUrl = await callNanoBananaPro(token, newBackgroundPrompt);
    bgDataUri = await urlToDataUri(imageUrl);
    resultHtml = resultHtml.includes(BG_PLACEHOLDER)
      ? resultHtml.replace(BG_PLACEHOLDER, bgDataUri)
      : resultHtml.replace(/<img class="bg-layer" src="[^"]*"/, `<img class="bg-layer" src="${bgDataUri}"`);
    resultBackgroundPrompt = newBackgroundPrompt;
    backgroundChanged = true;
  } else if (originalBgSrc) {
    resultHtml = resultHtml.includes(BG_PLACEHOLDER) ? resultHtml.replace(BG_PLACEHOLDER, originalBgSrc) : resultHtml;
  }

  return {
    html: resultHtml,
    css: parsed.css,
    js: typeof parsed.js === 'string' ? parsed.js : js,
    backgroundPrompt: resultBackgroundPrompt,
    backgroundChanged,
    bgDataUri,
  };
}

module.exports = { generateCardNewsDrafts, regenerateCardPage, regenerateBackground, editCardPage };
