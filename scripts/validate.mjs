// Schema checks for data/cards.json. Used by the updater (to refuse malformed model output)
// and by CI / `npm test` (to refuse malformed commits).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const EARN_KEYS = ["flights", "flights_portal", "hotels", "hotels_portal", "car_rental", "car_rental_portal", "travel", "dining", "groceries", "gas", "transit", "streaming", "drugstore", "online", "rent", "other"];
export const BENEFIT_CATS = ["car_rental", "trip_protection", "baggage", "lounge", "foreign_fees", "purchase_protection", "extended_warranty", "cell_phone", "global_entry", "hotels", "flights", "dining", "transit", "general"];

const isStr = (v, max = 600) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const isNum = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

export function validateCard(c) {
  const e = [];
  if (!c || typeof c !== "object") return ["card is not an object"];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id || "")) e.push("id must be a lowercase-hyphen slug");
  if (!isStr(c.name, 80)) e.push("name missing");
  if (!isStr(c.issuer, 60)) e.push("issuer missing");
  if (!isStr(c.network, 30)) e.push("network missing");
  if (!isNum(c.annual_fee, 0, 2000)) e.push("annual_fee must be 0-2000");
  if (!isNum(c.points_value_cpp, 0.5, 5)) e.push("points_value_cpp must be 0.5-5");
  if (!isNum(c.foreign_fee_pct, 0, 10)) e.push("foreign_fee_pct must be 0-10");
  if (c.aliases !== undefined && !(Array.isArray(c.aliases) && c.aliases.every(a => isStr(a, 60)))) e.push("aliases must be strings");
  if (!c.earn || typeof c.earn !== "object" || !Object.keys(c.earn).length) e.push("earn missing");
  else for (const [k, v] of Object.entries(c.earn)) {
    if (!EARN_KEYS.includes(k)) e.push(`unknown earn key '${k}'`);
    else if (!v || !isNum(v.rate, 0, 20)) e.push(`earn.${k}.rate must be 0-20`);
    else if (v.note !== undefined && !isStr(v.note, 200)) e.push(`earn.${k}.note invalid`);
  }
  if (c.earn && !c.earn.other) e.push("earn.other (catch-all rate) is required");
  if (!Array.isArray(c.benefits)) e.push("benefits must be an array");
  else c.benefits.forEach((b, i) => {
    if (!BENEFIT_CATS.includes(b.category)) e.push(`benefits[${i}] unknown category '${b.category}'`);
    if (!isStr(b.title, 140)) e.push(`benefits[${i}].title missing`);
    if (!isStr(b.detail, 600)) e.push(`benefits[${i}].detail missing or too long`);
    if (!Number.isInteger(b.strength) || b.strength < 1 || b.strength > 5) e.push(`benefits[${i}].strength must be integer 1-5`);
  });
  if (c.plays !== undefined) {
    if (!Array.isArray(c.plays)) e.push("plays must be an array");
    else c.plays.forEach((p, i) => { if (!isStr(p.category, 40) || !isStr(p.text, 500)) e.push(`plays[${i}] invalid`); });
  }
  if (!Array.isArray(c.sources) || !c.sources.every(u => /^https:\/\//.test(u))) e.push("sources must be https URLs");
  if (c.verified !== null && !/^\d{4}-\d{2}-\d{2}$/.test(c.verified || "")) e.push("verified must be YYYY-MM-DD or null");
  if (c.reward_unit !== undefined && !["cash", "points"].includes(c.reward_unit)) e.push("reward_unit must be cash or points");
  return e;
}

export function validateDb(db) {
  const errs = [];
  if (!db || !Array.isArray(db.cards)) return ["cards array missing"];
  const ids = new Set();
  db.cards.forEach(c => {
    if (ids.has(c.id)) errs.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    validateCard(c).forEach(m => errs.push(`${c.id || "?"}: ${m}`));
  });
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url), "utf8"));
  const errs = validateDb(db);
  if (errs.length) { console.error(errs.map(m => " - " + m).join("\n")); process.exit(1); }
  console.log(`cards.json OK (${db.cards.length} cards)`);
}
