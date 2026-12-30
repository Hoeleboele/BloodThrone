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
  if (strategic) campaign.strategic = { openingTurnsVersion: 1, ...strategic };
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
    change(dataset, value, checked) { app.listeners.change({ target: { dataset, value, checked } }); },
    click(action) { app.listeners.click({ target: { closest(selector) { return selector === "[data-action]" ? { dataset: { action } } : null; } } }); },
    input(dataset, value) { app.listeners.input({ target: { dataset, value } }); },
    saved() { return JSON.parse(saved).campaigns[0].strategic; },
  };
}

test("newly recorded scenario victories show their recurring bonus in strategic resources", async () => {
  const ui = await scenarioApp({
    openingCompleted: 0, turn: 0, phase: "opening",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {}, history: [{ scenarioId: 8, outcome: "Victory" }],
    round: { scenarioId: 7, scenario: "Secure Smuggler's Bay", outcome: "Victory", event: "", notes: "",
      assignments: { amara: "scenario" }, checks: {}, crisis: "", knockedOut: {}, automationVersion: 1,
      scenarioSheets: { 7: { survivalTurns: { amara: 6 }, fields: {}, checks: {}, kills: {} } } },
  });
  ui.route("#/c/test/scenario");
  ui.click("complete-scenario");
  assert.deepEqual(ui.saved().scenarioBonuses, { 7: true });
  ui.route("#/c/test/strategy/resources");
  assert.match(ui.app.innerHTML, /Secure Smuggler&#39;s Bay: \+2 gold/);
  assert.doesNotMatch(ui.app.innerHTML, /Revive the Grove: \+1 supplies/);
});

test("opening missions count as turns and older campaigns migrate their completed openings once", async () => {
  const opening = await scenarioApp({
    openingCompleted: 0, turn: 0, phase: "opening",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenarioId: 1, scenario: "Save the Caravan", outcome: "Victory", event: "", notes: "",
      assignments: { amara: "scenario" }, checks: {}, crisis: "", knockedOut: {}, automationVersion: 1,
      scenarioSheets: { 1: { survivalTurns: { amara: 6 }, fields: {}, checks: {}, kills: {} } } },
  });
  opening.click("finish-opening");
  assert.equal(opening.saved().turn, 1);

  const existing = await scenarioApp({
    openingTurnsVersion: 0, openingCompleted: 2, turn: 1, phase: "ready",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {},
    history: [{ label: "Opening 1" }, { label: "Opening 2" }],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  });
  existing.route("#/c/test/strategy/phase");
  assert.match(existing.app.innerHTML, /value="3"/);
  existing.route("#/c/test/strategy/resources");
  existing.click("start-turn");
  assert.equal(existing.saved().turn, 4);
});

test("base management applies and reverses tracked scenario bonuses with building effects", async () => {
  const ui = await scenarioApp({
    openingCompleted: 2, turn: 2, phase: "base",
    resources: { gold: 0, supplies: 3, morale: 10, clock: 5 },
    boardNotes: "", heroStates: {}, history: [], scenarioBonuses: { 7: true, 8: true },
    buildings: { barracks: { startedTurn: 1, completed: true } },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1 },
  });
  ui.change({ strategyCheck: "base-0" }, "", true);
  assert.deepEqual(ui.saved().resources, { gold: 1, supplies: 4, morale: 10, clock: 5 });
  ui.route("#/c/test/strategy/resources");
  assert.match(ui.app.innerHTML, /Revive the Grove: \+1 supplies/);
  ui.route("#/c/test/strategy/phase");
  ui.change({ strategyCheck: "base-0" }, "", false);
  assert.deepEqual(ui.saved().resources, { gold: 0, supplies: 3, morale: 10, clock: 5 });
});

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

test("scenario selector groups recorded victories last while keeping them selectable", async () => {
  const ui = await scenarioApp({
    openingCompleted: 2, turn: 5, phase: "prepare",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {},
    history: [
      { scenarioId: 1, outcome: "Victory" },
      { scenario: "  REVIVE THE GROVE ", outcome: "success" },
      { scenarioId: 8, outcome: "Defeat" },
      { scenarioId: 9, outcome: "Defeat" },
    ],
    round: { scenarioId: 1, scenario: "Save the Caravan", outcome: "", event: "", notes: "",
      assignments: {}, checks: {}, crisis: "", knockedOut: {}, automationVersion: 1 },
  });
  const select = ui.app.innerHTML.match(/<select data-scenario-select>([\s\S]*?)<\/select>/)[1];
  const plot = select.match(/<optgroup label="Plot scenarios">([\s\S]*?)<\/optgroup>/)[1];
  const side = select.match(/<optgroup label="Side quests">([\s\S]*?)<\/optgroup>/)[1];
  const victories = select.match(/<optgroup label="Victories">([\s\S]*?)<\/optgroup>/)[1];
  assert.ok(select.indexOf('label="Victories"') > select.indexOf('label="Side quests"'));
  assert.doesNotMatch(plot, /value="1"/);
  assert.doesNotMatch(side, /value="8"/);
  assert.match(side, /value="9"/);
  assert.match(victories, /value="1" selected[^>]*>[^<]*Victory/);
  assert.match(victories, /value="8"[^>]*>[^<]*Victory/);
  assert.doesNotMatch(victories, /value="9"/);
});

test("a completed current victory is grouped before the turn is recorded", async () => {
  const ui = await scenarioApp({
    openingCompleted: 2, turn: 2, phase: "resolve",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenarioId: 8, scenario: "Revive the Grove", outcome: "Victory", event: "", notes: "",
      assignments: {}, checks: { "scenario-0": true }, crisis: "", knockedOut: {}, automationVersion: 1 },
  });
  assert.match(ui.app.innerHTML, /<optgroup label="Victories">[\s\S]*value="8" selected[^>]*>[^<]*Victory/);
});

test("scenario availability controls save overrides, manual requirements and expansion settings", async () => {
  const ui = await scenarioApp({
    openingCompleted: 2, turn: 10, phase: "prepare",
    resources: { gold: 0, supplies: 0, morale: 60, clock: 10 },
    boardNotes: "", heroStates: {}, history: [{ scenarioId: 4, scenario: "Capture the Intel", outcome: "Victory" }],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "no", knockedOut: {}, automationVersion: 1 },
  });

  assert.match(ui.app.innerHTML, /Required next: Assault on the Siege Camp/);
  ui.change({ scenarioSelect: "" }, "7");
  assert.match(ui.app.innerHTML, /party must contain Dalnon/);
  assert.match(ui.app.innerHTML, /not marked as unlocked/);
  ui.change({ scenarioAvailability: "" }, "available");
  assert.equal(ui.saved().scenarioAvailability.overrides["7"], "available");
  assert.doesNotMatch(ui.app.innerHTML, /not marked as unlocked/);
  ui.change({ requiredScenario: "" }, "15");
  assert.match(ui.app.innerHTML, /Required next: We Have the Key/);
  ui.change({ ghorgantus: "" }, "", true);
  assert.equal(ui.saved().scenarioAvailability.highestMorale, 60);
  assert.match(ui.app.innerHTML, /Required next: Ghorgantus Attacks/);
  ui.change({ dismissRequired: "expansion-33" }, "", true);
  assert.match(ui.app.innerHTML, /Required next: Ghorgantus Returns/);
  ui.route("#/c/test/strategy/heroes");
  assert.match(ui.app.innerHTML, /party must contain Dalnon/);
  ui.route("#/c/test/scenario");
  assert.match(ui.app.innerHTML, /Required next: Ghorgantus Returns/);
});

test("recording a manually required scenario clears it and exposes the next follow-up", async () => {
  const ui = await scenarioApp({
    openingCompleted: 0, turn: 0, phase: "opening",
    resources: { gold: 0, supplies: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    scenarioAvailability: { requiredId: 1 },
    round: { scenarioId: 1, scenario: "Save the Caravan", outcome: "Victory", event: "", notes: "",
      assignments: { amara: "scenario" }, checks: {}, crisis: "", knockedOut: {}, automationVersion: 1,
      scenarioSheets: { 1: { survivalTurns: { amara: 6 }, fields: {}, checks: {}, kills: {} } } },
  });
  ui.route("#/c/test/scenario");
  ui.click("complete-scenario");
  const saved = ui.saved();
  assert.equal(saved.scenarioAvailability.requiredId, undefined);
  assert.equal(saved.history[0].scenarioId, 1);
  assert.equal(saved.turn, 1);
  ui.route("#/c/test/strategy/phase");
  assert.match(ui.app.innerHTML, /Required next: Save the Commander/);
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
