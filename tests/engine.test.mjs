import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answer, detectIntents, mentionedCards } from "../engine.js";

const db = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url), "utf8"));
const playbooks = JSON.parse(readFileSync(new URL("../data/playbooks.json", import.meta.url), "utf8"));
const pick = (...ids) => db.cards.filter(c => ids.includes(c.id));

test("rental car: primary coverage beats secondary", () => {
  const owned = pick("chase-freedom-unlimited", "chase-sapphire-preferred", "amex-gold");
  const r = answer("I'm looking to rent a car, which card should I use?", owned, playbooks);
  assert.equal(r.sections[0].intent.id, "car_rental");
  assert.equal(r.sections[0].winner.id, "chase-sapphire-preferred");
  assert.ok(r.sections[0].tips.length > 0);
  assert.ok(r.sections[0].plays.length > 0);
});

test("rental car with only secondary cards flags the gap", () => {
  const owned = pick("chase-freedom-unlimited", "amex-gold");
  const r = answer("renting a car in Florida", owned, playbooks);
  assert.match(r.sections[0].gap || "", /secondary/i);
});

test("dining: highest multiplier wins", () => {
  const owned = pick("chase-sapphire-preferred", "amex-gold", "citi-double-cash");
  const r = answer("dinner tonight", owned, playbooks);
  assert.equal(r.sections[0].winner.id, "amex-gold");
});

test("groceries: supermarket card wins", () => {
  const owned = pick("amex-blue-cash-preferred", "citi-double-cash", "chase-sapphire-preferred");
  const r = answer("buying groceries", owned, playbooks);
  assert.equal(r.sections[0].winner.id, "amex-blue-cash-preferred");
});

test("abroad: a card with a foreign fee never beats one without", () => {
  const owned = pick("citi-double-cash", "chase-sapphire-preferred");
  const r = answer("spending in Japan", owned, playbooks);
  assert.equal(r.sections[0].winner.id, "chase-sapphire-preferred");
});

test("multi-situation question returns several sections", () => {
  const owned = pick("chase-sapphire-preferred", "citi-double-cash");
  const r = answer("rental car in Italy", owned, playbooks);
  const ids = r.sections.map(s => s.intent.id);
  assert.ok(ids.includes("car_rental") && ids.includes("foreign"));
});

test("no cards, unknown question, mentioned card", () => {
  assert.equal(answer("rent a car", [], playbooks).empty, true);
  assert.equal(answer("what is the meaning of life", pick("amex-gold"), playbooks).unknown, true);
  assert.equal(mentionedCards("does my sapphire preferred cover it", db.cards)[0].id, "chase-sapphire-preferred");
});

test("detects word-boundaried keywords only", () => {
  assert.equal(detectIntents("my gasket broke").length, 0);
  assert.equal(detectIntents("fill up with gas")[0].id, "gas");
});

import { matchOcrText } from "../engine.js";
test("OCR text identifies the card, keeps ambiguity visible", () => {
  const a = matchOcrText("CHASE SAPPHIRE RESERVE VISA SIGNATURE 4111", db.cards);
  assert.equal(a[0].card.id, "chase-sapphire-reserve");
  const b = matchOcrText("SAPPHIRE  Chase  ", db.cards);
  assert.ok(b.length >= 2);
  const c = matchOcrText("AMERICAN EXPRESS Platinum Card", db.cards);
  assert.equal(c[0].card.id, "amex-platinum");
  assert.deepEqual(matchOcrText("hello world", db.cards), []);
});

test("the owner's own wallet gives sensible answers", () => {
  const owned = pick("amazon-prime-visa", "chase-freedom-unlimited", "chase-sapphire-preferred", "capital-one-quicksilver", "united-explorer", "capital-one-savorone");
  assert.ok(["chase-sapphire-preferred", "united-explorer"].includes(answer("rent a car", owned, playbooks).sections[0].winner.id));
  assert.equal(answer("buying on amazon", owned, playbooks).sections[0].winner.id, "amazon-prime-visa");
  assert.equal(answer("restaurant dinner", owned, playbooks).sections[0].winner.id, "chase-sapphire-preferred");
});
