const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('./config.js');

const REPLICATE_MODEL = 'google/gemini-3-flash';
// Gemini/Replicate rejects requests with more than 10 images, so we split long card
// news sets into small batches, have the model take notes on each, then synthesize
// one final report from all the notes.
const BATCH_SIZE = 4;

const EXT_CONTENT_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

async function imageToDataUri(source) {
  let buffer;
  let contentType = 'image/jpeg';

  if (/^https?:\/\//i.test(source)) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`이미지를 불러오지 못했습니다 (${res.status})`);
    contentType = res.headers.get('content-type') || contentType;
    buffer = Buffer.from(await res.arrayBuffer());
  } else {
    const filePath = source.startsWith('file://')
      ? decodeURIComponent(source.replace(/^file:\/\/\//, '').replace(/^file:\/\//, ''))
      : source;
    contentType = EXT_CONTENT_TYPES[path.extname(filePath).toLowerCase()] || contentType;
    buffer = await fs.readFile(filePath);
  }

  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

function chunk(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) chunks.push(array.slice(i, i + size));
  return chunks;
}

function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const raw = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(raw);
  } catch (err) {
    const looksTruncated = !raw.trim().endsWith('}');
    throw new Error(
      looksTruncated
        ? `분석 응답이 중간에 잘렸습니다 (출력 토큰 한도 초과 가능성). ${err.message}`
        : `분석 응답을 해석하지 못했습니다: ${err.message}`
    );
  }
}

async function callGemini(token, prompt, images, maxOutputTokens = 4096) {
  const res = await fetch(`https://api.replicate.com/v1/models/${REPLICATE_MODEL}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    },
    body: JSON.stringify({
      input: {
        prompt,
        images,
        temperature: 0.4,
        thinking_level: 'low',
        max_output_tokens: maxOutputTokens,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`분석 요청이 실패했습니다 (${res.status}) ${text.slice(0, 200)}`);
  }

  let prediction = await res.json();

  let attempts = 0;
  while (!['succeeded', 'failed', 'canceled'].includes(prediction.status) && attempts < 30) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const pollRes = await fetch(prediction.urls.get, { headers: { Authorization: `Bearer ${token}` } });
    prediction = await pollRes.json();
    attempts += 1;
  }

  if (prediction.status !== 'succeeded') {
    throw new Error(`분석에 실패했습니다: ${prediction.error || prediction.status}`);
  }

  return Array.isArray(prediction.output) ? prediction.output.join('') : String(prediction.output || '');
}

const OVERALL_SCHEMA = `{
  "overallScore": number,
  "executiveSummary": string,
  "targetAudience": string,
  "competitiveEdge": string,
  "categories": [
    {"key": "hook", "label": "후킹", "score": number, "reason": string},
    {"key": "composition", "label": "구성", "score": number, "reason": string},
    {"key": "tone", "label": "말투", "score": number, "reason": string},
    {"key": "color", "label": "색", "score": number, "reason": string},
    {"key": "hashtag", "label": "해시태그", "score": number, "reason": string}
  ],
  "strengths": [{"title": string, "detail": string}],
  "weaknesses": [{"title": string, "detail": string}],
  "actionPlan": [{"title": string, "detail": string}]
}`;

const OVERALL_INSTRUCTIONS = `전문 콘텐츠 컨설팅펌이 클라이언트에게 제출하는 정식 리포트 수준으로, 구체적 근거를 들어 깊이 있게 분석해주세요. 일반론이 아니라 이 게시물에서 실제로 보이는 텍스트 문구, 색상, 배치를 근거로 제시하세요.

다음 5가지 항목을 각각 0~100점으로 평가하고, 각 항목마다 근거를 2~3문장으로 상세히 작성하세요 (이미지에서 실제로 관찰되는 구체적 요소를 인용하며 설명):
- hook (후킹): 첫 장에서 시선을 끄는 힘 — 문구, 숫자, 비주얼 요소 등 구체적 근거 포함
- composition (구성): 정보 전달 순서와 슬라이드 레이아웃 구성 — 정보 위계, 여백, 시선 흐름
- tone (말투): 문체와 어조의 매력 — 타겟 독자에게 맞는지, 신뢰도와 친근감의 균형
- color (색): 색감과 톤의 조화 — 브랜드 일관성, 대비, 강조 색 활용
- hashtag (해시태그): 노출/도달에 유리한 해시태그 활용 — 검색 노출 가능성, 니치 타겟팅 여부

그리고 다음도 함께 작성하세요:
- overallScore: 5개 항목을 종합한 점수(0~100)
- executiveSummary: 경영진 보고용 총평 3~4문장 (이 콘텐츠가 왜 성과를 내는지 핵심 논리를 요약)
- targetAudience: 이 콘텐츠가 실제로 소구하는 타겟 오디언스 분석 2~3문장 (연령대, 관심사, 상황 등 구체적으로)
- competitiveEdge: 유사 카테고리의 다른 카드뉴스 대비 이 게시물만의 차별점 2~3문장
- strengths: 잘한 점 3~4개, 각각 {"title": 5~10자 소제목, "detail": 구체적 설명 1~2문장}
- weaknesses: 아쉬운 점 2~3개, 각각 {"title": 5~10자 소제목, "detail": 구체적 설명과 왜 문제인지 1~2문장}
- actionPlan: 다른 카드뉴스 제작 시 바로 적용할 수 있는 실행 전략 3~5개, 각각 {"title": 5~10자 액션명, "detail": 구체적 실행 방법 1~2문장}`;

const PER_PAGE_INSTRUCTIONS = `각 장의 comment는 전문 포토그래퍼 겸 콘텐츠 디자이너의 관점에서, 다음 기술적 요소를 실제로 보이는 내용에 근거해 구체적으로 짚어 2~4문장으로 작성하세요:
- 촬영 구도와 카메라 앵글 (예: 로우앵글, 탑뷰, 클로즈업, 대각선 구도 등)
- 피사체(음식/제품/인물 등)가 프레임에서 차지하는 비율과 크롭 방식
- 색감과 톤 보정, 대비·채도 활용
- 텍스트 크기와 가독성, 폰트/굵기 활용
- 시선을 끄는 강조 기법 (화살표, 원·박스 강조, 여백, 대비 등)
일반론이 아니라 이 장에서 실제로 관찰되는 요소를 근거로 드세요.`;

function captionBlockFor(caption) {
  return caption
    ? `게시물 캡션(해시태그 포함):\n${caption}`
    : '게시물 캡션 정보는 제공되지 않았습니다. 해시태그 항목은 점수를 null로, 이유에 "캡션 정보 없음"이라고 적어주세요.';
}

// ≤ BATCH_SIZE images: one call gives both the overall report and a per-page
// breakdown (index 1..N matches the attached image order) in a single response.
function buildSinglePassPrompt(caption, slideCount) {
  return `당신은 소셜미디어 콘텐츠 전문가입니다. 첨부된 인스타그램 카드뉴스 이미지(총 ${slideCount}장, 순서대로 첨부됨)를 보고 이 게시물이 왜 인기 있는지 분석해주세요.

${captionBlockFor(caption)}

${OVERALL_INSTRUCTIONS}

추가로 각 장(페이지)별 개별 평가도 해주세요. 장 번호는 첨부된 이미지 순서(1부터 시작)와 같습니다.
- perPage: 각 장마다 {"index": number, "score": number(0~100), "comment": string} 형식의 배열, 총 ${slideCount}개

${PER_PAGE_INSTRUCTIONS}

다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요 (아래 예시에 "perPage" 필드를 추가하세요):
${OVERALL_SCHEMA.replace(/}\s*$/, ',\n  "perPage": [{"index": number, "score": number, "comment": string}]\n}')}`;
}

// A batch (≤ BATCH_SIZE images) that's part of a longer post. Returns per-page
// evaluations for just this batch's images (globally indexed) plus a free-text
// "notes" block used later to synthesize the overall report.
function buildBatchPrompt(caption, batchIndex, totalBatches, startIndex, batchSize, totalSlides) {
  const endIndex = startIndex + batchSize - 1;
  return `당신은 소셜미디어 콘텐츠 전문가입니다. 지금 첨부된 이미지는 총 ${totalSlides}장짜리 인스타그램 카드뉴스 중 ${batchIndex}/${totalBatches}번째 묶음(전체 기준 ${startIndex}~${endIndex}번 장, ${batchSize}장)입니다. 아직 게시물 전체를 다 보지 못한 상태입니다.

${caption ? `참고로 게시물 전체 캡션(해시태그 포함):\n${caption}` : ''}

1) 이 묶음에 포함된 각 장에 대해 개별 평가를 해주세요. index는 전체 게시물 기준 번호(${startIndex}부터 ${endIndex}까지)를 사용하세요.

${PER_PAGE_INSTRUCTIONS}

2) 이 묶음 전체에서 관찰되는 내용을 후킹/구성/말투/색/기타 관점에서 짧게 메모해주세요 (점수 매기지 말고 관찰한 사실만).

다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요:
{
  "perPage": [{"index": number, "score": number(0~100), "comment": string}],
  "notes": string(후킹/구성/말투/색/기타를 줄바꿈으로 구분한 한국어 메모)
}`;
}

function buildSynthesisPrompt(caption, totalSlides, batchNotes) {
  const notesBlock = batchNotes
    .map((note, i) => `--- 묶음 ${i + 1}/${batchNotes.length} 관찰 메모 ---\n${note}`)
    .join('\n\n');

  return `당신은 소셜미디어 콘텐츠 전문가입니다. 아래는 총 ${totalSlides}장짜리 인스타그램 카드뉴스를 여러 묶음으로 나누어 관찰한 메모입니다. 이 메모들을 종합해서 게시물 전체에 대한 최종 분석을 작성하세요.

${captionBlockFor(caption)}

[관찰 메모]
${notesBlock}

${OVERALL_INSTRUCTIONS}

다른 설명 없이 반드시 아래 JSON 형식으로만 응답하세요:
${OVERALL_SCHEMA}`;
}

// Derived from the score rather than asked of the model, so the grade and the
// number can never contradict each other.
function scoreToGrade(score) {
  if (score >= 95) return 'S';
  if (score >= 90) return 'A+';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B+';
  if (score >= 60) return 'B';
  if (score >= 50) return 'C+';
  return 'C';
}

async function analyzeCardNews(imageSources, caption) {
  const token = config.get('REPLICATE_API_TOKEN');
  if (!token) {
    throw new Error('Replicate API 토큰이 설정되지 않았습니다.');
  }
  if (!imageSources?.length) {
    throw new Error('분석할 이미지가 없습니다.');
  }

  const images = await Promise.all(imageSources.map(imageToDataUri));

  let report;
  if (images.length <= BATCH_SIZE) {
    const prompt = buildSinglePassPrompt(caption, images.length);
    const outputText = await callGemini(token, prompt, images, 6144);
    report = extractJson(outputText);
  } else {
    const batches = chunk(images, BATCH_SIZE);
    const batchNotes = [];
    const perPage = [];
    let startIndex = 1;

    for (let i = 0; i < batches.length; i++) {
      const prompt = buildBatchPrompt(caption, i + 1, batches.length, startIndex, batches[i].length, images.length);
      const outputText = await callGemini(token, prompt, batches[i], 3072);
      const parsed = extractJson(outputText);
      perPage.push(...(parsed.perPage || []));
      batchNotes.push(parsed.notes || '');
      startIndex += batches[i].length;
    }

    const synthesisPrompt = buildSynthesisPrompt(caption, images.length, batchNotes);
    const outputText = await callGemini(token, synthesisPrompt, [], 4608);
    const overall = extractJson(outputText);
    report = { ...overall, perPage };
  }

  report.grade = scoreToGrade(Number(report.overallScore) || 0);
  return report;
}

module.exports = { analyzeCardNews };
