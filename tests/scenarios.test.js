const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const scenarios = require("../scenarios.json");

test("catalogue includes all plot scenarios, side quests and expansion encounters", () => {
  assert.equal(scenarios.length, 35);
  assert.deepEqual(scenarios.filter((s) => s.plot).map((s) => s.plot), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length);
  for (const scenario of scenarios) {
    assert.ok(scenario.rules.some((rule) => rule.startsWith("Scenario Objectives:")), scenario.title);
    assert.ok(scenario.monsters.length, scenario.title);
    assert.ok(fs.existsSync(path.join(__dirname, "..", scenario.map)), scenario.title);
  }
});

test("extracts cross-volume scenarios and special monster trackers", () => {
  const captives = scenarios.find((s) => s.title === "Free the Captives 2");
  assert.equal(captives.part, 2);
  assert.equal(captives.page, 1);
  assert.equal(captives.checks.length, 6);
  assert.ok(captives.rules.some((rule) => rule.includes("106-107 Blood Throne Rulebook")));
  const raid = scenarios.find((s) => s.title === "Supply Depot Raid 3");
  assert.equal(raid.part, 3);
  assert.equal(raid.page, 2);
  assert.ok(raid.rules.some((rule) => rule.includes("receives 5 Supplies")));
  const finalBattle = scenarios.find((s) => s.plot === 10);
  assert.deepEqual(finalBattle.monsters.map((monster) => monster.hp), ["50", "200", "50"]);
  const boss = scenarios.find((s) => s.title === "Ghorgantus: The Final Battle!");
  assert.equal(boss.monsters[0].hp, "240");
  assert.equal(boss.aftermath, "None");
});

test("preserves graphical dice results rather than dropping them from the opening reward", () => {
  const scenario = scenarios.find((s) => s.plot === 2);
  assert.ok(scenario.rules.some((rule) => rule.includes("printed result symbols")));
  assert.ok(fs.existsSync(path.join(__dirname, "..", scenario.rule_image)));
});

test("extracts objective, success and scenario-specific survival XP", () => {
  const find = (title) => scenarios.find((s) => s.title === title);
  assert.deepEqual(find("Save the Caravan").objectiveXp, [18, 18, 18, 0]);
  assert.deepEqual(find("Supply Depot Raid 1").objectiveXp, [18, 18, 18]);
  assert.deepEqual(find("Free the Captives 2").objectiveXp, [10, 10, 10, 10, 10, 10]);
  assert.equal(find("Capture the Intel").successXp, 60);
  assert.equal(find("Assault on the Siege Camp").successXp, 30);
  assert.equal(find("Belphegore Strikes Back!").survivalXp, 12);
  assert.ok(scenarios.every((s) => s.objectiveXp.length === s.checks.length));
});

async function scenarioApp(strategic) {
  const root = path.join(__dirname, "..");
  const elements = {};
  function element(id) {
    if (!elements[id]) {
      elements[id] = {
        listeners: {}, dataset: {}, hidden: false, value: "", innerHTML: "",
        addEventListener(name, fn) { this.listeners[name] = fn; },
        setAttribute() {}, querySelectorAll() { return []; }, querySelector() { return null; }, contains() { return false; },
      };
    }
    return elements[id];
  }
  const campaign = { id: "test", name: "Test", heroes: {}, created: 1, updated: 1 };
  if (strategic) campaign.strategic = strategic;
  let saved = JSON.stringify({ version: 2, campaigns: [campaign] });
  const location = { hash: "#/c/test/strategy/phase", replace(hash) { this.hash = hash; } };
  const window = { listeners: {}, scrollY: 0, scrollTo() {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  const context = vm.createContext({
    document: { getElementById: element, title: "" }, window, location, console, clearTimeout() {}, setTimeout() {},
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
    app,
    route(hash) { location.hash = hash; window.listeners.hashchange(); },
    change(dataset, value) { app.listeners.change({ target: { dataset, value } }); },
    input(dataset, value) { app.listeners.input({ target: { dataset, value } }); },
    saved() { return JSON.parse(saved).campaigns[0].strategic; },
  };
}

test("current scenario card only selects and opens the scenario", async () => {
  const ui = await scenarioApp();
  const card = ui.app.innerHTML.match(/<h2>Current scenario<\/h2>[\s\S]*?<\/section>/)[0];
  assert.match(card, /data-scenario-select/);
  assert.match(card, /Open scenario screen/);
  assert.doesNotMatch(card, /data-strategy-round/);
  const scenario = scenarios.find((item) => item.plot === 1);
  ui.change({ scenarioSelect: "" }, String(scenario.id));
  assert.equal(ui.saved().round.scenarioId, scenario.id);
  ui.route("#/c/test/scenario");
  assert.match(ui.app.innerHTML, new RegExp(scenario.title));
  assert.match(ui.app.innerHTML, /data-scenario-result/);
});

test("custom scenario naming and turn details remain available and saved", async () => {
  const ui = await scenarioApp();
  ui.route("#/c/test/scenario");
  assert.match(ui.app.innerHTML, /Enter a custom scenario name to continue/);
  ui.input({ strategyRound: "scenario" }, "My custom scenario");
  ui.change({ strategyRound: "scenario" }, "My custom scenario");
  assert.match(ui.app.innerHTML, /Setup and objectives/);
  assert.equal(ui.saved().round.scenario, "My custom scenario");
  ui.input({ strategyRound: "outcome" }, "Partial success");
  ui.change({ strategyRound: "outcome" }, "Partial success");
  assert.equal(ui.saved().round.outcome, "Partial success");
  assert.match(ui.app.innerHTML, /Partial success/);
  ui.route("#/c/test/strategy/notes");
  ui.input({ strategyRound: "notes" }, "Next scenario reminder");
  assert.equal(ui.saved().round.notes, "Next scenario reminder");
  ui.route("#/c/test/strategy/phase");
  ui.route("#/c/test/scenario");
  assert.match(ui.app.innerHTML, /value="My custom scenario"/);
  assert.match(ui.app.innerHTML, /data-scenario-result/);
});

test("existing event and turn notes are editable on the notes tab", async () => {
  const ui = await scenarioApp({
    openingCompleted: 2, turn: 1, phase: "event",
    resources: { gold: null, supplies: null, morale: null, clock: null },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Existing", outcome: "", event: "Old event", notes: "Old note",
      assignments: {}, checks: {}, crisis: "", knockedOut: {}, automationVersion: 1 },
  });
  ui.route("#/c/test/strategy/notes");
  assert.match(ui.app.innerHTML, /value="Old event"/);
  assert.match(ui.app.innerHTML, />Old note<\/textarea>/);
  ui.input({ strategyRound: "event" }, "New event");
  ui.input({ strategyRound: "notes" }, "New note");
  assert.equal(ui.saved().round.event, "New event");
  assert.equal(ui.saved().round.notes, "New note");
});
