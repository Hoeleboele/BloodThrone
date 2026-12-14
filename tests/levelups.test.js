const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

async function appWithCampaign(heroStates = {}) {
  const root = path.join(__dirname, "..");
  const elements = {};
  function element(id) {
    if (!elements[id]) {
      elements[id] = {
        listeners: {}, dataset: {}, hidden: false, value: "", innerHTML: "",
        addEventListener(name, fn) { this.listeners[name] = fn; },
        setAttribute() {}, querySelectorAll() { return []; }, contains() { return false; },
      };
    }
    return elements[id];
  }
  const campaign = { id: "test", name: "Test", heroes: heroStates, created: 1, updated: 1 };
  let saved = JSON.stringify({ version: 2, campaigns: [campaign] });
  const location = {
    hash: "#/c/test/strategy/phase",
    replace(hash) { this.hash = hash; },
  };
  const window = { listeners: {}, scrollY: 0, scrollTo() {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  const context = vm.createContext({
    document: { getElementById: element, title: "" },
    window, location, console, clearTimeout() {}, setTimeout() {},
    localStorage: { getItem() { return saved; }, setItem(key, value) { saved = value; } },
    fetch: async (url) => ({
      ok: true,
      json: async () => JSON.parse(fs.readFileSync(path.join(root, url.split("?")[0]), "utf8")),
    }),
  });
  for (const file of ["rules-reference.js", "official-rules.js", "strategic-flow.js", "scenario-flow.js", "app.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }
  await new Promise((resolve) => setImmediate(resolve));
  const app = element("app");
  return {
    app, location, window,
    route(hash) { location.hash = hash; window.listeners.hashchange(); },
    click(action) {
      const target = { dataset: { action }, closest(selector) { return selector === "[data-action]" ? this : null; } };
      app.listeners.click({ target });
    },
    change(dataset, value) { app.listeners.change({ target: { dataset, value } }); },
    saved() { return JSON.parse(saved).campaigns[0].heroes; },
  };
}

test("campaign tab menu toggles and closes on selection, outside click and Escape", async () => {
  const { app, window } = await appWithCampaign();
  let expanded = "false";
  let open = false;
  let focused = false;
  const toggle = {
    getAttribute() { return expanded; },
    setAttribute(name, value) { expanded = value; },
    focus() { focused = true; },
  };
  const tabs = { classList: {
    toggle(name, value) { open = value; },
    remove() { open = false; },
  } };
  app.querySelector = (selector) => selector === ".strategy-menu-toggle" ? toggle : tabs;
  const click = (type) => window.listeners.click({
    target: { closest(selector) {
      if (type === "toggle" && selector === ".strategy-menu-toggle") return toggle;
      if (type === "link" && (selector === ".strategy-tabs" || selector === ".strategy-tabs a")) return tabs;
      return null;
    } },
  });
  click("toggle");
  assert.equal(expanded, "true");
  assert.equal(open, true);
  click("link");
  assert.equal(expanded, "false");
  assert.equal(open, false);
  click("toggle");
  click("outside");
  assert.equal(expanded, "false");
  click("toggle");
  window.listeners.keydown({ key: "Escape" });
  assert.equal(expanded, "false");
  assert.equal(open, false);
  assert.equal(focused, true);
});

test("level-up tab tracks eligible heroes, choices, navigation and saved progress", async () => {
  const app = await appWithCampaign({
    "kar-bjornson": { boosts: { level_1: "might" } },
    "ajax-aurelius": { xp: 100 },
    amara: { level: 2 },
  });
  assert.match(app.app.innerHTML, /Level-ups \(2\)/);
  assert.match(app.app.innerHTML, /class="levelup-badge".*?>2<\/span>.*?2 heroes need level-up attention/);
  app.route("#/c/test/strategy/levelups");
  assert.match(app.app.innerHTML, /Ajax Aurelius/);
  app.click("level-up");
  assert.match(app.app.innerHTML, /Level 2 – Class Feat/);
  app.click("next-levelup-hero");
  assert.match(app.app.innerHTML, /Amara/);
  app.change({ field: "feat", level: "2" }, "Skillful Counters");
  assert.match(app.app.innerHTML, /Ajax Aurelius/);
  assert.match(app.app.innerHTML, /Level-ups \(1\)/);
  assert.match(app.app.innerHTML, /class="levelup-badge".*?>1<\/span>.*?1 hero needs level-up attention/);
  app.change({ field: "feat", level: "2" }, "Shield Adept");
  assert.equal(app.location.hash, "#/c/test/strategy/phase");
  app.route(app.location.hash);
  assert.doesNotMatch(app.app.innerHTML, /Level-ups \(/);
  assert.doesNotMatch(app.app.innerHTML, /class="levelup-badge"/);
  assert.equal(app.saved()["ajax-aurelius"].feats.level_2, "Shield Adept");
  assert.equal(app.saved().amara.feats.level_2, "Skillful Counters");
});

test("a gifted level-one boost makes the tab available until chosen", async () => {
  const app = await appWithCampaign();
  assert.match(app.app.innerHTML, /Level-ups \(1\)/);
  app.route("#/c/test/strategy/levelups");
  assert.match(app.app.innerHTML, /Kar Bjornson/);
  app.change({ field: "boost", slot: "level_1" }, "constitution");
  assert.equal(app.location.hash, "#/c/test/strategy/phase");
  assert.equal(app.saved()["kar-bjornson"].boosts.level_1, "constitution");
});

test("horizontal swipes navigate while vertical gestures and controls do not", async () => {
  const app = await appWithCampaign({
    "kar-bjornson": { boosts: { level_1: "might" } },
    "ajax-aurelius": { xp: 100 },
    amara: { level: 2 },
  });
  app.route("#/c/test/strategy/levelups");
  function swipe(x, y, control = false) {
    const target = { closest(selector) { return selector === ".levelup-panel" || control; } };
    app.app.listeners.touchstart({ target, touches: [{ clientX: 150, clientY: 100 }] });
    app.app.listeners.touchend({ changedTouches: [{ clientX: x, clientY: y }] });
  }
  swipe(90, 200);
  assert.match(app.app.innerHTML, /Ajax Aurelius/);
  swipe(50, 100, true);
  assert.match(app.app.innerHTML, /Ajax Aurelius/);
  swipe(50, 105);
  assert.match(app.app.innerHTML, /Amara/);
  swipe(150, 100);
  assert.match(app.app.innerHTML, /Amara/);
});
