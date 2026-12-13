// Optional Claude features, called straight from the browser with the key YOU paste in Settings.
// The key lives only in this device's localStorage. This app has no build step, so it calls the
// Messages API over fetch rather than bundling the SDK.

const URL_MESSAGES = "https://api.anthropic.com/v1/messages";
export const DEFAULT_MODEL = "claude-opus-5-5";

async function call({ apiKey, model, system, content, maxTokens = 2000 }) {
  const res = await fetch(URL_MESSAGES, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: model || DEFAULT_MODEL,
      max_tokens: maxTokens,
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content }]
    })
  });
  if (!res.ok) {
    let msg = `Claude API error ${res.status}`;
    try { const j = await res.json(); if (j.error && j.error.message) msg += `: ${j.error.message}`; } catch {}
    if (res.status === 401) msg = "Your Claude API key was rejected. Check it in Settings.";
    if (res.status === 429) msg = "Claude is rate limited right now. Try again in a moment.";
    throw new Error(msg);
  }
  const j = await res.json();
  if (j.stop_reason === "refusal") throw new Error("Claude declined this request.");
  return (j.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim();
}

function extractJson(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Claude did not return JSON.");
  return JSON.parse(m[0]);
}

// Free-form question, grounded in the user's cards + what the local engine already concluded.
export async function askClaude({ apiKey, model, question, cards, local }) {
  const slim = cards.map(c => ({
    name: c.name, annual_fee: c.annual_fee, foreign_fee_pct: c.foreign_fee_pct, earn: c.earn,
    benefits: (c.benefits || []).map(b => ({ category: b.category, title: b.title, detail: b.detail })),
    plays: c.plays, verified: c.verified
  }));
  const system = [
    "You advise a traveller on which of THEIR credit cards to use for a purchase.",
    "Use ONLY the card data supplied. If the data does not cover something, say so plainly and tell them to check the card's Guide to Benefits; never invent benefits, limits or coverage terms.",
    "Cards marked verified: null come from unverified seed data. Mention that once, briefly, when you rely on one.",
    "Answer format: first line = which card and why in one sentence. Then 2-4 short bullets of specifics. Then a 'Plays' section with practical steps (e.g. decline the rental company's CDW, charge the full amount to the card). Keep it under 180 words. Plain text, no tables."
  ].join(" ");
  const content = `Question: ${question}\n\nMy cards (JSON):\n${JSON.stringify(slim)}\n\nThe app's own rule-based analysis already suggested: ${JSON.stringify(local || [])}`;
  return call({ apiKey, model, system, content, maxTokens: 1500 });
}

// Identify which card(s) are in a photo. The image is sent once and not stored.
export async function identifyCardPhoto({ apiKey, model, imageBase64, mediaType = "image/jpeg", catalogue }) {
  const system = [
    "You identify which credit card PRODUCT is shown in a photo, from the card's printed name, logo, issuer and design.",
    "Never read out, repeat or return any card number, expiry date, CVV, cardholder name or signature. If you can see them, ignore them.",
    "Choose from the catalogue when the card matches one; otherwise give your best name for it and set id to null.",
    "Reply with ONLY a JSON object: {\"matches\":[{\"id\":string|null,\"name\":string,\"confidence\":number between 0 and 1}],\"note\":string}. At most 3 matches, best first. If it is not a payment card, return an empty matches array."
  ].join(" ");
  const content = [
    { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
    { type: "text", text: `Catalogue (id: name):\n${catalogue.map(c => `${c.id}: ${c.name}`).join("\n")}` }
  ];
  const text = await call({ apiKey, model, system, content, maxTokens: 800 });
  const j = extractJson(text);
  return { matches: (j.matches || []).slice(0, 3), note: j.note || "" };
}
