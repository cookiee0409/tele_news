# 텔레그램 뉴스 다이제스트 + 홈페이지 📰

매일 오전 8시·저녁 7시(KST)에 4개 카테고리(종합/경제/AI·반도체/크립토) 뉴스를 Claude AI가 요약해서:

- 📲 **텔레그램**으로 발송
- 🌐 **GitHub Pages 홈페이지**에 자동 게시 (아카이브 포함)

PC를 켜둘 필요가 전혀 없고, 전부 **무료**입니다.

---

## 🏗️ 어떻게 동작하나요?

```
GitHub Actions (무료 cron)
   ↓ 하루 2회 자동 실행
Node.js 스크립트
   ↓ RSS 수집 → Claude 요약 → 중복 제거
   ├─→ 텔레그램 봇 API → 텔레그램 메시지
   └─→ docs/data/digests.json (자동 커밋)
              ↓
        GitHub Pages → 홈페이지 자동 갱신
```

---

## 1️⃣ 사전 준비 (계정/키 발급)

### A. 텔레그램 봇 토큰
1. 텔레그램에서 **@BotFather** 검색 → 대화 시작
2. `/newbot` → 안내에 따라 봇 이름 입력
3. **봇 토큰** 복사 (형식: `123456789:ABC...`)
4. 본인이 만든 봇과 1:1 대화방을 시작 (검색 → "Start" 버튼)

### B. 텔레그램 Chat ID
1. 봇과 대화방에서 아무 메시지나 보내기 (예: `hi`)
2. 브라우저에서 다음 주소 열기:
   `https://api.telegram.org/bot<봇토큰>/getUpdates`
   (`<봇토큰>` 자리에 실제 토큰 붙여넣기)
3. 결과에서 `"chat":{"id": 123456789, ...}` 형태의 숫자가 **Chat ID**

### C. Anthropic API 키
1. [console.anthropic.com](https://console.anthropic.com) 가입
2. **Settings → API Keys → Create Key**
3. 키 복사 (`sk-ant-...`)
4. 결제 수단 등록 필요. 비용은 하루 약 ₩300~500 수준 (Sonnet 기준)

### D. GitHub 계정
[github.com](https://github.com) 가입 (이미 있으면 스킵)

---

## 2️⃣ GitHub 저장소 만들기

### 2-1. 새 저장소 생성
1. GitHub 우측 상단 **+** → **New repository**
2. Repository name: 예) `news-digest`
3. **Public**으로 설정 (GitHub Pages 무료 사용을 위해)
4. **Create repository**

### 2-2. 코드 업로드
**가장 쉬운 방법: 웹에서 드래그 앤 드롭**
1. 만든 저장소에서 **Add file → Upload files**
2. 이 폴더의 **모든 파일/폴더**를 드래그 (`.github` 폴더 포함, 숨김파일 안 보이면 Finder/탐색기에서 보이게 설정)
3. **Commit changes**

**또는 git 명령어 사용:**
```bash
cd telegram-news-bot
git init
git add .
git commit -m "initial commit"
git branch -M main
git remote add origin https://github.com/본인아이디/news-digest.git
git push -u origin main
```

---

## 3️⃣ GitHub Secrets 등록 (토큰/키 보관)

저장소 페이지에서:

1. **Settings** 탭 클릭
2. 좌측 메뉴 **Secrets and variables → Actions**
3. **New repository secret** 클릭, 다음 3개를 각각 등록:

| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | 1️⃣-A에서 받은 봇 토큰 |
| `TELEGRAM_CHAT_ID` | 1️⃣-B에서 확인한 Chat ID (숫자) |
| `ANTHROPIC_API_KEY` | 1️⃣-C에서 받은 API 키 |

> 한 번 저장하면 다시 볼 수 없으므로 정확히 입력하세요. 잘못 넣었으면 삭제 후 다시 등록.

---

## 4️⃣ GitHub Actions 권한 설정

1. **Settings → Actions → General** 이동
2. 페이지 하단 **Workflow permissions** 섹션
3. **Read and write permissions** 선택
4. **Save**

이걸 안 하면 봇이 다이제스트를 저장소에 커밋할 수 없어요.

---

## 5️⃣ GitHub Pages 활성화 (홈페이지)

1. **Settings → Pages** 이동
2. **Source**: `Deploy from a branch`
3. **Branch**: `main` 선택, 폴더는 `/docs` 선택
4. **Save**

1~2분 후 페이지 상단에 홈페이지 주소가 나타납니다:
`https://본인아이디.github.io/news-digest/`

---

## 6️⃣ 첫 실행 테스트

1. 저장소 **Actions** 탭으로 이동
2. 좌측에서 **News Digest** 워크플로우 클릭
3. 우측 **Run workflow** 버튼 → **Run workflow**
4. 1~3분 후 실행이 완료되면:
   - ✅ 텔레그램으로 다이제스트 메시지 도착
   - ✅ 저장소에 새 커밋 생김 (`chore: update digest...`)
   - ✅ 홈페이지(`https://...github.io/news-digest/`) 새로고침하면 뉴스 표시

> 첫 GitHub Pages 배포에는 1~5분 정도 걸릴 수 있습니다.

---

## 7️⃣ 자동 실행 확인

이제부터는 **매일 오전 8시·저녁 7시(KST)** 에 자동 실행됩니다. 별도 작업 불필요!

---

## 🎨 커스터마이징

### 발송 시간 변경
`.github/workflows/digest.yml`에서 cron 수정 (UTC 기준):

```yaml
- cron: "0 23 * * *"   # 23:00 UTC = 다음날 08:00 KST
- cron: "0 10 * * *"   # 10:00 UTC = 19:00 KST
```

### 카테고리 / RSS 소스 변경
`scripts/run-digest.mjs`의 `RSS_SOURCES` 객체 수정.

### 텔레그램 채널 추가
`scripts/run-digest.mjs`의 `TELEGRAM_CHANNELS` 배열에 공개 채널명 추가:
```js
const TELEGRAM_CHANNELS = [
  "@coindeskkorea",
  "@aisecond_news",
];
```
> 비공개 채널은 별도 인증이 필요해 지원 안 됩니다.

### 모델 변경 (비용 절약)
`scripts/run-digest.mjs`:
```js
const CLAUDE_MODEL = "claude-haiku-4-5-20251001"; // 1/5 비용
// const CLAUDE_MODEL = "claude-sonnet-4-6";       // 기본 (균형)
// const CLAUDE_MODEL = "claude-opus-4-7";         // 최고 품질
```

### 홈페이지 디자인
- `docs/style.css` - 색상, 폰트, 레이아웃
- `docs/index.html` - 구조, 텍스트
- `docs/app.js` - 동작 (테마, 아카이브 등)

CSS 변수만 바꿔도 전체 분위기를 쉽게 바꿀 수 있습니다.

---

## 🔧 문제 해결

| 증상 | 원인/해결 |
|---|---|
| Actions 실행 후 빨간 X | Actions 탭에서 실패한 실행 클릭 → 로그 확인. 보통 Secrets 오타 또는 권한 미설정 |
| 텔레그램 메시지 안 옴 | `TELEGRAM_CHAT_ID`가 숫자인지 확인 (앞에 `-` 붙는 그룹 ID도 OK). 봇과 1:1 대화를 한 번 시작했는지 확인 |
| 홈페이지 404 | Pages 설정에서 `/docs` 폴더 선택했는지 확인. 첫 배포에 5분 정도 걸림 |
| 홈페이지가 옛날 데이터 표시 | 브라우저 강력 새로고침 (Cmd/Ctrl + Shift + R) |
| Claude API 오류 | console.anthropic.com에서 결제 수단 등록 + 잔액 확인 |
| Actions가 커밋 못 함 | 4️⃣ 단계 (Read and write permissions) 다시 확인 |

---

## 💰 예상 비용

- **GitHub Actions**: 공개 저장소는 **무제한 무료**
- **GitHub Pages**: 무료
- **Anthropic API** (Sonnet): 1회 다이제스트 약 ₩150~250 → **월 약 ₩10,000**
- Haiku 모델로 바꾸면 **월 약 ₩2,000**

---

## 🧪 로컬 테스트 (선택)

코드 수정 후 푸시 전에 로컬에서 한 번 돌려보고 싶다면:

```bash
# 1. Node.js 20 이상 설치 (https://nodejs.org)
# 2. 의존성 설치
npm install

# 3. 환경변수 설정
cp .env.example .env
# .env 파일에 토큰들 채우기

# 4. 실행
set -a && source .env && set +a   # macOS/Linux
npm run digest

# 윈도우 PowerShell의 경우:
# $env:TELEGRAM_BOT_TOKEN="..."; $env:TELEGRAM_CHAT_ID="..."; $env:ANTHROPIC_API_KEY="..."
# npm run digest
```

`docs/data/digests.json`이 갱신되고 텔레그램 메시지가 오면 정상.
홈페이지는 `cd docs && python3 -m http.server 8000` 후 `localhost:8000`에서 확인 가능.

---

## 📁 파일 구조

```
telegram-news-bot/
├── .github/workflows/digest.yml   ← cron 스케줄
├── scripts/run-digest.mjs         ← 메인 봇 로직
├── docs/                          ← GitHub Pages 루트
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   └── data/digests.json          ← 자동 갱신되는 데이터
├── package.json
├── .env.example
├── .gitignore
└── README.md (이 파일)
```
