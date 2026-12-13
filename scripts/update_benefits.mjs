#!/usr/bin/env node
// Weekly self-updater. For each target card, asks Claude (with web search + web fetch) to re-research
// the card's benefits from official issuer sources, validates the result, diffs it against the old
// entry, and writes data/cards.json + data/changelog.json.
//
// Env:  ANTHROPIC_API_KEY (required unless --fixture)   MODEL (default claude-opus-5-5)
//       CARDS    "all" | comma-separated names/ids | empty = stale cards only (oldest first)
//       STALE_DAYS (default 30)   MAX_CARDS (default 8 per run, caps cost)
// Flags: --fixture <file.json>  skip the API; the file maps card id/name -> replacement card (for tests)
//        --dry-run              don't write files
// Outputs (GitHub Actions): changed, needs_review, summary file update_summary.md

import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { validateCard, EARN_KEYS, BENEFIT_CATS } from "./validate.mjs";

const ROOT = new URL("../", import.meta.url);
const P = (f) => new URL(f, ROOT);
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const MODEL = process.env.MODEL || "claude-opus-5-5";
const STALE_DAYS = Number(process.env.STALE_DAYS || 30);
const MAX_CARDS = Number(process.env.MAX_CARDS || 8);
const TODAY = new Date().toISOString().slice(0, 10);
const fixture = opt("--fixture") ? JSON.parse(readFileSync(opt("--fixture"), "utf8")) : null;

const readJson = (f, d) => { try { return JSON.parse(readFileSync(P(f), "utf8")); } catch { return d; } };
const db = readJson("data/cards.json");
const changelog = readJson("data/changelog.json", []);

// ---------- choose targets ----------
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const findCard = (q) => db.cards.find(c => c.id === q || norm(c.name) === norm(q) || (c.aliases || []).some(a => norm(a) === norm(q)));

const wantedPath = P("data/wanted_cards.txt");
const wanted = existsSync(wantedPath)
  ? readFileSync(wantedPath, "utf8").split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#")) : [];
const newNames = wanted.filter(n => !findCard(n));

const daysOld = (c) => c.verified ? (Date.parse(TODAY) - Date.parse(c.verified)) / 864e5 : Infinity;
let existingTargets;
const sel = (process.env.CARDS || "").trim();
if (sel.toLowerCase() === "all") existingTargets = [...db.cards];
else if (sel) existingTargets = sel.split(",").map(s => s.trim()).filter(Boolean).map(q => findCard(q) || (newNames.push(q), null)).filter(Boolean);
else existingTargets = db.cards.filter(c => daysOld(c) >= STALE_DAYS).sort((a, b) => daysOld(b) - daysOld(a));
existingTargets = existingTargets.slice(0, Math.max(0, MAX_CARDS - newNames.length));
const targets = [...newNames.map(n => ({ isNew: true, name: n })), ...existingTargets.map(c => ({ isNew: false, card: c }))].slice(0, MAX_CARDS);
console.log(`Targets (${targets.length}): ${targets.map(t => t.isNew ? "+" + t.name : t.card.name).join("; ") || "none"}`);

// ---------- research ----------
const SCHEMA_HELP = `Return ONE JSON object with exactly these fields:
{
 "id": "lowercase-hyphen-slug", "name": "official product name", "issuer": "bank", "network": "Visa|Mastercard|Amex|Discover",
 "annual_fee": number (USD, current), "points_value_cpp": number (a fair cents-per-point value for the currency; 1 for cash back),
 "foreign_fee_pct": number (0 if none), "reward_unit": "points" | "cash", "aliases": ["short names people use"],
 "earn": { "<key>": { "rate": number, "note": "optional short condition" } },   // keys allowed: ${EARN_KEYS.join(", ")}. "other" is REQUIRED (the catch-all rate). Use *_portal keys for rates that apply only when booking through the issuer's travel portal.
 "benefits": [ { "category": one of ${BENEFIT_CATS.join(", ")}, "title": "short", "detail": "1-2 sentences with the key limits/conditions (primary vs secondary, caps, exclusions, who must enroll)", "strength": integer 1-5 } ],
 "plays": [ { "category": "a benefit or earn category", "text": "one practical instruction a traveller can act on" } ],
 "sources": ["https URLs of the official pages you actually used"]
}
strength: 5 = best-in-class / primary coverage / major perk, 4 = strong, 3 = moderate or secondary coverage, 2 = minor, 1 = trivial.`;

const SYSTEM = `You maintain the benefit database for a personal travel-card app. Research the requested credit card on the web.
Rules:
- Primary sources are the issuer's own pages and the card's Guide to Benefits / terms. Use third-party sites only to locate the official page.
- Include only facts you verified on a source you opened. If you cannot verify something, leave it out. Never guess dollar limits.
- Be precise about rental car coverage: say whether it is PRIMARY or SECONDARY, whether it is free or paid per rental, and notable exclusions.
- Describe the card as currently offered (current annual fee and earn rates). Note if the product has been discontinued in "benefits" only if the issuer says so.
- Output ONLY the JSON object, no prose, no markdown fences.
${SCHEMA_HELP}`;

async function research(target) {
  if (fixture) {
    const key = target.isNew ? target.name : target.card.id;
    const hit = fixture[key] || fixture[target.isNew ? target.name : target.card.name];
    if (!hit) throw new Error("fixture has no entry for " + key);
    return JSON.parse(JSON.stringify(hit));
  }
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const base = target.isNew
    ? `Research this card and produce its entry from scratch: "${target.name}".`
    : `Re-verify this card against current official sources and return its corrected full entry. Keep what is still accurate, fix anything outdated, and add any important benefit that is missing. Current entry:\n${JSON.stringify(stripMeta(target.card))}`;
  const messages = [{ role: "user", content: base }];
  for (let turn = 0; turn < 6; turn++) {
    const stream = client.beta.messages.stream({
      model: MODEL, max_tokens: 16000, system: SYSTEM, messages,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium" },
      tools: [
        { type: "web_search_20260318", name: "web_search", max_uses: 8 },
        { type: "web_fetch_20260318", name: "web_fetch", max_uses: 6 }
      ]
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    if (msg.stop_reason === "refusal") throw new Error("model refused");
    if (msg.stop_reason === "max_tokens") throw new Error("response cut off (max_tokens)");
    const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("\n");
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("no JSON in response");
    return JSON.parse(m[0]);
  }
  throw new Error("too many pause_turn continuations");
}
const stripMeta = ({ verified, ...rest }) => rest;

// ---------- diff ----------
const bKey = (b) => `${b.category}::${norm(b.title)}`;
function diffCards(o, n) {
  const notes = []; let review = false;
  if (!o) return { notes: [`added ${n.name}`], review: false };
  if (o.annual_fee !== n.annual_fee) { notes.push(`annual fee $${o.annual_fee} -> $${n.annual_fee}`); review = true; }
  if (o.foreign_fee_pct !== n.foreign_fee_pct) { notes.push(`foreign fee ${o.foreign_fee_pct}% -> ${n.foreign_fee_pct}%`); if (n.foreign_fee_pct > o.foreign_fee_pct) review = true; }
  for (const k of new Set([...Object.keys(o.earn || {}), ...Object.keys(n.earn || {})])) {
    const a = o.earn && o.earn[k] && o.earn[k].rate, b = n.earn && n.earn[k] && n.earn[k].rate;
    if (a !== b) { notes.push(`${k} earn ${a ?? "none"} -> ${b ?? "none"}`); if (b == null || (a != null && b < a)) review = true; }
  }
  const om = new Map((o.benefits || []).map(b => [bKey(b), b])), nm = new Map((n.benefits || []).map(b => [bKey(b), b]));
  for (const [k, b] of nm) {
    if (!om.has(k)) notes.push(`new benefit: ${b.title}`);
    else if (om.get(k).strength !== b.strength) { notes.push(`${b.title}: strength ${om.get(k).strength} -> ${b.strength}`); if (b.strength <= om.get(k).strength - 2) review = true; }
    else if (om.get(k).detail !== b.detail) notes.push(`updated terms: ${b.title}`);
  }
  for (const [k, b] of om) if (!nm.has(k)) { notes.push(`removed benefit: ${b.title}`); review = true; }
  if ((o.benefits || []).length >= 4 && (n.benefits || []).length < (o.benefits || []).length / 2) review = true;
  return { notes, review };
}

// ---------- run ----------
const summary = []; const failures = []; let anyReview = false; let changedCount = 0;
for (const t of targets) {
  const label = t.isNew ? t.name : t.card.name;
  try {
    const fresh = await research(t);
    if (!t.isNew) { fresh.id = t.card.id; }                       // ids are stable
    fresh.sources = [...new Set((fresh.sources || []).filter(u => typeof u === "string" && u.startsWith("https://")))];
    if (!fresh.sources.length) throw new Error("no sources cited, refusing to mark as verified");
    fresh.verified = TODAY;
    const errs = validateCard(fresh);
    if (errs.length) throw new Error("invalid: " + errs.slice(0, 4).join("; "));
    if (t.isNew && db.cards.some(c => c.id === fresh.id)) throw new Error(`id ${fresh.id} already exists`);
    if (!t.isNew && t.card.reward_unit && !fresh.reward_unit) fresh.reward_unit = t.card.reward_unit;

    const { notes, review } = diffCards(t.isNew ? null : t.card, fresh);
    const idx = db.cards.findIndex(c => c.id === fresh.id);
    if (idx >= 0) db.cards[idx] = fresh; else db.cards.push(fresh);
    const meaningful = notes.length > 0;
    if (meaningful) {
      changelog.unshift({ date: TODAY, card: fresh.name, summary: notes.slice(0, 6), ...(review ? { needs_review: true } : {}) });
      changedCount++; if (review) anyReview = true;
    }
    summary.push(`- **${fresh.name}**: ${meaningful ? notes.join("; ") : "verified, no changes"}${review ? "  (needs review)" : ""}`);
    console.log(`OK   ${label}: ${meaningful ? notes.join("; ") : "no changes"}`);
  } catch (err) {
    failures.push(`${label}: ${err.message}`);
    summary.push(`- **${label}**: FAILED, left unchanged (${err.message})`);
    console.error(`FAIL ${label}: ${err.message}`);
  }
}

// ---------- write ----------
const anythingVerified = targets.length - failures.length > 0;
if (!flag("--dry-run") && anythingVerified) {
  db.updated = TODAY;
  if (db.cards.some(c => c.verified)) delete db.note;
  writeFileSync(P("data/cards.json"), JSON.stringify(db, null, 2) + "\n");
  writeFileSync(P("data/changelog.json"), JSON.stringify(changelog.slice(0, 200), null, 2) + "\n");
  // drop wanted-list lines that are now in the catalogue
  if (existsSync(wantedPath)) {
    const kept = readFileSync(wantedPath, "utf8").split("\n").filter(l => { const s = l.trim(); return !s || s.startsWith("#") || !findCard(s); });
    writeFileSync(wantedPath, kept.join("\n"));
  }
}
const body = `## Card benefit update ${TODAY}\n\n${summary.join("\n") || "Nothing to do."}\n${failures.length ? `\n${failures.length} card(s) failed and were left as they were.\n` : ""}`;
writeFileSync(P("update_summary.md"), body);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${anythingVerified}\nneeds_review=${anyReview}\nfailures=${failures.length}\n`);
console.log(`\nDone: ${targets.length - failures.length} verified, ${changedCount} changed, ${failures.length} failed, needs_review=${anyReview}`);
if (targets.length && failures.length === targets.length) process.exit(1);
