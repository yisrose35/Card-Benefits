// Card-matching engine. Pure functions, no DOM, so it runs in the browser and in Node tests.
//
// Given the cards you own and a plain-English question, it works out which situation(s) you
// mean ("rent a car", "hotel abroad"...), scores each owned card for that situation, and returns
// the winner with reasons, plays and generic tips.

export const INTENTS = [
  {
    id: "car_rental", label: "Renting a car",
    keywords: ["rent a car", "rental car", "car rental", "rent car", "renting a car", "rent a vehicle", "rental vehicle", "hertz", "avis", "enterprise", "sixt", "turo", "alamo", "collision damage", "cdw", "ldw", "rental insurance"],
    earnKeys: ["car_rental", "car_rental_portal", "travel"], benefitCats: ["car_rental"], wCov: 1.0, wEarn: 0.4
  },
  {
    id: "flights", label: "Booking a flight",
    keywords: ["flight", "flights", "airfare", "airline", "plane ticket", "fly ", "flying", "delta", "united", "american airlines", "southwest", "jetblue", "checked bag", "baggage fee"],
    earnKeys: ["flights", "flights_portal", "travel"], benefitCats: ["flights", "baggage"], wCov: 0.5, wEarn: 0.9
  },
  {
    id: "hotels", label: "Booking a hotel",
    keywords: ["hotel", "resort", "lodging", "motel", "marriott", "hilton", "hyatt", "airbnb", "vrbo", "book a room", "place to stay", "accommodation", "accommodations"],
    earnKeys: ["hotels", "hotels_portal", "travel"], benefitCats: ["hotels"], wCov: 0.4, wEarn: 0.9
  },
  {
    id: "trip_insurance", label: "Trip protection (delay, cancellation, luggage)",
    keywords: ["trip cancel", "cancellation", "cancel my trip", "delayed", "delay", "lost luggage", "lost bag", "lost baggage", "baggage", "missed connection", "trip insurance", "travel insurance", "interruption", "emergency evacuation", "medical evacuation"],
    earnKeys: [], benefitCats: ["trip_protection", "baggage"], wCov: 1.0, wEarn: 0
  },
  {
    id: "lounge", label: "Airport lounge",
    keywords: ["lounge", "priority pass", "layover", "airport club", "sky club", "centurion"],
    earnKeys: [], benefitCats: ["lounge"], wCov: 1.0, wEarn: 0
  },
  {
    id: "foreign", label: "Spending abroad",
    keywords: ["abroad", "overseas", "international", "foreign", "europe", "outside the us", "outside the u.s", "out of the country", "currency", "foreign transaction", "exchange rate", "japan", "italy", "france", "spain", "mexico", "uk", "london", "paris", "israel", "canada"],
    earnKeys: [], benefitCats: ["foreign_fees"], wCov: 1.0, wEarn: 0
  },
  {
    id: "dining", label: "Dining out",
    keywords: ["restaurant", "dinner", "lunch", "breakfast", "eat out", "eating out", "dining", "takeout", "take out", "food delivery", "doordash", "uber eats", "grubhub", "cafe", "coffee", "bar tab"],
    earnKeys: ["dining"], benefitCats: ["dining"], wCov: 0.2, wEarn: 1.0
  },
  {
    id: "groceries", label: "Groceries",
    keywords: ["grocery", "groceries", "supermarket", "whole foods", "trader joe", "safeway", "kroger", "food shopping"],
    earnKeys: ["groceries"], benefitCats: [], wCov: 0, wEarn: 1.0
  },
  {
    id: "gas", label: "Gas",
    keywords: ["gas station", "gas", "fuel", "petrol", "fill up", "fill-up", "ev charging"],
    earnKeys: ["gas"], benefitCats: [], wCov: 0, wEarn: 1.0
  },
  {
    id: "transit", label: "Transit and rideshare",
    keywords: ["uber", "lyft", "taxi", "train", "subway", "metro", "transit", "amtrak", "parking", "toll", "rideshare", "ride share"],
    earnKeys: ["transit", "travel"], benefitCats: [], wCov: 0, wEarn: 1.0
  },
  {
    id: "streaming", label: "Streaming and subscriptions",
    keywords: ["netflix", "streaming", "spotify", "hulu", "disney+", "disney plus", "subscription", "youtube tv"],
    earnKeys: ["streaming"], benefitCats: [], wCov: 0, wEarn: 1.0
  },
  {
    id: "online", label: "Online shopping",
    keywords: ["amazon", "online shopping", "shop online", "online order", "ebay", "etsy"],
    earnKeys: ["online"], benefitCats: ["purchase_protection"], wCov: 0.3, wEarn: 1.0
  },
  {
    id: "purchases", label: "Big purchase (protection and warranty)",
    keywords: ["laptop", "tv ", "television", "electronics", "appliance", "warranty", "iphone", "expensive", "price protection", "buy a", "big purchase", "furniture", "refrigerator", "camera"],
    earnKeys: ["other"], benefitCats: ["purchase_protection", "extended_warranty"], wCov: 1.0, wEarn: 0.3
  },
  {
    id: "cell_phone", label: "Cell phone protection",
    keywords: ["cell phone", "phone bill", "phone protection", "broken phone", "cracked screen", "phone insurance", "phone plan"],
    earnKeys: ["streaming"], benefitCats: ["cell_phone"], wCov: 1.0, wEarn: 0
  },
  {
    id: "global_entry", label: "Global Entry / TSA PreCheck",
    keywords: ["global entry", "precheck", "tsa", "nexus", "clear plus", "trusted traveler"],
    earnKeys: [], benefitCats: ["global_entry"], wCov: 1.0, wEarn: 0
  },
  {
    id: "general", label: "Everyday spending",
    keywords: ["everything else", "everyday", "anything else", "general purchase", "default card", "best card", "catch-all", "catch all"],
    earnKeys: ["other"], benefitCats: [], wCov: 0, wEarn: 1.0
  }
];

const STRENGTH_LABEL = { 5: "Excellent", 4: "Strong", 3: "Moderate", 2: "Minor", 1: "Minimal", 0: "None" };

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function matchesKeyword(text, kw) {
  // keyword may end in a space to demand a word boundary ("fly ", "tv ")
  const k = kw.trim();
  const re = new RegExp("(^|[^a-z0-9])" + escapeRe(k) + "($|[^a-z0-9])", "i");
  return re.test(text);
}

export function detectIntents(query) {
  const text = String(query || "").toLowerCase();
  const hits = [];
  for (const intent of INTENTS) {
    let score = 0;
    for (const kw of intent.keywords) {
      if (matchesKeyword(text, kw)) score += kw.trim().length > 6 ? 2 : 1;
    }
    if (score > 0) hits.push({ intent, score });
  }
  hits.sort((a, b) => b.score - a.score);
  // "foreign" is a modifier: keep it, but if it is the only hit alongside nothing else, that is fine too.
  return hits.map(h => h.intent);
}

// Which owned cards does the user mention by name?
export function mentionedCards(query, cards) {
  const text = String(query || "").toLowerCase();
  return cards.filter(c => [c.name, ...(c.aliases || [])].some(n => matchesKeyword(text, n.toLowerCase())));
}

function bestBenefits(card, cats) {
  return (card.benefits || []).filter(b => cats.includes(b.category)).sort((a, b) => b.strength - a.strength);
}

function bestEarn(card, intent) {
  let best = null;
  for (const key of intent.earnKeys) {
    const e = card.earn && card.earn[key];
    if (!e) continue;
    const pct = e.rate * (card.points_value_cpp || 1);
    if (!best || pct > best.pct) best = { key, rate: e.rate, pct, note: e.note || "" };
  }
  // fall back to the card's catch-all rate when it is a spending situation
  if (!best && intent.wEarn > 0) {
    const e = card.earn && card.earn.other;
    if (e) best = { key: "other", rate: e.rate, pct: e.rate * (card.points_value_cpp || 1), note: e.note || "" };
  }
  return best;
}

export function scoreCard(card, intent) {
  const benefits = bestBenefits(card, intent.benefitCats);
  const coverage = benefits.length ? benefits[0].strength : 0; // 0-5
  const earn = bestEarn(card, intent);
  const earnPct = earn ? earn.pct : 0;
  const score = intent.wCov * coverage * 2 + intent.wEarn * Math.min(earnPct, 15);
  return { card, intent, benefits, coverage, earn, earnPct, score };
}

function fmtRate(card, earn) {
  if (!earn) return "";
  const where = earn.note ? ` (${earn.note})` : "";
  const pct = Math.round(earn.pct * 10) / 10;
  if (card.reward_unit === "cash") return `Earns ${earn.rate}% cash back${where}.`;
  return `Earns ${earn.rate}x points${where}, worth about ${pct}% back at ${card.points_value_cpp || 1}\u00a2 per point.`;
}

export function rankCards(cards, intent) {
  return cards.map(c => scoreCard(c, intent)).sort((a, b) =>
    b.score - a.score || b.coverage - a.coverage || b.earnPct - a.earnPct || a.card.annual_fee - b.card.annual_fee);
}

export function playsFor(card, intent) {
  const cats = new Set([intent.id, ...intent.benefitCats, ...intent.earnKeys.map(k => k.replace(/_portal$/, ""))]);
  return (card.plays || []).filter(p => cats.has(p.category)).map(p => p.text);
}

export function answer(query, cards, playbooks = { intents: {} }) {
  const out = { query, empty: false, sections: [], mentioned: [], unknown: false, owned: cards.length };
  if (!cards.length) { out.empty = true; return out; }

  let intents = detectIntents(query);
  out.mentioned = mentionedCards(query, cards);
  if (!intents.length) { out.unknown = true; return out; }
  // a rental car abroad is both "car_rental" and "foreign": keep at most 3 situations
  intents = intents.slice(0, 3);

  for (const intent of intents) {
    const ranked = rankCards(cards, intent);
    const top = ranked[0];
    const second = ranked[1];
    const hasAnyEdge = top.coverage > 0 || (top.earn && intent.wEarn > 0);
    const reasons = top.benefits.slice(0, 3).map(b => ({ title: b.title, detail: b.detail, strength: b.strength, label: STRENGTH_LABEL[b.strength] }));
    const earnLine = intent.wEarn > 0 ? fmtRate(top.card, top.earn) : "";
    const plays = playsFor(top.card, intent);
    const tips = (playbooks.intents && (playbooks.intents[intent.id] || playbooks.intents[intent.id === "foreign" ? "foreign" : intent.id])) || [];

    // Is there a trade-off worth flagging? (best coverage vs. best earn)
    let tradeoff = null;
    if (intent.wCov > 0 && intent.wEarn > 0 && ranked.length > 1) {
      const bestCov = [...ranked].sort((a, b) => b.coverage - a.coverage)[0];
      const bestErn = [...ranked].sort((a, b) => b.earnPct - a.earnPct)[0];
      if (bestCov.card.id !== bestErn.card.id && bestCov.coverage > bestErn.coverage && bestErn.earnPct > bestCov.earnPct + 1) {
        tradeoff = `${bestErn.card.name} earns more (${Math.round(bestErn.earnPct * 10) / 10}% vs ${Math.round(bestCov.earnPct * 10) / 10}%), but ${bestCov.card.name} has stronger protection.`;
      }
    }

    let gap = null;
    if (intent.wCov >= 1 && top.coverage === 0) gap = `None of your cards list a benefit for this. Check your cards' benefit guides, or consider adding a card that covers it.`;
    else if (intent.id === "car_rental" && top.coverage > 0 && top.coverage <= 3) gap = `Your best option here is secondary coverage, so it only pays what your own auto insurance does not.`;

    out.sections.push({
      intent: { id: intent.id, label: intent.label },
      winner: { id: top.card.id, name: top.card.name, issuer: top.card.issuer, annual_fee: top.card.annual_fee, verified: top.card.verified || null },
      confident: hasAnyEdge,
      reasons, earnLine, plays, tips, tradeoff, gap,
      runnerUp: second && second.score > 0 ? { tie: second.score === top.score, name: second.card.name, why: (second.benefits[0] ? second.benefits[0].title : (second.earn ? `${second.earn.rate}x` : "")) } : null,
      ranking: ranked.map(r => ({ id: r.card.id, name: r.card.name, score: Math.round(r.score * 10) / 10, coverage: r.coverage, earnPct: Math.round(r.earnPct * 10) / 10 }))
    });
  }
  return out;
}

// One short text paragraph for notifications / plain output.
export function summarize(res) {
  if (res.empty) return "Add your cards first, then ask me again.";
  if (res.unknown) return "I'm not sure what you're buying. Try 'rent a car', 'book a hotel abroad', or 'dinner tonight'.";
  return res.sections.map(s => `${s.intent.label}: use ${s.winner.name}.`).join(" ");
}

// ---------------------------------------------------------------------------
// Card identification from text read off a photo (OCR). Runs on-device.
// Returns the catalogue cards whose name words appear in the text, best first.
// ---------------------------------------------------------------------------
const STOP = new Set(["card", "the", "american", "express", "credit", "visa", "mastercard", "amex", "bank", "of", "from", "by", "world", "elite", "signature", "rewards", "cash", "wells", "fargo", "capital", "one", "chase", "citi", "united", "delta"]);

function words(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9+ ]+/g, " ").split(/\s+/).filter(Boolean);
}

export function matchOcrText(text, cards, limit = 3) {
  const hay = " " + words(text).join(" ") + " ";
  const hayWords = new Set(words(text));
  const scored = [];
  for (const card of cards) {
    // 1. whole name or alias appears => strong signal
    let score = 0;
    for (const n of [card.name, ...(card.aliases || [])]) {
      const w = words(n).join(" ");
      if (w && hay.includes(" " + w + " ")) score = Math.max(score, 0.95);
    }
    // 2. distinctive words of the name
    const sig = [...new Set(words(card.name).filter(w => !STOP.has(w)))];
    if (sig.length) {
      const found = sig.filter(w => hayWords.has(w)).length;
      score = Math.max(score, (found / sig.length) * 0.85);
    }
    // 3. issuer / network hints nudge ties
    if (score > 0 && words(card.issuer).some(w => !STOP.has(w) && hayWords.has(w))) score += 0.05;
    if (score >= 0.4) scored.push({ card, score: Math.min(score, 1) });
  }
  scored.sort((a, b) => b.score - a.score);
  // "Sapphire" alone matches Preferred and Reserve equally; keep the ambiguity visible.
  return scored.slice(0, limit);
}
