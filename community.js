"use strict";

const feedbackDialog = byId("feedback-dialog");
const shareDialog = byId("share-dialog");
const feedbackText = byId("feedback-text");
const gameLink = byId("share-game");
const repoLink = byId("share-repo");
const feedbackKey = "mar-va-pelle:feedback";
const linksKey = "mar-va-pelle:links";

function communityRead(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function communitySave(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function publicLink(value) {
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    if (["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(url.hostname)) return "";
    return url.href;
  } catch {
    return "";
  }
}

function githubRepo(value) {
  const link = publicLink(value);
  if (!link) return "";
  const url = new URL(link);
  if (url.hostname !== "github.com" || url.port) return "";
  const match = /^\/([\w.-]+)\/([\w.-]+)\/?$/.exec(url.pathname);
  if (!match) return "";
  const repository = match[2].replace(/\.git$/i, "");
  return repository ? `https://github.com/${match[1]}/${repository}` : "";
}

const storedFeedback = communityRead(feedbackKey, []);
const feedbackEntries = Array.isArray(storedFeedback)
  ? storedFeedback.filter(entry => typeof entry?.text === "string" && typeof entry.kind === "string")
  : [];
const storedLinks = communityRead(linksKey, {});
gameLink.value = publicLink(String(storedLinks.game ?? "")) || publicLink(window.location.href);
repoLink.value = githubRepo(String(storedLinks.repo ?? "")) || pagesRepository(window.location.href);

function pagesRepository(page) {
  const url = new URL(page);
  const owner = /^([\w-]+)\.github\.io$/.exec(url.hostname)?.[1];
  if (!owner) return "";
  const [firstSegment] = url.pathname.split("/").filter(Boolean);
  const project = firstSegment && !firstSegment.endsWith(".html") ? firstSegment : `${owner}.github.io`;
  return githubRepo(`https://github.com/${owner}/${project}`);
}

function showFeedbackEntries() {
  byId("feedback-list").replaceChildren(...feedbackEntries.slice().reverse().map(entry => {
    const item = document.createElement("li");
    item.textContent = `${entry.kind} — ${entry.text}`;
    return item;
  }));
}

function currentFeedback() {
  const text = feedbackText.value.trim();
  return text ? { kind: byId("feedback-kind").value, text } : null;
}

byId("feedback-form").addEventListener("submit", event => {
  event.preventDefault();
  const entry = currentFeedback();
  if (!entry) {
    byId("feedback-status").textContent = "اول توضیح پیشنهاد یا باگ را بنویس.";
    feedbackText.focus();
    return;
  }
  feedbackEntries.push(entry);
  const saved = communitySave(feedbackKey, feedbackEntries);
  showFeedbackEntries();
  feedbackText.value = "";
  byId("feedback-status").textContent = saved
    ? "روی این دستگاه ذخیره شد. برای ثبت عمومی، فرم GitHub را باز کن."
    : "مرورگر اجازهٔ ذخیره نداد. متن تا وقتی صفحه باز است در فهرست می‌ماند.";
});

byId("feedback-issue").addEventListener("click", () => {
  const repo = githubRepo(repoLink.value);
  const entry = currentFeedback() || feedbackEntries.at(-1);
  const status = byId("feedback-status");
  if (!repo || !entry) {
    status.textContent = !repo ? "نشانی مخزن را در منوی اشتراک‌گذاری وارد کن." : "اول متن بازخورد را بنویس.";
    return;
  }
  const issue = new URL(`${repo}/issues/new`);
  issue.searchParams.set("title", `${entry.kind} برای مار و پله`);
  issue.searchParams.set("body", entry.text);
  window.open(issue.href, "_blank", "noopener,noreferrer");
  status.textContent = "متن در فرم GitHub آماده است. ثبت نهایی در GitHub انجام می‌شود.";
});

function setShareLink(id, href) {
  const link = byId(id);
  if (href) link.href = href;
  else link.removeAttribute("href");
  link.setAttribute("aria-disabled", String(!href));
}

function updateShareLinks() {
  const gameUrl = publicLink(gameLink.value);
  const repo = githubRepo(repoLink.value);
  const shareUrl = gameUrl || repo;
  setShareLink("share-github", repo);
  setShareLink("share-linkedin", shareUrl ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}` : "");
  setShareLink("share-telegram", shareUrl ? `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent("مار و پله")}` : "");
  byId("copy-share").disabled = !shareUrl;
  return { gameUrl, repo, shareUrl };
}

for (const input of [gameLink, repoLink]) {
  input.addEventListener("input", updateShareLinks);
  input.addEventListener("change", () => {
    const { gameUrl, repo } = updateShareLinks();
    communitySave(linksKey, { game: gameUrl, repo });
    byId("share-status").textContent = input.value.trim() && !(input === gameLink ? gameUrl : repo)
      ? "یک نشانی معتبر وارد کن." : "";
  });
}

byId("copy-share").addEventListener("click", async () => {
  const { gameUrl, shareUrl } = updateShareLinks();
  if (!shareUrl) return;
  const status = byId("share-status");
  try {
    await navigator.clipboard.writeText(shareUrl);
    status.textContent = "نشانی کپی شد.";
  } catch {
    const input = gameUrl ? gameLink : repoLink;
    input.focus();
    input.select();
    status.textContent = "نشانی انتخاب شد. برای کپی Ctrl+C را بزن.";
  }
});

for (const [button, dialog] of [["open-feedback", feedbackDialog], ["open-share", shareDialog]]) {
  byId(button).addEventListener("click", () => dialog.showModal());
  dialog.querySelector(".community-close").addEventListener("click", () => dialog.close());
}

showFeedbackEntries();
updateShareLinks();
