const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

async function appWithCampaign(heroStates = {}, strategic, sharedSession, initialDb) {
  const root = path.join(__dirname, "..");
  const elements = {};
  function element(id) {
    if (!elements[id]) {
      elements[id] = {
        listeners: {}, dataset: {}, hidden: false, value: "", innerHTML: "", open: false,
        addEventListener(name, fn) { this.listeners[name] = fn; },
        setAttribute() {}, querySelector() { return null; }, querySelectorAll() { return []; }, contains() { return false; },
        setCustomValidity(message) { this.validationMessage = message; }, reportValidity() { this.reportedInvalid = true; },
        focus() {}, showModal() { this.open = true; }, close() { this.open = false; if (this.listeners.close) this.listeners.close(); },
      };
    }
    return elements[id];
  }
  const campaign = { id: "test", name: "Test", heroes: heroStates,
    strategic: strategic && { openingTurnsVersion: 1, ...strategic }, created: 1, updated: 1 };
  let saved = initialDb || JSON.stringify({ version: 2, campaigns: [campaign] });
  let storageAvailable = true;
  const location = {
    hash: "#/c/test/strategy/phase",
    replace(hash) { this.hash = hash; },
  };
  const sessionValues = {};
  const window = { listeners: {}, scrollY: 0, scrollTo(x, y) { this.scrollY = y; }, addEventListener(name, fn) { this.listeners[name] = fn; },
    sessionStorage: { getItem(key) { return sessionValues[key] || null; }, setItem(key, value) { sessionValues[key] = value; }, removeItem(key) { delete sessionValues[key]; } } };
  const context = vm.createContext({
    document: { getElementById: element, title: "" },
    window, location, console, SharedSession: sharedSession, confirm() { return true; }, clearTimeout() {}, setTimeout() {}, setInterval() { return 1; }, clearInterval() {},
    localStorage: { getItem() { return saved; }, setItem(key, value) {
      if (!storageAvailable) throw new Error("storage unavailable");
      saved = value;
    } },
    fetch: async (url) => ({
      ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, url.split("?")[0]), "utf8")),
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
    click(action, dataset = {}, confirmAction = true) {
      const target = { dataset: { action, ...dataset }, closest(selector) { return selector === "[data-action]" ? this : null; } };
      app.listeners.click({ target });
      if (confirmAction && element("action-dialog").open) element("action-form").listeners.submit({ preventDefault() {} });
    },
    menu(action) { element("menu").listeners.click({ target: { dataset: { action } } }); },
    confirm() { element("action-form").listeners.submit({ preventDefault() {} }); },
    cancel() { element("action-cancel").listeners.click(); },
    element,
    input(dataset, value, target) {
      const el = target || { dataset, value };
      el.value = value;
      app.listeners.input({ target: el });
      return el;
    },
    change(dataset, value) { app.listeners.change({ target: { dataset, value } }); },
    check(key, checked = true) { app.listeners.change({ target: { dataset: { strategyCheck: key }, checked } }); },
    saved() { return JSON.parse(saved).campaigns[0].heroes; },
    savedStrategic() { return JSON.parse(saved).campaigns[0].strategic; },
    savedCampaign() { return JSON.parse(saved).campaigns[0]; },
    savedDb() { return saved; },
    setStorageAvailable(value) { storageAvailable = value; },
  };
}

test("feedback buttons prepare separate bug and change requests for GitHub", async () => {
  const ui = await appWithCampaign();
  assert.doesNotMatch(ui.element("menu").innerHTML, /data-action="(?:report-bug|request-change)"/);
  ui.route("#/");
  assert.doesNotMatch(ui.element("menu").innerHTML, /data-action="(?:report-bug|request-change)"/);
  const title = ui.element("feedback-title");
  const description = ui.element("feedback-description");
  const form = ui.element("feedback-form");
  let prevented = false;
  const event = { preventDefault() { prevented = true; } };
  ui.element("report-bug").listeners.click();
  assert.equal(ui.element("feedback-dialog").open, true);
  assert.match(description.placeholder, /steps to reproduce/);
  title.value = "   ";
  description.value = "Details";
  form.listeners.submit(event);
  assert.equal(prevented, true);
  assert.equal(title.reportedInvalid, true);
  title.value = "  Broken & stuck  ";
  prevented = false;
  form.listeners.submit(event);
  assert.equal(prevented, false);
  assert.equal(ui.element("feedback-issue-title").value, "[Bug] Broken & stuck");
  ui.element("feedback-cancel").listeners.click();
  assert.equal(ui.element("feedback-dialog").open, false);
  ui.element("request-change").listeners.click();
  assert.equal(ui.element("feedback-dialog").open, true);
  assert.match(description.placeholder, /what would you like/i);
  form.listeners.submit(event);
  assert.equal(ui.element("feedback-issue-title").value, "[Change request] Broken & stuck");
});

test("feedback form opens a prefilled issue on the project repository", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /<\/header>\s*<div class="feedback-actions">/);
  assert.match(html, /<button id="report-bug"[^>]*>Report a bug<\/button>/);
  assert.match(html, /<button id="request-change"[^>]*>Request a change<\/button>/);
  assert.match(html, /<form id="feedback-form" action="https:\/\/github\.com\/Hoeleboele\/BloodThrone\/issues\/new" method="get" target="_blank" rel="noopener">/);
  assert.match(html, /id="feedback-issue-title" type="hidden" name="title"/);
  assert.match(html, /id="feedback-description" name="body"[^>]*required/);
});

test("construction decision checkbox requires a choice and resets when that choice is undone", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: { "base-2": true },
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.check("base-2");
  assert.match(app.app.innerHTML, /Start construction or choose not to build/);
  assert.notEqual(app.savedStrategic().round.checks["base-2"], true);
  app.route("#/c/test/strategy/resources");
  app.click("skip-construction");
  assert.equal(app.savedStrategic().round.constructionSkipped, true);
  assert.equal(app.savedStrategic().resources.supplies, 10);
  app.route("#/c/test/strategy/phase");
  app.check("base-2");
  assert.equal(app.savedStrategic().round.checks["base-2"], true);
  app.route("#/c/test/strategy/resources");
  app.click("undo-skip-construction");
  assert.notEqual(app.savedStrategic().round.checks["base-2"], true);
  app.click("start-construction", { building: "library" });
  app.route("#/c/test/strategy/phase");
  app.check("base-2");
  assert.equal(app.savedStrategic().round.checks["base-2"], true);
  app.route("#/c/test/strategy/resources");
  app.click("undo-construction", { building: "library" });
  assert.notEqual(app.savedStrategic().round.checks["base-2"], true);
  app.route("#/c/test/strategy/phase");
  app.check("base-2");
  assert.match(app.app.innerHTML, /Start construction or choose not to build/);
});

test("building effects apply with unpaid upkeep and undo without destroying buildings", async () => {
  const strategic = {
    openingCompleted: 2, turn: 2, phase: "base",
    resources: { supplies: 3, gold: 0, morale: 10, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    buildings: {
      tavern: { startedTurn: 1, completed: true },
      barracks: { startedTurn: 1, completed: true },
      library: { startedTurn: 1, completed: true },
    },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.check("base-0");
  assert.equal(app.savedStrategic().round.checks["base-0"], true);
  assert.equal(app.savedStrategic().resources.morale, 12);
  assert.equal(app.savedStrategic().resources.gold, 0);
  assert.ok(app.savedStrategic().buildings.barracks);
  assert.ok(app.savedStrategic().buildings.library);
  app.check("base-0", false);
  assert.equal(app.savedStrategic().resources.morale, 10);
  assert.equal(app.savedStrategic().resources.gold, 0);
  app.check("base-0");
  assert.equal(app.savedStrategic().resources.morale, 12);
});

test("a previously checked building-effects task is not applied again after upgrade", async () => {
  const strategic = {
    openingCompleted: 2, turn: 2, phase: "base",
    resources: { supplies: 3, gold: 0, morale: 12, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    buildings: { tavern: { startedTurn: 1, completed: true } },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: { "base-0": true },
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  assert.match(app.app.innerHTML, /data-strategy-check="base-0" checked disabled/);
  assert.match(app.app.innerHTML, /assumed to have been applied manually this turn/);
  assert.equal(app.savedStrategic().resources.morale, 12);
});

test("resources tab starts construction and completes previous projects when the turn starts", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "ready",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    buildings: { tavern: { startedTurn: 1, completed: false } },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.click("start-turn");
  app.route("#/c/test/strategy/resources");
  assert.match(app.app.innerHTML, /Tavern<\/strong><div class="muted small">2 supplies · Built/);
  app.click("start-construction", { building: "blacksmith" });
  assert.match(app.app.innerHTML, /Blacksmith<\/strong><div class="muted small">4 supplies · Under construction · completes turn 3/);
  assert.equal(app.savedStrategic().resources.supplies, 6);
  assert.equal(app.savedStrategic().round.constructionStarted, true);
  app.route("#/c/test/strategy/phase");
  app.check("base-0");
  app.check("base-1");
  app.check("base-2");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "event");
  app.click("previous-step");
  app.route("#/c/test/strategy/resources");
  assert.match(app.app.innerHTML, /A construction project has already been started this turn/);
  assert.equal(app.savedStrategic().resources.supplies, 6);
});

test("turn controls require each current checkbox but not automatic tasks", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "base");
  assert.match(app.app.innerHTML, /Check all tasks in this step before continuing/);
  app.check("base-0");
  app.check("base-1");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "base");
  app.route("#/c/test/strategy/resources");
  app.click("skip-construction");
  app.route("#/c/test/strategy/phase");
  app.check("base-2");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "event");
  app.change({ strategyCrisis: "" }, "no");
  app.check("event-0");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "event");
  app.check("event-1");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "idle");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "idle");
  app.check("idle-0");
  app.click("next-step");
  assert.equal(app.savedStrategic().phase, "prepare");

  const end = app.savedStrategic();
  end.phase = "end";
  const endApp = await appWithCampaign({}, end);
  endApp.click("finish-turn");
  assert.equal(endApp.savedStrategic().phase, "end");
  assert.match(endApp.app.innerHTML, /Check all tasks in this step before continuing/);
  endApp.check("end-0");
  endApp.click("finish-turn");
  assert.doesNotMatch(endApp.app.innerHTML, /Check all tasks in this step before continuing/);
});

test("completing a scenario checks its task before advancing", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "Victory", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, crisis: "no",
      knockedOut: { "ajax-aurelius": "no" }, automationVersion: 1,
      scenarioSheets: { custom: { survivalTurns: { "ajax-aurelius": 6 } } } },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/c/test/scenario");
  app.click("complete-scenario");
  assert.equal(app.savedStrategic().phase, "resolve");
  assert.equal(app.savedStrategic().round.checks["scenario-0"], true);
});

test("hosting shares only the scenario party snapshot and completion closes its session", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "Victory", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, crisis: "no", knockedOut: {}, automationVersion: 1,
      scenarioSheets: { custom: { survivalTurns: { "ajax-aurelius": 6 } } } },
  };
  let snapshot;
  let closed = false;
  const app = await appWithCampaign({
    "ajax-aurelius": { level: 4, feats: { level_4: "Shield Specialist" }, boosts: {},
      upgrades: { off_hand: ["Shield Spikes"] }, custom: {} },
  }, strategic, {
    host: async (data) => {
      snapshot = data;
      return { code: "0042", close() { closed = true; } };
    },
  });
  app.route("#/c/test/scenario");
  app.click("host-session");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(snapshot.heroes.map((hero) => hero.id), ["ajax-aurelius"]);
  assert.ok(snapshot.heroes[0].stats.some((stat) => stat.label === "Accuracy"));
  assert.ok(!snapshot.heroes[0].stats.some((stat) => stat.label === "HP"));
  const abilities = snapshot.heroes[0].abilities;
  assert.ok(abilities.some((ability) => ability.name === "Shield Specialist" && ability.text.includes("re-roll")));
  const spikes = abilities.find((ability) => ability.name === "Shield Spikes");
  assert.equal(spikes.label, "Off Hand");
  assert.ok(spikes.details.some((detail) => detail.text.includes("melee attack")));
  assert.equal(spikes.references, undefined);
  assert.ok(!abilities.some((ability) => ability.name.includes("Untiring")));
  assert.match(app.app.innerHTML, /0042/);
  app.click("complete-scenario");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closed, true);
});

test("scenario hero cards show each participant's abilities and calculated stats without HP controls", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario", "dalnon-the-dashing": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({
    "ajax-aurelius": { level: 4, damage: 5, feats: { level_2: "Shield Adept", level_4: "Shield Specialist", level_6: "Weapon Master" },
      boosts: {}, upgrades: { main_hand: ["Swift Gladius (Initiative +1)"], off_hand: ["Shield Spikes"] },
      custom: { accuracy: [{ label: "Blessing", value: 2 }] } },
    "dalnon-the-dashing": { level: 1, damage: 0, feats: {}, boosts: {}, upgrades: {}, custom: {} },
  }, strategic);
  app.route("#/c/test/scenario");
  const cards = [...app.app.innerHTML.matchAll(/<article class="table-hero[^"]*">[\s\S]*?<\/article>/g)].map((match) => match[0]);
  assert.equal(cards.length, 2);
  const [ajax, dalnon] = cards;
  assert.match(ajax, /href="#\/c\/test\/hero\/ajax-aurelius">Ajax Aurelius/);
  assert.match(ajax, /data-scenario-detail="hero-ajax-aurelius-stats">\s*<summary>Stats/);
  assert.match(ajax, /data-scenario-detail="hero-ajax-aurelius-abilities">\s*<summary>Abilities and upgrades/);
  assert.doesNotMatch(ajax, /Class ability:|Untiring: This model heals/);
  assert.match(ajax, /Shield Specialist<\/strong>: This model may re-roll/);
  assert.match(ajax, /Shield Spikes<\/strong>/);
  assert.match(dalnon, /Blinding Speed<\/strong>: Initiative \+2; may rotate/);
  assert.match(dalnon, /Dual Wield<\/strong>: Use these weapons/);
  assert.doesNotMatch(ajax, /Shield Adept|Weapon Master|Swift Gladius|Weapon Focus|Amara/);
  assert.match(ajax, /<dt>Accuracy<\/dt><dd class="changed">4/);
  assert.match(ajax, /<dt>Evasion<\/dt><dd class="changed">8/);
  assert.match(ajax, /<dt>Initiative<\/dt><dd class="changed">3/);
  assert.doesNotMatch(cards.join(""), /<dt>HP<\/dt>|data-action="scenario-hp"/);
  app.route("#/c/test/hero/ajax-aurelius");
  assert.match(app.app.innerHTML, /Hit Points/);
  assert.match(app.app.innerHTML, /Untiring: This model heals/);
  assert.equal(app.saved()["ajax-aurelius"].damage, 5);
});

test("scenario hero cards mark net changes and additional bonuses against level-one values", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({
    "ajax-aurelius": { level: 5, feats: {}, boosts: { level_5: "perception" }, upgrades: {},
      custom: { accuracy: [{ label: "Penalty", value: -1 }], evasion: [{ label: "Penalty", value: -1 }],
        dr: [{ label: "Armor", value: 2 }] } },
  }, strategic);
  app.route("#/c/test/scenario");
  const card = app.app.innerHTML.match(/<article class="table-hero[^"]*">[\s\S]*?<\/article>/)[0];
  assert.match(card, /<dt>Accuracy<\/dt><dd>2<\/dd>/);
  assert.match(card, /<dt>Finesse<\/dt><dd class="changed">1<span aria-hidden="true"> ★<\/span><span class="sr-only"> \(level-1 value 0\)<\/span>/);
  assert.match(card, /<dt>Perception<\/dt><dd class="changed">1/);
  assert.match(card, /<dt>Evasion<\/dt><dd class="changed">6/);
  assert.match(card, /<dt>Damage Reduction<\/dt><dd class="changed">\+2/);
  assert.match(card, /<dt>Might<\/dt><dd>3<\/dd>/);
});

test("scenario hero references handle an empty party and all-heroes scenarios", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  };
  const empty = await appWithCampaign({}, strategic);
  empty.route("#/c/test/scenario");
  assert.match(empty.app.innerHTML, /Select participating heroes on the campaign board/);
  strategic.round.allHeroesScenario = true;
  const all = await appWithCampaign({}, strategic);
  all.route("#/c/test/scenario");
  const cards = [...all.app.innerHTML.matchAll(/<article class="table-hero[^"]*">[\s\S]*?<\/article>/g)].map((match) => match[0]).join("");
  assert.match(cards, /Ajax Aurelius/);
  assert.match(cards, /Tatianne/);
  assert.match(cards, /Combat Casting<\/strong> <span class="muted">\(rules text not available in tracker\)/);
  assert.doesNotMatch(cards, /<strong>Tough<\/strong>|<strong>Gifted<\/strong>/);
});

test("party level guidance includes all heroes regardless of scenario assignments", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "prepare",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: {}, checks: {}, knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({
    "ajax-aurelius": { level: 3, xp: 300 },
    amara: { level: 4 },
    "kar-bjornson": { boosts: { level_1: "might" } },
  }, strategic);
  app.route("#/c/test/strategy/heroes");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong> \(12 heroes, rounded up\)/);
  app.change({ strategyAssignment: "ajax-aurelius" }, "scenario");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong> \(12 heroes, rounded up\)/);
  assert.match(app.app.innerHTML, /use the AvPL 1–3 values/);
  app.change({ strategyAssignment: "amara" }, "scenario");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong> \(12 heroes, rounded up\)/);
  assert.match(app.app.innerHTML, /up to level 2/);
  app.route("#/c/test/scenario");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong>/);
  app.route("#/c/test/strategy/levelups");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong>/);
  app.click("level-up");
  assert.equal(app.saved()["ajax-aurelius"].level, 4);
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong>/);
  app.route("#/c/test/strategy/heroes");
  app.change({ strategyAssignment: "amara" }, "");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong> \(12 heroes, rounded up\)/);
});

test("leveling a party hero updates the level 7 monster HP reminder", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "resolve",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: {}, completedAssignments: { "ajax-aurelius": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const roster = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "heroes.json"), "utf8")).heroes;
  const states = Object.fromEntries(roster.map((hero) =>
    [hero.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""), { level: 6 }]));
  states["ajax-aurelius"].xp = 600;
  const app = await appWithCampaign(states, strategic);
  app.route("#/c/test/strategy/levelups");
  assert.match(app.app.innerHTML, /AvPL\): <strong>6<\/strong>/);
  assert.match(app.app.innerHTML, /use the AvPL 4–6 values/);
  app.click("level-up");
  assert.match(app.app.innerHTML, /AvPL\): <strong>7<\/strong>/);
  assert.match(app.app.innerHTML, /use the AvPL 7\+ values/);
  assert.match(app.app.innerHTML, /cards up to level 7/);
});

test("party level guidance is the same for regular and all-heroes scenarios", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({ "ajax-aurelius": { level: 7 } }, strategic);
  app.route("#/c/test/scenario");
  assert.match(app.app.innerHTML, /AvPL\): <strong>2<\/strong>/);
  assert.match(app.app.innerHTML, /use the AvPL 1–3 values/);
  strategic.round.allHeroesScenario = true;
  const all = await appWithCampaign({ "ajax-aurelius": { level: 7 } }, strategic);
  all.route("#/c/test/scenario");
  assert.match(all.app.innerHTML, /AvPL\): <strong>2<\/strong> \(12 heroes, rounded up\)/);
});

test("setup orders initiative with dexterity ties, and Play flags changed heroes", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "", checks: {}, automationVersion: 1,
      // Initiative/Dex: Dalnon 10/2, Amara 6/2, Jib Job 6/2, Tatianne 6/0.
      assignments: { tatianne: "scenario", amara: "scenario", "jib-job": "scenario", "dalnon-the-dashing": "scenario" },
      scenarioSheets: { custom: { extraMonsters: [
        { id: "1", name: "Assassin", group: "Assassin Mob (Initiative 9/1):", hp: "1", xp: 1 },
        { id: "2", name: "Assassin", group: "Assassin Mob (Initiative 9/1):", hp: "1", xp: 1 },
      ] } } },
  };
  const app = await appWithCampaign({ amara: { level: 3 } }, strategic);
  app.route("#/c/test/scenario");
  const order = app.app.innerHTML.match(/<ol class="initiative-order">([\s\S]*?)<\/ol>/)[1];
  const rows = [...order.matchAll(/<li( class="initiative-tie")?><strong>(.*?)<\/strong>/g)]
    .map((match) => [match[2], Boolean(match[1])]);
  assert.deepEqual(rows, [["Dalnon the Dashing", false], ["Assassin", false],
    ["Amara", true], ["Jib Job", true], ["Tatianne", false]]);
  const cards = app.app.innerHTML.match(/<article class="table-hero[\s\S]*?<\/article>/g);
  const amara = cards.find((card) => card.includes(">Amara<"));
  assert.match(amara, /table-hero stats-changed/);
  assert.match(amara, /Update stats on the table:<\/strong> Max HP 15 → 17/);
  assert.doesNotMatch(cards.find((card) => card.includes(">Tatianne<")), /stats-changed/);
});

test("continue playing opens the current scenario or the appropriate campaign phase", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/");
  assert.match(app.app.innerHTML, /Continue playing/);
  assert.match(app.app.innerHTML, /Phase: Play the tactical scenario/);
  assert.match(app.app.innerHTML, /Scenario: Custom scenario/);
  assert.match(app.app.innerHTML, /href="#\/c\/test\/scenario">Continue scenario/);
  strategic.phase = "base";
  const base = await appWithCampaign({}, strategic);
  base.route("#/");
  assert.match(base.app.innerHTML, /href="#\/c\/test\/strategy\/phase">Continue campaign/);
});

test("scenario sections remain available and slain controls save and undo", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Save the Caravan", scenarioId: 1, outcome: "", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/c/test/scenario");
  assert.match(app.app.innerHTML, /data-scenario-panel="setup">/);
  assert.match(app.app.innerHTML, /data-scenario-panel="play" hidden>/);
  app.click("scenario-stage", { stage: "play" });
  assert.match(app.app.innerHTML, /data-scenario-panel="play">/);
  assert.match(app.app.innerHTML, /src="icons\/Move%20Action\.png" alt="Move Action"/);
  assert.match(app.app.innerHTML, /data-scenario-panel="aftermath" hidden>/);
  const key = /data-action="scenario-toggle-monster" data-monster-key="([^"]+)"/.exec(app.app.innerHTML)[1];
  app.click("scenario-toggle-monster", { monsterKey: key });
  assert.equal(app.savedStrategic().round.scenarioSheets["1"].kills[key].xp, 12);
  app.menu("undo-last");
  assert.equal((app.savedStrategic().round.scenarioSheets || {})["1"], undefined);
  assert.equal((app.saved()["ajax-aurelius"] || {}).xp || 0, 0);
  app.click("scenario-toggle-monster", { monsterKey: key });
  app.click("scenario-toggle-monster", { monsterKey: key });
  assert.equal(app.savedStrategic().round.scenarioSheets["1"].kills[key], undefined);
  app.click("scenario-stage", { stage: "aftermath" });
  assert.match(app.app.innerHTML, /data-scenario-panel="aftermath">/);
});

test("returning from a hero restores the scenario section and scroll position", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/c/test/scenario");
  app.click("scenario-stage", { stage: "play" });
  app.window.scrollY = 350;
  app.route("#/c/test/hero/ajax-aurelius");
  assert.match(app.app.innerHTML, /href="#\/c\/test\/scenario">Scenario/);
  app.route("#/c/test/scenario");
  assert.match(app.app.innerHTML, /data-scenario-panel="play">/);
  assert.equal(app.window.scrollY, 350);
});

test("prepare, scenario, resolve and end enforce their manual tasks", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "prepare",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "Victory", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, crisis: "no",
      knockedOut: { "ajax-aurelius": "no" }, automationVersion: 1,
      scenarioSheets: { custom: { survivalTurns: { "ajax-aurelius": 6 } } } },
  };
  const prepare = await appWithCampaign({}, strategic);
  prepare.check("prepare-0");
  prepare.check("prepare-1");
  prepare.click("next-step");
  assert.equal(prepare.savedStrategic().phase, "prepare");
  prepare.check("prepare-2");
  prepare.click("next-step");
  assert.equal(prepare.savedStrategic().phase, "scenario");

  const scenario = await appWithCampaign({}, prepare.savedStrategic());
  scenario.click("next-step");
  assert.equal(scenario.savedStrategic().phase, "scenario");
  scenario.check("scenario-0");
  scenario.click("next-step");
  assert.equal(scenario.savedStrategic().phase, "resolve");

  const resolve = await appWithCampaign({}, scenario.savedStrategic());
  resolve.click("next-step");
  assert.equal(resolve.savedStrategic().phase, "resolve");
  resolve.check("resolve-3");
  resolve.click("next-step");
  assert.equal(resolve.savedStrategic().phase, "end");

  const end = await appWithCampaign({}, resolve.savedStrategic());
  end.click("finish-turn");
  assert.equal(end.savedStrategic().resources.morale, 20);
  end.check("end-0");
  end.click("finish-turn");
  assert.equal(end.savedStrategic().phase, "ready");
  assert.equal(end.savedStrategic().resources.morale, 18);
  assert.equal(end.savedStrategic().resources.clock, 9);
});

test("destroying a building permits rebuilding without refunding or bypassing the turn limit", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 6, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    buildings: { stockade: { startedTurn: 1, completed: true } },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1, constructionStarted: true },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/c/test/strategy/resources");
  assert.match(app.app.innerHTML, /data-action="undo-construction" data-building="stockade"/);
  assert.match(app.app.innerHTML, /data-action="destroy-building" data-building="stockade"/);
  app.click("destroy-building", { building: "stockade" });
  assert.equal(app.savedStrategic().buildings.stockade, undefined);
  assert.equal(app.savedStrategic().resources.supplies, 6);
  assert.match(app.app.innerHTML, /A construction project has already been started this turn/);
  const next = app.savedStrategic();
  next.phase = "ready";
  delete next.round.constructionStarted;
  const nextTurn = await appWithCampaign({}, next);
  nextTurn.click("start-turn");
  nextTurn.route("#/c/test/strategy/resources");
  nextTurn.click("start-construction", { building: "stockade" });
  assert.equal(nextTurn.savedStrategic().resources.supplies, 4);
  assert.equal(nextTurn.savedStrategic().buildings.stockade.completed, true);
});

test("undo from resources refunds supplies and permits another construction", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, automationVersion: 1 },
  };
  const app = await appWithCampaign({}, strategic);
  app.route("#/c/test/strategy/resources");
  app.click("start-construction", { building: "library" });
  assert.match(app.app.innerHTML, /data-action="undo-construction" data-building="library"/);
  assert.doesNotMatch(app.app.innerHTML, /data-action="destroy-building" data-building="library"/);
  app.click("undo-construction", { building: "library" });
  assert.equal(app.savedStrategic().resources.supplies, 10);
  assert.equal(app.savedStrategic().buildings.library, undefined);
  app.click("start-construction", { building: "tavern" });
  assert.equal(app.savedStrategic().resources.supplies, 8);
  assert.equal(app.savedStrategic().buildings.tavern.completed, false);
});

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

test("confirmation dialogs cancel without mutation and confirm destructive actions", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    buildings: { tavern: { startedTurn: 0, completed: true } },
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  };
  const ui = await appWithCampaign({ "ajax-aurelius": { xp: 0, damage: 0 } }, strategic);
  ui.route("#/c/test/strategy/resources");
  ui.click("destroy-building", { building: "tavern" }, false);
  assert.equal(ui.element("action-dialog").open, true);
  assert.equal(ui.element("action-confirm").textContent, "Destroy building");
  ui.cancel();
  assert.ok(ui.savedStrategic().buildings.tavern);
  ui.click("destroy-building", { building: "tavern" }, false);
  ui.confirm();
  assert.equal(ui.savedStrategic().buildings.tavern, undefined);
  ui.menu("undo-last");
  assert.ok(ui.savedStrategic().buildings.tavern);
});

test("undo restores the latest HP, XP, resources and construction change, including after reload", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "base",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  };
  const ui = await appWithCampaign({ "ajax-aurelius": { xp: 0, damage: 0 } }, strategic);
  ui.route("#/c/test/hero/ajax-aurelius");
  ui.click("hp", { delta: "-5" });
  assert.equal(ui.saved()["ajax-aurelius"].damage, 5);
  ui.menu("undo-last");
  assert.equal(ui.saved()["ajax-aurelius"].damage, 0);
  ui.click("xp", { delta: "10" });
  assert.equal(ui.saved()["ajax-aurelius"].xp, 10);
  ui.menu("undo-last");
  assert.equal(ui.saved()["ajax-aurelius"].xp, 0);
  ui.route("#/c/test/strategy/resources");
  ui.change({ strategyResource: "morale" }, "15");
  const reloaded = await appWithCampaign({}, undefined, undefined, ui.savedDb());
  reloaded.route("#/c/test/strategy/resources");
  reloaded.menu("undo-last");
  assert.equal(reloaded.savedStrategic().resources.morale, 20);
  reloaded.click("start-construction", { building: "library" });
  assert.equal(reloaded.savedStrategic().resources.supplies, 6);
  reloaded.menu("undo-last");
  assert.equal(reloaded.savedStrategic().resources.supplies, 10);
  assert.equal(reloaded.savedStrategic().buildings, undefined);
  assert.equal(reloaded.savedCampaign().undo, undefined);
});

test("a failed undo reports the save failure and can be retried", async () => {
  const ui = await appWithCampaign({ "ajax-aurelius": { xp: 0 } });
  ui.route("#/c/test/hero/ajax-aurelius");
  ui.click("xp", { delta: "10" });
  ui.setStorageAvailable(false);
  ui.menu("undo-last");
  assert.equal(ui.saved()["ajax-aurelius"].xp, 10);
  assert.match(ui.element("toast").textContent, /Could not save/);
  ui.setStorageAvailable(true);
  ui.menu("undo-last");
  assert.equal(ui.saved()["ajax-aurelius"].xp, 0);
});

test("undo restores scenario completion and linked XP and resource rewards together", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 1, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "Victory", event: "", notes: "",
      assignments: { "ajax-aurelius": "scenario" }, checks: {}, crisis: "no",
      knockedOut: { "ajax-aurelius": "no" }, automationVersion: 1,
      scenarioSheets: { custom: { xpVersion: 1, appliedXp: {}, fields: { gold: "3" }, survivalTurns: { "ajax-aurelius": 6 } } } },
  };
  const ui = await appWithCampaign({ "ajax-aurelius": { xp: 0, damage: 0 } }, strategic);
  ui.route("#/c/test/scenario");
  ui.click("complete-scenario");
  assert.equal(ui.saved()["ajax-aurelius"].xp, 36);
  assert.equal(ui.savedStrategic().resources.gold, 4);
  assert.equal(ui.savedStrategic().phase, "resolve");
  ui.route(ui.location.hash);
  ui.menu("undo-last");
  assert.equal(ui.saved()["ajax-aurelius"].xp, 0);
  assert.equal(ui.savedStrategic().resources.gold, 1);
  assert.equal(ui.savedStrategic().phase, "scenario");
  assert.notEqual(ui.savedStrategic().round.checks["scenario-0"], true);
});

test("text edits are grouped for undo without reverting earlier campaign changes", async () => {
  const ui = await appWithCampaign({}, {
    openingCompleted: 0, turn: 0, phase: "opening",
    resources: { supplies: null, gold: null, morale: null, clock: null },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  });
  ui.route("#/c/test/strategy/notes");
  const input = ui.input({ strategyField: "boardNotes" }, "A");
  ui.input(input.dataset, "A longer note", input);
  assert.equal(ui.savedStrategic().boardNotes, "A longer note");
  ui.menu("undo-last");
  assert.equal(ui.savedStrategic().boardNotes, "");
});

test("a rejected edit and viewing an empty scenario sheet do not replace the previous undo", async () => {
  const ui = await appWithCampaign({}, {
    openingCompleted: 2, turn: 1, phase: "scenario",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "", heroStates: {}, history: [],
    round: { scenario: "Custom scenario", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  });
  ui.route("#/c/test/strategy/resources");
  ui.change({ strategyResource: "morale" }, "15");
  ui.route("#/c/test/scenario");
  ui.route("#/c/test/strategy/resources");
  ui.change({ strategyResource: "morale" }, "-1");
  ui.menu("undo-last");
  assert.equal(ui.savedStrategic().resources.morale, 20);
});

test("new campaign setup validates party limits and saves the selected opening and resources", async () => {
  const ui = await appWithCampaign();
  ui.route("#/");
  const setup = ui.element("setup-form");
  setup.reset = () => {};
  setup.elements = {
    opening: { value: "1" }, clock: { value: "10" }, morale: { value: "25" },
    gold: { value: "" }, supplies: { value: "8" },
  };
  let party = ["ajax-aurelius", "dalnon-the-dashing", "grey-wolf"];
  ui.element("setup-heroes").querySelectorAll = () => party.map((value) => ({ value }));
  ui.app.listeners.submit({ preventDefault() {}, target: {
    classList: { contains: () => true }, elements: { name: { value: "New campaign" } },
  } });
  assert.equal(ui.element("setup-dialog").open, true);
  setup.listeners.submit({ preventDefault() {} });
  assert.match(ui.element("setup-error").textContent, /At most two Martial heroes/);
  party = ["ajax-aurelius"];
  ui.setStorageAvailable(false);
  setup.listeners.submit({ preventDefault() {} });
  assert.match(ui.element("setup-error").textContent, /Could not save setup/);
  assert.equal(JSON.parse(ui.savedDb()).campaigns[1].strategic, undefined);
  ui.setStorageAvailable(true);
  setup.listeners.submit({ preventDefault() {} });
  const created = JSON.parse(ui.savedDb()).campaigns[1];
  assert.equal(created.strategic.openingCompleted, 1);
  assert.equal(created.strategic.round.scenarioId, 2);
  assert.equal(created.strategic.round.assignments["ajax-aurelius"], "scenario");
  assert.equal(created.strategic.resources.morale, 25);
  assert.equal(created.strategic.resources.gold, null);
  assert.equal(ui.element("setup-dialog").open, false);
});

test("hero filters, campaign search and mobile arrows reflect available content", async () => {
  const strategic = {
    openingCompleted: 2, turn: 1, phase: "prepare",
    resources: { supplies: 10, gold: 0, morale: 20, clock: 10 },
    boardNotes: "Hidden cache", heroStates: { amara: "Injured" },
    history: [{ label: "Turn 1", scenario: "The raid", event: "Storm", notes: "Found a map" }],
    round: { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {}, automationVersion: 1 },
  };
  const ui = await appWithCampaign({}, strategic);
  ui.route("#/c/test/strategy/heroes");
  ui.change({ heroFilter: "state" }, "Injured");
  assert.match(ui.app.innerHTML, /Amara/);
  assert.doesNotMatch(ui.app.innerHTML, /data-strategy-hero-state="ajax-aurelius"/);
  ui.change({ heroFilter: "archetype" }, "Martial");
  assert.match(ui.app.innerHTML, /No heroes match these filters/);
  ui.route("#/c/test/strategy/resources");
  assert.match(ui.app.innerHTML, /aria-label="Previous tab: Level-ups \(1\)"/);
  ui.route("#/c/test/strategy/levelups");
  assert.match(ui.app.innerHTML, /aria-label="Next tab: Strategic resources"/);
  ui.route("#/c/test/strategy/history");
  ui.input({ campaignSearch: "" }, "CACHE");
  assert.match(ui.element("campaign-search-results").innerHTML, /Hidden cache/);
  ui.input({ campaignSearch: "" }, "map");
  assert.match(ui.element("campaign-search-results").innerHTML, /The raid/);
  ui.input({ campaignSearch: "" }, "missing");
  assert.match(ui.element("campaign-search-results").innerHTML, /No matching/);
});
