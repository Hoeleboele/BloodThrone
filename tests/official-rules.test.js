const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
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
  assert.equal(rules.matches(entries, "", ["Movement"])[0].id, "tactical-movement");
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

test("shows local results immediately, adds official results and safely retains recent searches", async () => {
  const root = path.join(__dirname, "..");
  const elements = {};
  function element(id) {
    if (!elements[id]) {
      elements[id] = {
        listeners: {}, dataset: {}, hidden: false, value: "", innerHTML: "", textContent: "",
        addEventListener(name, fn) { this.listeners[name] = fn; },
        setAttribute() {}, focus() {}, showModal() { this.open = true; }, close() { this.open = false; },
      };
    }
    return elements[id];
  }
  const storage = new Map();
  const officialRequests = [];
  const document = {
    getElementById: element, title: "", documentElement: { dataset: {} },
  };
  const window = { addEventListener() {}, scrollY: 0, scrollTo() {} };
  const context = vm.createContext({
    document, window, location: { hash: "" }, console, AbortController, DOMException,
    setTimeout, clearTimeout,
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); },
    },
    fetch(url, options = {}) {
      if (!url.startsWith("http")) {
        return Promise.resolve({
          ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, url.split("?")[0]), "utf8")),
        });
      }
      return new Promise((resolve, reject) => {
        officialRequests.push({ resolve, signal: options.signal });
        options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    },
  });
  for (const file of ["rules-reference.js", "official-rules.js", "strategic-flow.js", "scenario-flow.js", "app.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }
  await new Promise((resolve) => setImmediate(resolve));

  element("reference-btn").listeners.click();
  assert.match(element("reference-results").innerHTML, /<h4>Armored<\/h4>/);
  assert.match(element("reference-results").innerHTML, /src="icons\/Damage%20Reduction\.png"/);
  assert.equal(officialRequests.length, 1);
  const official = fixture();
  official.terms.beneficial[0].text = '#Damage Dice, #move action and #Standard Actions; #Unknown and #42. <img src=x onerror="alert(1)">';
  const resultTokens = ["ExplosionDice", "BlckExplosionDice", "SkullDice", "ANCHOR", "SwirlDice", "UnluckyDice",
    "SwordDice", "TwoSwordDice", "TwoSwordDice_REDIcon", "ThreeSwordDice", "ShieldDice", "TwoShieldDice",
    "TwoShieldsDice", "ThreeShieldDice", "DamageDice", "ActionDice", "RawDice"];
  official.sections[0].blocks.push(...resultTokens.map((token) => ({ t: "li", x: `#${token} = Result.` })));
  official.sections[0].blocks.push({ t: "p",
    x: "Result. Roll 2 #ActionDice and 1 #DamageDice. Replace 3 #DamageDice with #RawDice. #TwoShieldsDice negates #TwoSwordDice or #TwoSwordDice_REDIcon." });
  officialRequests[0].resolve(response(official));
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(element("reference-results").innerHTML, /Official Blood Throne rules/);
  assert.match(element("reference-results").innerHTML, /<h4>Armored<\/h4>/);
  assert.match(element("reference-results").innerHTML, /<h4>Hasted<\/h4>/);
  assert.match(element("reference-results").innerHTML, /<p><img class="rule-icon" src="icons\/Damage%20Dice\.png" alt="Damage Dice" title="Damage Dice">, <img class="rule-icon" src="icons\/Move%20Action\.png" alt="move action" title="move action"> and <img class="rule-icon" src="icons\/Standard%20Action\.png" alt="Standard Actions" title="Standard Actions">; #Unknown and #42\. &lt;img/);
  assert.doesNotMatch(element("reference-results").innerHTML, /<img src=x/);

  element("reference-search").value = "Result.";
  element("reference-search").listeners.input();
  await new Promise((resolve) => setTimeout(resolve, 320));
  const results = element("reference-results").innerHTML;
  for (const token of resultTokens) assert.ok(!results.includes(`#${token}`), token);
  for (const file of ["Explosion.png", "Black%20Explosion.png", "Skull.png", "Swirl.png", "Unlucky.png",
    "anchor.svg", "sword.svg", "sword-red.svg", "shield.svg", "Damage%20Dice.png", "Action%20Dice.png", "Raw%20Dice.png"]) {
    assert.ok(results.includes(`src="icons/${file}"`), file);
    assert.ok(fs.existsSync(path.join(root, "icons", decodeURIComponent(file))), file);
  }
  assert.match(results, /aria-label="Two red swords"/);
  assert.match(results, /aria-label="Three shields"/);
  assert.match(results, /Roll 2 <img class="rule-icon" src="icons\/Action%20Dice\.png"/);
  assert.match(results, /Replace 3 <img class="rule-icon" src="icons\/Damage%20Dice\.png"/);

  element("reference-dialog").listeners.click({ target: { closest(selector) {
    return selector === "[data-reference]" ? { dataset: { reference: "dual-wield" } } : null;
  } } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(element("reference-all").hidden, false);
  assert.match(element("reference-results").innerHTML, /<h4>Dual Wield<\/h4>/);
  assert.match(element("reference-results").innerHTML, /<h4>Duel Wield<\/h4>/);

  const search = element("reference-search");
  search.value = '<img src=x onerror="alert(1)">';
  search.listeners.input();
  assert.match(element("reference-results").innerHTML, /No matching local rules found; checking official rules/);
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.match(element("reference-recent").innerHTML, /&lt;img/);
  assert.doesNotMatch(element("reference-recent").innerHTML, /<img/);
  assert.deepEqual(JSON.parse(storage.get("blood-throne-recent-rule-searches")), [search.value, "Result."]);

  element("reference-recent").listeners.click({ target: { closest(selector) {
    return selector === "[data-reference-query]" ? { dataset: { referenceQuery: search.value } } : null;
  } } });
  assert.equal(search.value, '<img src=x onerror="alert(1)">');
  element("reference-dialog").listeners.close();
});
