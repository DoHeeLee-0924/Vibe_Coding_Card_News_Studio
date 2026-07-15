# 카드뉴스 스튜디오 (Card News Studio)

인스타그램의 인기 카드뉴스를 **모아보고(탐색) → 분석하고(분석) → AI로 직접 만드는(창작)** 올인원 데스크톱 앱입니다.
서버·회원가입·구독료 없이 **내 PC에서 통째로 실행되는 로컬 Windows 앱**(Electron 기반)입니다.

> 상세 기술 문서는 [`studio/PROJECT.md`](studio/PROJECT.md)를 참고하세요.

---

## 주요 기능

| 단계 | 설명 |
|---|---|
| **탐색** | 인스타그램에 로그인해 해시태그·계정·URL로 인기 카드뉴스를 검색하고, 게시물 원본 이미지를 그대로 내려받아 보관함에 저장 |
| **분석** | 저장한 카드뉴스를 AI(Gemini)가 **후킹·구성·말투·색·해시태그** 5개 축으로 점수와 근거를 들어 분석하고, 그 전략을 재사용 가능한 데이터로 저장 |
| **창작** | 저장한 전략을 기본값으로 삼아, AI가 배경 사진(nano banana pro)까지 그려주는 완성형 카드뉴스 시안 3개를 생성 → 팔레트·글꼴·자연어 수정으로 다듬기 |

---

## 기술 스택

- **데스크톱 셸**: Electron 33 (main / preload / renderer 3계층)
- **렌더러**: 순수 HTML/CSS/바닐라 JS (프레임워크·번들러 없음)
- **AI**: Google Gemini 3 Flash(텍스트) + nano banana pro(이미지) — 모두 **Replicate API** 경유
- **저장**: 로컬 파일시스템(`~/Downloads/CardNewsStudio/`) + `localStorage`

---

## 설치 및 실행

### 사전 준비

1. **Node.js** 설치 (권장: v20 이상 — 개발은 v24에서 확인됨)
2. **Replicate API 토큰** 발급 → https://replicate.com/account/api-tokens

### API 토큰 설정 (필수)

`studio/.env` 파일을 만들고 아래 한 줄을 넣습니다. (이 파일은 git에 커밋되지 않습니다.)

```
REPLICATE_API_TOKEN=여기에_본인_토큰
```

### 실행

가장 쉬운 방법 — 프로젝트 루트의 **`run.bat` 더블클릭**
(최초 1회 `npm install` 자동 실행 후 앱이 뜹니다.)

또는 터미널에서:

```powershell
cd studio
npm install   # 최초 1회
npm start      # electron . 실행
```

### 배포용 실행파일(.exe) 만들기 (선택)

```powershell
cd studio
npm run dist   # dist/CardNewsStudio-1.0.0-portable.exe 생성
```

---

## ⚠️ 주의사항

### 1. 비용 — AI 생성은 실제 유료 API 호출입니다
- "생성" 1회 클릭마다 Gemini 1회 + nano banana pro **최대 9~30회**(페이지 수 × 시안 3개) 호출이 발생합니다.
- **페이지 수를 늘릴수록 시간과 Replicate 크레딧 소모가 커집니다.** 테스트 시 페이지 수를 적게 두는 것을 권장합니다.

### 2. 보안 — API 토큰을 절대 공개 저장소에 올리지 마세요
- 토큰은 오직 `studio/.env`에만 존재하며 `.gitignore`가 커밋에서 제외합니다.
- `.env` 파일을 강제로 추가하거나 토큰을 소스 코드에 하드코딩하지 마세요.
- 토큰이 유출됐다면 즉시 Replicate에서 재발급(revoke)하세요.

### 3. 인스타그램 스크래핑은 비공식 방식입니다
- 로그인 기반 실 세션으로 데이터를 수집하므로, **본인 계정으로 책임 하에 사용**하세요.
- 과도한 요청은 계정 제한을 유발할 수 있습니다.
- 인스타그램의 페이지/응답 구조가 바뀌면 검색·다운로드가 동작하지 않을 수 있으며, 이 경우 코드 수정이 필요합니다.

### 4. 개인정보·저작권
- 내려받은 이미지는 원저작자의 콘텐츠입니다. **벤치마킹·분석 용도로만** 사용하고, 무단 재배포에 유의하세요.
- 인스타그램 로그인 세션, 다운로드 이미지, 분석 결과는 모두 **내 PC 밖으로 나가지 않습니다**(AI 호출에 필요한 이미지/텍스트만 Replicate로 전송).

### 5. 플랫폼
- **Windows 전용**으로 작성·검증되었습니다(`run.bat`, portable exe 등). macOS/Linux는 별도 검증이 필요합니다.

---

## 프로젝트 구조

```
Vibe_Coding_Card_News_Studio/
├── studio/              # ★ 실제 앱 (Electron) — 여기가 본체
│   ├── main.js           # 메인 프로세스 (창 생성, IPC)
│   ├── preload.js         # 렌더러에 window.api 노출
│   ├── ig.js             # 인스타그램 로그인/검색/다운로드
│   ├── analyzer.js        # 카드뉴스 분석 (Gemini)
│   ├── creator.js         # AI 카드뉴스 생성
│   ├── config.js          # .env 로더
│   ├── .env              # API 토큰 (git 제외)
│   └── renderer/          # UI (index.html / renderer.js / styles.css)
├── run.bat              # 실행기
├── client/, server/      # (사용 안 함 — 비어 있는 스캐폴딩)
└── README.md
```

> `client/`, `server/` 폴더와 루트 `package.json`의 workspaces 설정은 초기 스캐폴딩 잔재로, 현재 실행에는 사용되지 않습니다. 앱 본체는 전부 `studio/`에 있습니다.

---

## 라이선스 / 용도

개인 학습·실습용 프로젝트입니다. AI 모델·인스타그램 데이터 사용 시 각 서비스의 약관을 준수하세요.
