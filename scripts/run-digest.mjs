/**
 * 텔레그램 뉴스 다이제스트 - GitHub Actions에서 실행되는 메인 스크립트
 *
 * 동작:
 *  1. 카테고리별 RSS 수집 + 공개 텔레그램 채널 스크래핑
 *  2. 1차 중복 제거 (제목 지문 기반) + 시간 필터
 *  3. Claude AI로 의미 기반 중복 제거 + 고품질 요약
 *  4. 텔레그램 봇 API로 발송
 *  5. docs/data/digests.json 에 누적 저장 (홈페이지가 읽음)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Parser from "rss-parser";
import * as cheerio from "cheerio";
import Anthropic from "@anthropic-ai/sdk";

// ============================================================
// 설정 (자유롭게 수정 가능)
// ============================================================
const RSS_SOURCES = {
  "종합/주요 뉴스": [
    "https://www.yonhapnewstv.co.kr/category/news/headline/feed/",
    "https://rss.hankyung.com/feed/headline.xml",
    "https://www.chosun.com/arc/outboundfeeds/rss/category/national/?outputType=xml",
  ],
  "경제/증시": [
    "https://rss.hankyung.com/feed/economy.xml",
    "https://rss.hankyung.com/feed/finance.xml",
    "https://www.mk.co.kr/rss/30100041/",
    "https://www.mk.co.kr/rss/50200011/",
  ],
  "AI/반도체": [
    "https://www.etnews.com/rss/section.xml?sec_id=02",
    "https://www.zdnet.co.kr/rss/allArticle.xml",
    "https://rss.hankyung.com/feed/it.xml",
  ],
  "크립토": [
    "https://www.coindeskkorea.com/rss/allArticle.xml",
    "https://www.tokenpost.kr/rss/allArticle.xml",
    "https://www.blockmedia.co.kr/feed",
  ],
};

// 모니터링할 공개 텔레그램 채널 (예: "@coindeskkorea")
// 주의: 공개 채널만 가능. 비워두면 RSS만 사용.
const TELEGRAM_CHANNELS = [
  // "@coindeskkorea",
];

const LOOKBACK_HOURS = 12; // 최근 N시간 이내 기사만
const MAX_ARTICLES_PER_CATEGORY = 20; // 카테고리당 Claude에 보낼 최대 기사 수
const CLAUDE_MODEL = "claude-sonnet-4-6"; // 또는 "claude-haiku-4-5-20251001" (저렴)
const KEEP_DIGESTS = 60; // JSON에 보관할 다이제스트 최대 개수

// ============================================================
// 환경 변수
// ============================================================
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "";

// ============================================================
// 경로
// ============================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIGESTS_FILE = path.join(ROOT, "docs", "data", "digests.json");

// ============================================================
// 유틸
// ============================================================
const log = (...args) => console.log(`[${new Date().toISOString()}]`, ...args);

function fingerprint(title) {
  // 제목에서 한글/영문/숫자만 남기고 소문자화 (중복 검사용)
  return (title || "")
    .toLowerCase()
    .replace(/[^\w가-힣ㄱ-ㅎㅏ-ㅣ]/g, "")
    .trim();
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; NewsBot/1.0)",
        Accept: "text/html,application/xml,application/rss+xml,*/*",
        ...(options.headers || {}),
      },
    });
    return response;
  } finally {
    clearTimeout(id);
  }
}

// ============================================================
// RSS 수집
// ============================================================
const rssParser = new Parser({
  timeout: 20000,
  headers: { "User-Agent": "Mozilla/5.0 (compatible; NewsBot/1.0)" },
});

async function fetchRss(url) {
  try {
    // fetch로 먼저 받아서 rss-parser에 전달 (리다이렉트/인코딩 안정성↑)
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const feed = await rssParser.parseString(xml);

    const articles = (feed.items || []).slice(0, 25).map((item) => {
      const title = (item.title || "").trim();
      const link = (item.link || "").trim();
      const rawSummary = item.contentSnippet || item.summary || item.content || "";
      const summary = String(rawSummary).replace(/\s+/g, " ").trim().slice(0, 500);
      let published = null;
      if (item.isoDate) published = new Date(item.isoDate);
      else if (item.pubDate) published = new Date(item.pubDate);
      if (published && isNaN(published.getTime())) published = null;
      return { title, link, summary, source: feed.title || url, published };
    }).filter((a) => a.title && a.link);

    log(`  ✓ RSS ${url.slice(0, 60)}... → ${articles.length}개`);
    return articles;
  } catch (err) {
    log(`  ✗ RSS 실패 ${url.slice(0, 60)}...: ${err.message}`);
    return [];
  }
}

// ============================================================
// 공개 텔레그램 채널 스크래핑
// ============================================================
async function fetchTelegramChannel(channel) {
  const username = channel.replace(/^@/, "");
  const url = `https://t.me/s/${username}`;
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const $ = cheerio.load(html);

    const articles = [];
    $(".tgme_widget_message_wrap").slice(-20).each((_, el) => {
      const text = $(el).find(".tgme_widget_message_text").text().trim();
      if (!text || text.length < 30) return;

      const link = $(el).find(".tgme_widget_message_date").attr("href") || url;
      const datetimeStr = $(el).find("time").attr("datetime");
      let published = null;
      if (datetimeStr) {
        const d = new Date(datetimeStr);
        if (!isNaN(d.getTime())) published = d;
      }

      const firstLine = text.split("\n")[0];
      const title = (firstLine.length > 10 ? firstLine : text).slice(0, 120);

      articles.push({
        title,
        link,
        summary: text.slice(0, 800),
        source: `Telegram @${username}`,
        published,
      });
    });

    log(`  ✓ Telegram @${username} → ${articles.length}개`);
    return articles;
  } catch (err) {
    log(`  ✗ Telegram @${username} 실패: ${err.message}`);
    return [];
  }
}

// ============================================================
// 필터 + 1차 중복 제거
// ============================================================
function filterAndDeduplicate(articles, lookbackHours) {
  const cutoff = Date.now() - lookbackHours * 3600 * 1000;
  const recent = articles.filter(
    (a) => !a.published || a.published.getTime() >= cutoff,
  );

  // 시간 역순 정렬 후 fingerprint로 중복 제거
  recent.sort((a, b) => {
    const ta = a.published ? a.published.getTime() : 0;
    const tb = b.published ? b.published.getTime() : 0;
    return tb - ta;
  });

  const seen = new Set();
  const unique = [];
  for (const a of recent) {
    const fp = fingerprint(a.title);
    if (!fp || fp.length < 5) continue;
    if (seen.has(fp)) continue;
    seen.add(fp);
    unique.push(a);
  }
  return unique;
}

// ============================================================
// Claude 요약
// ============================================================
async function summarizeWithClaude(category, articles) {
  if (articles.length === 0) return null;
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

  const articlesText = articles
    .map(
      (a, i) =>
        `[${i + 1}] ${a.title}\n출처: ${a.source}\n링크: ${a.link}\n내용: ${a.summary}`,
    )
    .join("\n\n");

  const prompt = `다음은 '${category}' 카테고리의 최근 뉴스/메시지 목록입니다.

${articlesText}

위 내용을 바탕으로 다이제스트를 작성하세요.

규칙:
1. 같은 사건/주제를 다루는 항목은 하나로 통합 (의미 기반 중복 제거)
2. 가장 중요하고 영향력 있는 뉴스 5~7건 선별
3. 각 뉴스는 정확히 다음 JSON 형식의 객체로 표현:
   {"title": "핵심을 담은 제목 한 줄", "body": "2~3문장 요약 (구체적 숫자/날짜/인물/기업명 포함)", "url": "원문 링크"}
4. 전체 응답은 위 객체들의 JSON 배열만 출력. 설명, 머리말, 코드 블록 표시(\`\`\`) 일체 금지.
5. 한국어, 객관적이고 간결한 톤.`;

  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 2500,
    messages: [{ role: "user", content: prompt }],
  });

  let text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  // 혹시 코드블록으로 감싸 왔으면 제거
  text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();

  try {
    const items = JSON.parse(text);
    if (!Array.isArray(items)) throw new Error("배열이 아님");
    return items
      .filter((it) => it && it.title && it.body)
      .map((it) => ({
        title: String(it.title).trim(),
        body: String(it.body).trim(),
        url: String(it.url || "").trim(),
      }));
  } catch (err) {
    log(`  ⚠ JSON 파싱 실패 (${category}): ${err.message}. 원본 일부:`, text.slice(0, 200));
    return null;
  }
}

// ============================================================
// 텔레그램 발송
// ============================================================
function buildTelegramMessage(digest) {
  const dateStr = new Date(digest.timestamp).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  const lines = [`📰 <b>뉴스 다이제스트</b>`, `<i>${escapeHtml(dateStr)} KST</i>`, ""];

  for (const section of digest.sections) {
    lines.push("━━━━━━━━━━━━━━");
    lines.push(`📌 <b>${escapeHtml(section.category)}</b>`);
    lines.push("");
    for (const item of section.items) {
      lines.push(`• <b>${escapeHtml(item.title)}</b>`);
      lines.push(escapeHtml(item.body));
      if (item.url) {
        lines.push(`🔗 <a href="${escapeHtml(item.url)}">기사보기</a>`);
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

function splitMessage(text, limit = 3800) {
  const chunks = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= limit) {
      chunks.push(remaining);
      break;
    }
    let cut = remaining.lastIndexOf("\n\n", limit);
    if (cut === -1) cut = remaining.lastIndexOf("\n", limit);
    if (cut === -1) cut = limit;
    chunks.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).trimStart();
  }
  return chunks;
}

async function sendToTelegram(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    log("⚠ TELEGRAM_BOT_TOKEN 또는 TELEGRAM_CHAT_ID 누락 - 발송 생략");
    return;
  }
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const chunks = splitMessage(text);

  for (const chunk of chunks) {
    let res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: chunk,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      log(`  ⚠ HTML 발송 실패 (${res.status}): ${errBody.slice(0, 200)}`);
      // HTML 태그 제거 후 일반 텍스트로 재시도
      const plain = chunk.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: plain,
          disable_web_page_preview: true,
        }),
      });
      if (!res.ok) log(`  ✗ 일반 텍스트 발송도 실패: ${await res.text()}`);
    }
    await new Promise((r) => setTimeout(r, 500)); // rate limit 보호
  }
  log("✓ 텔레그램 발송 완료");
}

// ============================================================
// JSON 저장 (홈페이지용)
// ============================================================
async function saveDigest(digest) {
  await fs.mkdir(path.dirname(DIGESTS_FILE), { recursive: true });

  let existing = { generatedAt: null, digests: [] };
  try {
    const raw = await fs.readFile(DIGESTS_FILE, "utf-8");
    existing = JSON.parse(raw);
    if (!Array.isArray(existing.digests)) existing.digests = [];
  } catch {
    // 파일 없거나 깨졌으면 새로 시작
  }

  // 최신 다이제스트를 맨 앞에, 너무 오래된 건 잘라냄
  existing.digests = [digest, ...existing.digests].slice(0, KEEP_DIGESTS);
  existing.generatedAt = digest.timestamp;

  await fs.writeFile(DIGESTS_FILE, JSON.stringify(existing, null, 2), "utf-8");
  log(`✓ ${DIGESTS_FILE} 갱신 (총 ${existing.digests.length}건 보관)`);
}

// ============================================================
// 메인
// ============================================================
async function main() {
  const missing = [];
  if (!ANTHROPIC_API_KEY) missing.push("ANTHROPIC_API_KEY");
  if (missing.length > 0) {
    log(`✗ 필수 환경변수 누락: ${missing.join(", ")}`);
    process.exit(1);
  }

  log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  log("뉴스 다이제스트 시작");

  const digest = {
    id: new Date().toISOString().replace(/[:.]/g, "-"),
    timestamp: new Date().toISOString(),
    sections: [],
  };

  // 1. RSS 카테고리별 처리
  for (const [category, urls] of Object.entries(RSS_SOURCES)) {
    log(`[${category}] 수집 중...`);
    const results = await Promise.all(urls.map(fetchRss));
    let articles = results.flat();
    articles = filterAndDeduplicate(articles, LOOKBACK_HOURS);
    articles = articles.slice(0, MAX_ARTICLES_PER_CATEGORY);

    if (articles.length === 0) {
      log(`[${category}] 최근 기사 없음 (스킵)`);
      continue;
    }

    log(`[${category}] ${articles.length}개 → Claude 요약`);
    try {
      const items = await summarizeWithClaude(category, articles);
      if (items && items.length > 0) {
        digest.sections.push({ category, items });
      }
    } catch (err) {
      log(`[${category}] 요약 실패: ${err.message}`);
    }
  }

  // 2. 텔레그램 채널 처리
  if (TELEGRAM_CHANNELS.length > 0) {
    log(`[텔레그램 채널] ${TELEGRAM_CHANNELS.length}개 수집 중...`);
    const results = await Promise.all(TELEGRAM_CHANNELS.map(fetchTelegramChannel));
    let articles = results.flat();
    articles = filterAndDeduplicate(articles, LOOKBACK_HOURS);
    articles = articles.slice(0, MAX_ARTICLES_PER_CATEGORY);

    if (articles.length > 0) {
      log(`[텔레그램 채널] ${articles.length}개 → Claude 요약`);
      try {
        const items = await summarizeWithClaude("텔레그램 채널", articles);
        if (items && items.length > 0) {
          digest.sections.push({ category: "텔레그램 채널", items });
        }
      } catch (err) {
        log(`[텔레그램 채널] 요약 실패: ${err.message}`);
      }
    }
  }

  if (digest.sections.length === 0) {
    log("⚠ 요약된 섹션이 없습니다. 발송 생략.");
    return;
  }

  // 3. 텔레그램 발송
  const tgMessage = buildTelegramMessage(digest);
  await sendToTelegram(tgMessage);

  // 4. JSON 저장 (홈페이지용)
  await saveDigest(digest);

  log("뉴스 다이제스트 완료");
  log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

main().catch((err) => {
  log("✗ 치명적 오류:", err);
  process.exit(1);
});
