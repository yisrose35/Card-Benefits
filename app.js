import { answer, matchOcrText, mentionedCards } from "./engine.js";
import { askClaude, identifyCardPhoto, DEFAULT_MODEL } from "./claude.js";

const REPO = "yisrose35/Card-Benefits";
const WANTED_URL = `https://github.com/${REPO}/edit/main/data/wanted_cards.txt`;
const $ = (s) => document.querySelector(s);

// ---------- tiny DOM helper (never uses innerHTML, because card data is untrusted text) ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ---------- state ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem("cb." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem("cb." + k, JSON.stringify(v)); },
  clear() { Object.keys(localStorage).filter(k => k.startsWith("cb.")).forEach(k => localStorage.removeItem(k)); }
};
let db = { cards: [], updated: "" };
let playbooks = { intents: {} };
let changelog = [];
let owned = new Set(store.get("owned", []));
let settings = store.get("settings", { apiKey: "", model: DEFAULT_MODEL });
let lastScan = null; // { dataUrl blob kept in memory only }

const ownedCards = () => db.cards.filter(c => owned.has(c.id));
const saveOwned = () => store.set("owned", [...owned]);

// ---------- data loading ----------
async function getJson(path) {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
async function loadData() {
  const [d, p, c] = await Promise.all([getJson("data/cards.json"), getJson("data/playbooks.json"), getJson("data/changelog.json").catch(() => [])]);
  db = d; playbooks = p; changelog = Array.isArray(c) ? c : [];
  owned = new Set([...owned].filter(id => db.cards.some(x => x.id === id)));
}

// ---------- tabs ----------
function showTab(name) {
  for (const t of document.querySelectorAll(".tab")) t.hidden = t.id !== "tab-" + name;
  for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.tab === name);
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));

// ---------- header ----------
function renderHeader() {
  $("#top-count").textContent = owned.size ? `${owned.size} card${owned.size === 1 ? "" : "s"}` : "";
  $("#wanted-link").href = WANTED_URL;
}

// ---------- chat ----------
const chat = $("#chat");
function post(cls, ...kids) {
  $("#empty").hidden = true;
  const el = h("div", { class: cls }, ...kids);
  chat.append(el);
  el.scrollIntoView({ block: cls === "me" ? "end" : "start", behavior: "smooth" });
  return el;
}

function renderAnswer(res) {
  if (res.empty) return h("div", { class: "answer" }, h("p", { class: "meta" }, "Add your cards first, then I can pick the best one."),
    h("button", { class: "btn primary sm", type: "button", onclick: () => showTab("wallet") }, "Add my cards"));
  if (res.unknown) return h("div", { class: "answer" }, h("p", { class: "meta" }, "I’m not sure what you’re buying. Try “rent a car”, “hotel in Europe”, “dinner tonight” or “flight with a checked bag”."));

  const box = h("div", { class: "answer" });
  let anyUnverified = false;
  res.sections.forEach(s => {
    if (!s.winner.verified) anyUnverified = true;
    const sec = h("div", { class: "sec" });
    sec.append(h("p", { class: "eyebrow" }, s.intent.label));
    sec.append(h("p", { class: "use" }, s.winner.name));
    sec.append(h("p", { class: "meta" }, s.winner.annual_fee ? `$${s.winner.annual_fee} annual fee` : "No annual fee"));
    if (s.reasons.length) sec.append(h("ul", { class: "why" }, s.reasons.slice(0, 2).map(r => h("li", {}, h("b", {}, r.title), h("span", {}, r.detail)))));
    if (s.earnLine) sec.append(h("p", { class: "meta" }, s.earnLine));
    if (s.gap) sec.append(h("p", { class: "aside" }, s.gap));
    if (s.tradeoff) sec.append(h("p", { class: "aside" }, s.tradeoff));
    if (s.plays.length) { sec.append(h("p", { class: "sub" }, "What to do")); sec.append(h("ol", { class: "steps" }, s.plays.map(t => h("li", {}, t)))); }
    if (s.tips.length) sec.append(h("details", {}, h("summary", {}, "Good to know"), h("ul", {}, s.tips.map(t => h("li", {}, t)))));
    if (s.runnerUp) sec.append(h("p", { class: "meta", style: "margin-top:12px" }, `${s.runnerUp.tie ? "Equally good" : "Also considered"}: ${s.runnerUp.name}`));
    box.append(sec);
  });
  box.append(h("p", { class: "fine" }, (anyUnverified ? "Benefit details haven’t been verified against the issuer yet. " : "") + "Always confirm in your card’s Guide to Benefits before relying on a claim."));
  return box;
}

async function ask(q) {
  q = q.trim();
  if (!q) return;
  post("me", q);
  const res = answer(q, ownedCards(), playbooks);
  const body = renderAnswer(res);
  const el = post("answer-wrap", body);
  if (settings.apiKey && !res.empty && !res.unknown) {
    const take = h("div", { class: "claude" }, h("p", { class: "sub" }, "Claude’s take"), h("span", { class: "spinner" }), "Thinking…");
    body.append(take);
    try {
      const text = await askClaude({
        apiKey: settings.apiKey, model: settings.model, question: q, cards: ownedCards(),
        local: res.sections.map(s => ({ situation: s.intent.label, pick: s.winner.name }))
      });
      take.replaceChildren(h("p", { class: "sub" }, "Claude’s take"), text);
    } catch (e) {
      take.replaceChildren(h("p", { class: "meta" }, "Claude couldn’t answer: " + e.message));
    }
  }
}
$("#ask-form").addEventListener("submit", (e) => { e.preventDefault(); const i = $("#ask-input"); const q = i.value; i.value = ""; ask(q); });

const CHIPS = ["Rent a car", "Hotel abroad", "Book a flight", "Dinner tonight", "Groceries", "Trip delayed", "Airport lounge"];
// ---------- wallet ----------
function cardRow(card) {
  const detail = h("div", { class: "detail", hidden: true });
  const isOwned = owned.has(card.id);
  const sub = `${card.issuer} · ${card.annual_fee ? "$" + card.annual_fee + " a year" : "No annual fee"}`;
  const text = h("div", { class: "text", onclick: () => { detail.hidden = !detail.hidden; } }, h("b", {}, card.name), h("small", {}, sub));
  const btn = h("button", { class: "link" + (isOwned ? " remove" : ""), type: "button",
    onclick: () => { isOwned ? owned.delete(card.id) : owned.add(card.id); saveOwned(); renderWallet(); renderHeader(); } }, isOwned ? "Remove" : "Add");
  const benefits = card.benefits || [];
  detail.append(benefits.length
    ? h("ul", {}, benefits.map(b => h("li", {}, h("b", {}, b.title), ". ", b.detail)))
    : h("span", {}, "Mainly an earning card. No major protections listed."));
  if (card.sources && card.sources.length) detail.append(h("p", { class: "caption flush", style: "margin-top:8px" }, "Sources: ",
    card.sources.slice(0, 3).map((u, i) => { let host = u; try { host = new URL(u).hostname; } catch {} return [i ? ", " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, host)]; })));
  return h("div", { class: "item" }, h("div", { class: "row" }, text, btn), detail);
}
function renderWallet() {
  $("#owned").replaceChildren(...(owned.size ? ownedCards().map(cardRow) : [h("div", { class: "empty-row" }, "No cards yet. Scan one or add it below.")]));
  const q = $("#search").value.trim().toLowerCase();
  const list = db.cards.filter(c => !owned.has(c.id) && (!q || (c.name + " " + c.issuer + " " + (c.aliases || []).join(" ")).toLowerCase().includes(q)));
  $("#catalogue").replaceChildren(...(list.length ? list.map(cardRow) : [h("div", { class: "empty-row" }, q ? "No match in the catalogue." : "Every card in the catalogue is in your wallet.")]));
}
$("#search").addEventListener("input", renderWallet);

// ---------- scan a card ----------
$("#scan-btn").addEventListener("click", () => $("#scan-input").click());
$("#scan-input").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  await scanFile(file);
});

function loadBitmap(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that photo.")); };
    img.src = url;
  });
}
function toCanvas(img, maxSide, topFraction = 1) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), fullH = Math.round(img.height * scale);
  const h2 = Math.round(fullH * topFraction);
  const c = document.createElement("canvas");
  c.width = w; c.height = h2;
  c.getContext("2d").drawImage(img, 0, 0, img.width, img.height * topFraction, 0, 0, w, h2);
  return c;
}

async function scanFile(file) {
  const out = $("#scan-result");
  out.hidden = false;
  out.replaceChildren(h("span", { class: "spinner" }), settings.apiKey ? "Recognising your card…" : "Reading your card…");
  let img;
  try { img = await loadBitmap(file); } catch (err) { out.replaceChildren(err.message); return; }
  lastScan = { img };
  await runRecognition(out, false);
}

async function runRecognition(out, fullImage) {
  const img = lastScan && lastScan.img;
  if (!img) return;
  try {
    let candidates; // [{card|null, name, score}]
    let how;
    if (settings.apiKey) {
      how = "Claude";
      // Privacy: by default only the top half of the photo leaves the phone (name/logo are normally up there, numbers lower down).
      const canvas = toCanvas(img, 1280, fullImage ? 1 : 0.5);
      const base64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
      const r = await identifyCardPhoto({ apiKey: settings.apiKey, model: settings.model, imageBase64: base64, catalogue: db.cards });
      candidates = r.matches.map(m => {
        const card = m.id ? db.cards.find(c => c.id === m.id) : null;
        return { card: card || null, name: card ? card.name : m.name, score: Number(m.confidence) || 0 };
      });
    } else {
      how = "on your phone";
      const { createWorker } = await importTesseract();
      const worker = await createWorker("eng");
      try {
        const { data } = await worker.recognize(toCanvas(img, 1600, 1));
        candidates = matchOcrText(data.text, db.cards).map(m => ({ card: m.card, name: m.card.name, score: m.score }));
      } finally { await worker.terminate(); }
    }
    renderScanResult(out, candidates, how, fullImage);
  } catch (err) {
    out.replaceChildren(h("p", {}, "Couldn’t read that card: " + err.message), scanActions());
  }
}

async function importTesseract() {
  const mod = await import("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js");
  return { createWorker: mod.createWorker || (mod.default && mod.default.createWorker) };
}

function scanActions() {
  return h("div", { class: "foot" }, h("button", { class: "btn sm", type: "button", onclick: () => $("#scan-input").click() }, "Try again"),
    h("button", { class: "btn sm", type: "button", onclick: closeScan }, "Done"));
}
function closeScan() { lastScan = null; const o = $("#scan-result"); o.hidden = true; o.replaceChildren(); }

function renderScanResult(out, candidates, how, wasFull) {
  const box = h("div");
  const found = candidates.filter(c => c.score >= 0.4);
  if (!found.length) {
    box.append(h("p", {}, "I couldn’t tell which card that is."));
    box.append(h("p", { class: "caption flush" }, "Try better light, with the card flat and its name filling the frame. Or pick it from the list below."));
    if (settings.apiKey && !wasFull) box.append(h("button", { class: "btn sm", style: "margin-top:10px", type: "button", onclick: () => { out.replaceChildren(h("span", { class: "spinner" }), "Looking at the whole photo…"); runRecognition(out, true); } }, "Try the whole photo (cover the number first)"));
  } else {
    box.append(h("p", {}, found.length > 1 ? "Which one is it?" : "Is this your card?"));
    found.forEach(c => {
      const already = c.card && owned.has(c.card.id);
      const text = h("div", { class: "text" }, h("b", {}, c.name), h("small", {}, c.card ? `${Math.round(c.score * 100)}% match` : "Not in the catalogue yet"));
      const action = c.card
        ? h("button", { class: "btn primary sm", type: "button", disabled: already, onclick: () => { owned.add(c.card.id); saveOwned(); renderWallet(); renderHeader(); renderScanResult(out, candidates, how, wasFull); } }, already ? "Added" : "Add")
        : h("button", { class: "btn sm", type: "button", onclick: () => requestCard(c.name) }, "Request");
      box.append(h("div", { class: "item" }, h("div", { class: "row" }, text, action)));
    });
  }
  box.append(h("p", { class: "caption flush", style: "margin-top:10px" }, "Your photo isn’t saved. It’s discarded when you close this."), scanActions());
  out.replaceChildren(box);
}

async function requestCard(name) {
  try { await navigator.clipboard.writeText(name); } catch {}
  alert(`“${name}” isn't in the catalogue yet. I copied the name. On the next screen add it on its own line in wanted_cards.txt and save; the weekly update will research it and add it.`);
  window.open(WANTED_URL, "_blank", "noopener");
}

// ---------- settings ----------
function renderSettings() {
  $("#api-key").value = settings.apiKey || "";
  $("#model").value = settings.model || DEFAULT_MODEL;
  const verified = db.cards.filter(c => c.verified);
  const newest = verified.map(c => c.verified).sort().pop();
  $("#data-info").replaceChildren(
    h("p", { class: "log" }, h("b", {}, db.cards.length), " cards in the catalogue"),
    h("p", { class: "log" }, h("b", {}, verified.length), ` verified against issuer sources${newest ? ", latest " + newest : ""}`),
    h("p", { class: "log" }, "Updated ", h("b", {}, db.updated || "?")));
  const recent = changelog.slice(0, 8);
  $("#changelog").hidden = !recent.length;
  $("#changelog").replaceChildren(h("p", { class: "log" }, h("b", {}, "Recent changes")),
    ...recent.map(e => h("p", { class: "log" }, `${e.date} · `, h("b", {}, e.card), " " + (e.summary || []).join("; "))));
}
$("#save-settings").addEventListener("click", () => {
  settings = { apiKey: $("#api-key").value.trim(), model: $("#model").value.trim() || DEFAULT_MODEL };
  store.set("settings", settings);
  $("#save-settings").textContent = "Saved";
  setTimeout(() => { $("#save-settings").textContent = "Save"; }, 1500);
});
$("#reset").addEventListener("click", () => {
  if (!confirm("Remove all cards from your wallet and clear your saved key?")) return;
  store.clear(); owned = new Set(); settings = { apiKey: "", model: DEFAULT_MODEL };
  renderAll();
});
$("#check-update").addEventListener("click", async () => {
  const btn = $("#check-update"); btn.textContent = "Checking…";
  try {
    const before = db.updated, beforeLog = changelog.length;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.update();
    await loadData(); renderAll();
    btn.textContent = db.updated !== before || changelog.length !== beforeLog ? "Updated" : "You’re up to date";
  } catch { btn.textContent = "Couldn’t check. Are you offline?"; }
  setTimeout(() => { btn.textContent = "Check for updates"; }, 2500);
});

// ---------- updates ----------
function announceNewChanges() {
  const seen = store.get("seen", "");
  const fresh = changelog.filter(e => e.date > seen);
  if (!fresh.length) { if (!seen) store.set("seen", new Date().toISOString().slice(0, 10)); return; }
  const mine = fresh.filter(e => db.cards.some(c => c.name === e.card && owned.has(c.id)));
  if (mine.length) post("note", `Benefits updated for ${[...new Set(mine.map(e => e.card))].join(", ")}. Details are in Settings.`);
  store.set("seen", fresh[0].date);
}
function setupServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").then(reg => {
    reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) $("#update-bar").hidden = false; });
  $("#update-reload").addEventListener("click", () => location.reload());
}

// ---------- boot ----------
function renderAll() { renderHeader(); renderWallet(); renderSettings(); }
(async function boot() {
  setupServiceWorker();
  $("#chips").replaceChildren(...CHIPS.map(c => h("button", { class: "chip", type: "button", onclick: () => ask(c) }, c)));
  try { await loadData(); }
  catch (e) { post("note", "Couldn’t load the benefit data. Connect to the internet once and reopen the app."); return; }
  renderAll();
  if (!owned.size) $("#empty").querySelector("p").append(" ", h("a", { href: "#", onclick: (ev) => { ev.preventDefault(); showTab("wallet"); } }, "Add your cards first."));
  announceNewChanges();
})();
