const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../official-rules.js");

function fixture() {
  return {
    terms: {
      beneficial: [{ name: "Hasted", id: "se-hasted", text: "An extra action", page: "Book p.1" }],
      harmful: [{ name: "Stunned", id: "se-stunned", text: "Spend an action", badge: "Ruling R-1" }],
    },
    reference_groups: [
      { title: "Weapon Keywords", id: "keywords", notes: [], terms: [
        { name: "Duel Wield", id: "kw-duel-wield", text: "Attack with two weapons" },
      ] },
      { title: "HoT’s and DoT’s", id: "reference-hots-and-dots", page: 143, notes: ["Healing over time", "Damage over time"], terms: [] },
    ],
    sections: [{ key: "tactical", title: "Tactical rules", blocks: [
      { t: "h", x: "Movement", id: "tactical-movement", p: 32 },
      { t: "p", x: "Moving through difficult terrain" },
      { t: "li", x: "First movement option" },
      { t: "li", x: "Second movement option" },
      { t: "p", x: "Final movement note" },
      { t: "h", lvl: 2, x: "Parent topic", id: "parent-topic" },
      { t: "h", lvl: 3, x: "Child topic", id: "child-topic" },
      { t: "p", x: "Child description" },
      { t: "h", lvl: 2, x: "Next topic", id: "next-topic" },
      { t: "p", x: "Unrelated description" },
    ] }],
  };
}

const response = (data) => ({ ok: true, json: async () => data });
const signal = () => new AbortController().signal;

test("searches official entries, aliases and section text", () => {
  const entries = rules.parse(fixture());
  assert.equal(rules.matches(entries, "", ["Dual Wield"])[0].id, "kw-duel-wield");
  assert.equal(rules.matches(entries, "", ["HoTs and DoTs"])[0].id, "reference-hots-and-dots");
  assert.equal(rules.matches(entries, "difficult terrain", null)[0].id, "tactical-movement");
  assert.equal(rules.matches(entries, "", null).some((entry) => entry.section), false);
});

test("preserves official descriptions, notes, section blocks and page references", () => {
  const entries = rules.parse(fixture());
  const hasted = entries.find((entry) => entry.id === "se-hasted");
  assert.deepEqual(hasted.blocks, [{ type: "p", text: "An extra action" }]);
  assert.equal(hasted.page, "Book p.1");
  assert.equal(entries.find((entry) => entry.id === "se-stunned").badge, "Ruling R-1");
  const overTime = entries.find((entry) => entry.id === "reference-hots-and-dots");
  assert.deepEqual(overTime.blocks.map((block) => block.text), ["Healing over time", "Damage over time"]);
  assert.equal(overTime.page, 143);
  const movement = entries.find((entry) => entry.id === "tactical-movement");
  assert.deepEqual(movement.blocks.map((block) => block.type), ["p", "li", "li", "p"]);
  assert.equal(movement.page, 32);
  assert.equal(rules.matches(entries, "second movement option", null)[0].id, "tactical-movement");
  assert.deepEqual(entries.find((entry) => entry.id === "parent-topic").blocks, [
    { type: "h", text: "Child topic" }, { type: "p", text: "Child description" },
  ]);
});

test("retries a failed request and returns official results", async () => {
  let calls = 0;
  const result = await rules.lookup({ cached: null, query: "hasted", selectedNames: null, signal: signal(),
    fetchFn: async () => { calls += 1; if (calls === 1) throw new Error("offline"); return response(fixture()); } });
  assert.equal(calls, 2);
  assert.equal(result.result[0].id, "se-hasted");
  assert.equal(result.reason, null);
});

test("falls back after two failed or malformed responses", async () => {
  let calls = 0;
  const result = await rules.lookup({ cached: null, query: "", selectedNames: null, signal: signal(),
    fetchFn: async () => { calls += 1; return response({}); } });
  assert.equal(calls, 2);
  assert.equal(result.reason, "unavailable");
  assert.deepEqual(result.result, []);
});

test("rechecks a missing rule once before fallback, including with a cached feed", async () => {
  let calls = 0;
  const fetchFn = async () => { calls += 1; return response(fixture()); };
  const missing = await rules.lookup({ cached: null, query: "", selectedNames: ["Missing"], signal: signal(), fetchFn });
  assert.equal(calls, 2);
  assert.equal(missing.reason, "not-found");
  calls = 0;
  const cached = await rules.lookup({ cached: missing.entries, query: "unknown", selectedNames: null, signal: signal(), fetchFn });
  assert.equal(calls, 1);
  assert.equal(cached.reason, "not-found");
});

test("cancelled lookups stop rather than retrying", async () => {
  const controller = new AbortController();
  let calls = 0;
  const pending = rules.lookup({ cached: null, query: "", selectedNames: null, signal: controller.signal,
    fetchFn: async (url, options) => {
      calls += 1;
      return new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    } });
  controller.abort();
  await assert.rejects(pending);
  assert.equal(calls, 1);
});
