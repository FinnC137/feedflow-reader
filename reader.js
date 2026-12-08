"use strict";

const library = document.querySelector("#library");
const article = document.querySelector("#article");
const status = document.querySelector("#status");
const query = document.querySelector("#query");
const topic = document.querySelector("#topic");
const entries = document.querySelector("#entries");
const matches = document.querySelector("#matches");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(text, href, className) {
  const node = element("a", text, className);
  node.href = href;
  return node;
}

async function readData(file, signal) {
  const response = await fetch("./data/" + file, {signal});
  if (!response.ok) throw new Error("读取资料失败（" + response.status + "）");
  const bytes = new Uint8Array(await response.arrayBuffer());
  // GitHub Pages 传送的是压缩文件。也兼容代为解压的静态服务器。
  if (bytes[0] === 31 && bytes[1] === 139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function entryMeta(entry) {
  return [entry.date, entry.author, entry.state].filter(Boolean).join(" · ");
}

function renderList(catalog) {
  const words = query.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = catalog.entries.filter(entry => {
    const searchable = [entry.title, entry.author, entry.date, ...entry.tags].join(" ").toLocaleLowerCase();
    return (!topic.value || entry.tags.includes(topic.value))
      && words.every(word => searchable.includes(word));
  });
  matches.textContent = found.length ? found.length + " 篇" : "没有匹配的内容";
  entries.replaceChildren(...found.map(entry => {
    const row = element("li");
    row.append(
      element("div", entryMeta(entry), "muted"),
      link(entry.title, "#video/" + entry.id),
    );
    if (entry.tags.length) row.append(element("p", entry.tags.join(" · "), "muted"));
    return row;
  }));
}

function timeLabel(milliseconds) {
  if (milliseconds === null) return "—";
  const seconds = Math.floor(milliseconds / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function renderArticle(entry, detail) {
  const back = link("← 返回内容库", "#");
  const title = element("h1", entry.title);
  title.tabIndex = -1;
  const source = link("YouTube 原视频 ↗", "https://www.youtube.com/watch?v=" + entry.id);
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  article.replaceChildren(back, title, element("p", entryMeta(entry), "muted"), source);

  const transcript = element("details");
  transcript.append(element("summary", "转录正文 · " + detail.segments.length + " 段"));
  function populateTranscript() {
    if (transcript.childElementCount > 1) return;
    const rows = document.createDocumentFragment();
    detail.segments.forEach(([time, text], index) => {
      const row = element("div", "", "transcript-segment");
      row.id = "segment-" + index;
      row.tabIndex = -1;
      row.append(element("span", timeLabel(time), "muted"), element("p", text));
      rows.append(row);
    });
    transcript.append(rows);
  }
  transcript.addEventListener("toggle", () => {
    if (transcript.open) populateTranscript();
  });

  function appendEvidence(panel, spans) {
    if (!spans.length) return;
    const evidence = element("div", "", "evidence");
    for (const [index, start, end] of spans) {
      const [time, text] = detail.segments[index];
      const jump = element("button", "原文 " + timeLabel(time));
      jump.type = "button";
      jump.addEventListener("click", () => {
        transcript.open = true;
        populateTranscript();
        document.querySelector("#segment-" + index).focus();
      });
      const quote = Array.from(text).slice(start, end).join("");
      evidence.append(jump, element("p", quote));
    }
    panel.append(evidence);
  }

  if (detail.summary) article.append(element("h2", "简报"), element("p", detail.summary));
  if (detail.chapters?.length) {
    article.append(element("h2", "章节与精读稿"));
    for (const chapter of detail.chapters) {
      const panel = element("details");
      panel.append(element("summary", chapter.title), element("p", chapter.summary));
      if (chapter.reading) {
        const reading = element("div", "", "reading");
        for (const paragraph of chapter.reading.split(/\n\s*\n/)) {
          if (/^#{1,6} /.test(paragraph) && !paragraph.includes("\n")) {
            reading.append(element("h3", paragraph.replace(/^#{1,6} /, "")));
          } else {
            reading.append(element("p", paragraph));
          }
        }
        panel.append(reading);
      }
      appendEvidence(panel, chapter.evidence);
      article.append(panel);
    }
  }
  if (detail.viewpoints?.length) {
    article.append(element("h2", "观点"));
    for (const viewpoint of detail.viewpoints) {
      const panel = element("details");
      panel.append(
        element("summary", viewpoint.claim),
        element("p", [viewpoint.stance, viewpoint.horizon].filter(Boolean).join(" · "), "muted"),
        element("p", viewpoint.reasoning),
      );
      appendEvidence(panel, viewpoint.evidence);
      article.append(panel);
    }
  }
  if (detail.segments.length) article.append(element("h2", "正文"), transcript);
  title.focus();
}

async function main() {
  status.textContent = "正在加载内容库…";
  const catalog = await readData("index.json");
  const byId = new Map(catalog.entries.map(entry => [entry.id, entry]));
  const snapshot = document.querySelector("#snapshot-date");
  snapshot.dateTime = catalog.created;
  snapshot.textContent = "更新于 " + catalog.created.slice(0, 10);
  for (const [tag, count] of catalog.topics) {
    const option = element("option", tag + "（" + count + "）");
    option.value = tag;
    topic.append(option);
  }
  function updateList() { renderList(catalog); }
  query.addEventListener("input", updateList);
  topic.addEventListener("change", updateList);
  updateList();

  let currentRequest;
  async function navigate() {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    const hash = location.hash;
    const entry = hash.startsWith("#video/") ? byId.get(hash.slice(7)) : undefined;
    if (!entry) {
      library.hidden = false;
      article.hidden = true;
      status.textContent = hash && hash !== "#" ? "找不到这篇内容。" : "";
      document.title = "FeedFlow 阅读库";
      return;
    }
    library.hidden = true;
    article.hidden = true;
    status.textContent = "正在加载正文与整理结果…";
    try {
      const detail = await readData(entry.id + ".json.gz", request.signal);
      if (request.signal.aborted) return;
      article.hidden = false;
      renderArticle(entry, detail);
      document.title = entry.title + " · FeedFlow";
      status.textContent = "";
    } catch (error) {
      if (request.signal.aborted) return;
      library.hidden = false;
      status.textContent = error.message;
    }
  }
  window.addEventListener("hashchange", navigate);
  await navigate();
}

main().catch(error => { status.textContent = error.message; });
