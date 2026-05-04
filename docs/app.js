// ============================================================
// 뉴스 다이제스트 홈페이지 프론트엔드
// ============================================================

const DATA_URL = "./data/digests.json";
const STORAGE_THEME = "digest-theme";

// ============================================================
// 테마
// ============================================================
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(STORAGE_THEME, theme);
}

function initTheme() {
  const saved = localStorage.getItem(STORAGE_THEME);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));

  document.getElementById("theme-toggle").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  });
}

// ============================================================
// 날짜 포맷
// ============================================================
function formatDate(iso, opts = {}) {
  const d = new Date(iso);
  return d.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    ...(opts.withTime && { hour: "2-digit", minute: "2-digit" }),
  });
}

function formatShort(iso) {
  const d = new Date(iso);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    ...(sameYear ? {} : { year: "2-digit" }),
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

// ============================================================
// 렌더링
// ============================================================
function renderEmpty() {
  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="empty">
      <p>아직 발행된 다이제스트가 없습니다.</p>
      <p style="margin-top: 0.8rem; font-size: 0.9rem;">
        GitHub Actions가 첫 실행을 마치면 여기에 뉴스가 표시됩니다.
      </p>
    </div>
  `;
}

function renderDigest(digest, totalIssues, currentIndex) {
  const content = document.getElementById("content");
  content.innerHTML = "";

  // 마스트헤드 메타 갱신
  const issueNum = totalIssues - currentIndex; // 첫 발행이 No.1이 되도록
  document.getElementById("issue-number").textContent = String(issueNum).padStart(3, "0");
  document.getElementById("masthead-date").textContent = formatDate(digest.timestamp);
  document.getElementById("updated-at").textContent =
    `Updated ${formatShort(digest.timestamp)} KST`;

  if (!digest.sections || digest.sections.length === 0) {
    content.innerHTML = `<div class="empty">이번 다이제스트에는 항목이 없습니다.</div>`;
    return;
  }

  const sectionTpl = document.getElementById("section-template");
  const itemTpl = document.getElementById("item-template");

  digest.sections.forEach((section, sIdx) => {
    const node = sectionTpl.content.cloneNode(true);
    const sectionEl = node.querySelector(".section");
    sectionEl.dataset.cat = String(sIdx);

    node.querySelector(".section-num").textContent = `§ ${String(sIdx + 1).padStart(2, "0")}`;
    node.querySelector(".section-title").textContent = section.category;
    node.querySelector(".section-count").textContent = `${section.items.length}건`;

    const itemsContainer = node.querySelector(".section-items");
    section.items.forEach((item) => {
      const itemNode = itemTpl.content.cloneNode(true);
      itemNode.querySelector(".item-title").textContent = item.title;
      itemNode.querySelector(".item-body").textContent = item.body;
      const link = itemNode.querySelector(".item-link");
      if (item.url) {
        link.href = item.url;
      } else {
        link.style.display = "none";
      }
      itemsContainer.appendChild(itemNode);
    });

    content.appendChild(node);
  });
}

function renderArchive(digests, currentIndex, onSelect) {
  const list = document.getElementById("archive-list");
  list.innerHTML = "";
  digests.slice(0, 20).forEach((digest, idx) => {
    const btn = document.createElement("button");
    btn.className = "archive-item" + (idx === currentIndex ? " active" : "");
    btn.textContent = idx === 0 ? `최신 · ${formatShort(digest.timestamp)}` : formatShort(digest.timestamp);
    btn.addEventListener("click", () => onSelect(idx));
    list.appendChild(btn);
  });
}

// ============================================================
// 메인
// ============================================================
async function main() {
  initTheme();

  let data;
  try {
    // 캐시 무효화
    const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error("데이터 로드 실패:", err);
    document.getElementById("content").innerHTML = `
      <div class="empty">
        <p>데이터를 불러올 수 없습니다.</p>
        <p style="margin-top: 0.8rem; font-size: 0.85rem; color: var(--ink-mute);">
          ${err.message}
        </p>
      </div>
    `;
    document.getElementById("updated-at").textContent = "데이터 없음";
    return;
  }

  const digests = (data.digests || []).filter((d) => d && d.timestamp);
  if (digests.length === 0) {
    renderEmpty();
    document.getElementById("updated-at").textContent = "발행 대기 중";
    return;
  }

  let currentIndex = 0;
  const totalIssues = digests.length;

  const select = (idx) => {
    currentIndex = idx;
    renderDigest(digests[idx], totalIssues, idx);
    renderArchive(digests, idx, select);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  select(0);
}

main();
