const test = require("node:test");
const assert = require("node:assert/strict");
const flow = require("../strategic-flow.js");

const heroes = [
  { name: "Ajax Aurelius", archetype: "Martial" },
  { name: "Kijo", archetype: "Martial" },
  { name: "Grey Wolf", archetype: "Martial" },
  { name: "Inquisitor Daegon Kalth", archetype: "Skill" },
  { name: "Amara", archetype: "Skill" },
  { name: "Moss Beard", archetype: "Arcane" },
];

function board() {
  return {
    heroStates: {}, history: [],
    round: { assignments: {}, checks: {}, crisis: "", scenario: "", outcome: "", knockedOut: {} },
  };
}

function sheets() {
  const states = Object.fromEntries(heroes.map((hero) => [hero.name, { xp: 0 }]));
  return { states, stateFor: (hero) => states[hero.name] };
}

test("construction charges the listed costs and observes instant and next-turn completion", () => {
  const expected = {
    stockade: 2, tavern: 2, "merchant-stall": 4, "siege-grounds": 5,
    barracks: 4, shrine: 4, blacksmith: 4, library: 4,
  };
  assert.deepEqual(Object.fromEntries(flow.buildings.map(({ id, cost }) => [id, cost])), expected);
  for (const [id, cost] of Object.entries(expected)) {
    const b = { ...board(), phase: "base", turn: 3, resources: { supplies: cost } };
    assert.equal(flow.startConstruction(b, id), "");
    assert.equal(b.resources.supplies, 0);
    assert.equal(b.buildings[id].completed, id === "stockade");
    flow.completeConstruction(b);
    assert.equal(b.buildings[id].completed, id === "stockade");
    b.turn++;
    flow.completeConstruction(b);
    flow.completeConstruction(b);
    assert.equal(b.buildings[id].completed, true);
  }
});

test("construction rejects invalid requests without spending supplies or allowing duplicates", () => {
  const b = { ...board(), phase: "opening", turn: 1, resources: { supplies: null } };
  assert.match(flow.startConstruction(b, "unknown"), /valid building/);
  assert.match(flow.startConstruction(b, "tavern"), /base management/);
  b.phase = "base";
  assert.match(flow.startConstruction(b, "tavern"), /Set your current supplies/);
  b.resources.supplies = 1;
  assert.match(flow.startConstruction(b, "tavern"), /Not enough/);
  assert.equal(b.resources.supplies, 1);
  b.resources.supplies = 10;
  assert.equal(flow.startConstruction(b, "stockade"), "");
  assert.match(flow.startConstruction(b, "tavern"), /one construction/);
  assert.equal(b.resources.supplies, 8);
  b.round = board().round;
  assert.match(flow.startConstruction(b, "stockade"), /already built/);
  assert.equal(flow.startConstruction(b, "tavern"), "");
  b.round = board().round;
  assert.match(flow.startConstruction(b, "tavern"), /under construction/);
  assert.equal(b.resources.supplies, 6);
});

test("undo refunds instant and pending construction once and frees the turn's construction slot", () => {
  for (const id of ["stockade", "library"]) {
    const b = { ...board(), phase: "base", turn: 1, resources: { supplies: 10 } };
    assert.equal(flow.startConstruction(b, id), "");
    b.phase = "event";
    assert.equal(flow.undoConstruction(b, id), "");
    assert.equal(b.resources.supplies, 10);
    assert.equal(b.buildings[id], undefined);
    assert.equal(b.round.constructionStarted, undefined);
    assert.match(flow.undoConstruction(b, id), /Only construction/);
    b.phase = "base";
    assert.equal(flow.startConstruction(b, "tavern"), "");
  }
});

test("undo rejects old projects and invalid supply totals without changing construction", () => {
  const b = { ...board(), phase: "base", turn: 1, resources: { supplies: 10 } };
  assert.equal(flow.startConstruction(b, "library"), "");
  b.resources.supplies = null;
  assert.match(flow.undoConstruction(b, "library"), /supplies/);
  b.resources.supplies = Number.MAX_SAFE_INTEGER;
  assert.match(flow.undoConstruction(b, "library"), /supplies/);
  assert.equal(b.buildings.library.completed, false);
  assert.equal(b.round.constructionStarted, true);
  b.turn++;
  b.resources.supplies = 6;
  assert.match(flow.undoConstruction(b, "library"), /Only construction/);
  assert.equal(b.resources.supplies, 6);
});

test("skipping construction records a reversible turn decision and prevents building", () => {
  const b = { ...board(), phase: "opening", turn: 1, resources: { supplies: 10 } };
  assert.match(flow.constructionDecisionError(b), /choose not to build/);
  assert.match(flow.skipConstruction(b), /base management/);
  b.phase = "base";
  assert.equal(flow.skipConstruction(b), "");
  assert.equal(flow.constructionDecisionError(b), "");
  assert.match(flow.startConstruction(b, "tavern"), /Undo the decision/);
  assert.equal(b.resources.supplies, 10);
  b.round.checks["base-2"] = true;
  assert.equal(flow.undoSkipConstruction(b), "");
  assert.equal(b.round.checks["base-2"], undefined);
  assert.match(flow.constructionDecisionError(b), /choose not to build/);
  assert.equal(flow.startConstruction(b, "tavern"), "");
  assert.equal(flow.constructionDecisionError(b), "");
  assert.match(flow.skipConstruction(b), /Undo the current construction/);
});

test("completed buildings apply their listed effects once per turn and reverse exactly", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { morale: 10, gold: 5, supplies: 3 } };
  b.buildings = Object.fromEntries(flow.buildings.map(({ id }) => [id, { startedTurn: 1, completed: true }]));
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 15, gold: 3, supplies: 4 });
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 15, gold: 3, supplies: 4 });
  delete b.buildings.tavern;
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.deepEqual(b.resources, { morale: 10, gold: 5, supplies: 3 });
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 13, gold: 3, supplies: 4 });
  b.round = board().round;
  b.turn++;
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 16, gold: 1, supplies: 5 });
});

test("each completed building applies its specified passive effect", () => {
  const expected = {
    stockade: { morale: 11, gold: 10, supplies: 10 },
    tavern: { morale: 12, gold: 10, supplies: 10 },
    "merchant-stall": { morale: 10, gold: 11, supplies: 10 },
    "siege-grounds": { morale: 12, gold: 10, supplies: 10 },
    barracks: { morale: 10, gold: 9, supplies: 10 },
    shrine: { morale: 10, gold: 9, supplies: 10 },
    blacksmith: { morale: 10, gold: 10, supplies: 11 },
    library: { morale: 10, gold: 9, supplies: 10 },
  };
  for (const [id, resources] of Object.entries(expected)) {
    const b = { ...board(), turn: 2, phase: "base", resources: { morale: 10, gold: 10, supplies: 10 },
      buildings: { [id]: { startedTurn: 1, completed: true } } };
    assert.equal(flow.setBuildingEffects(b, true), "");
    assert.deepEqual(b.resources, resources, id);
  }
});

test("a project has no effect until it is completed next turn", () => {
  const b = { ...board(), turn: 1, phase: "base", resources: { morale: 10, gold: 10, supplies: 10 } };
  assert.equal(flow.startConstruction(b, "blacksmith"), "");
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.supplies, 6);
  b.round = board().round;
  b.turn++;
  flow.completeConstruction(b);
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.supplies, 7);
});

test("building income is applied before upkeep, gold stops at zero, and no buildings are lost", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { morale: 10, gold: 0, supplies: 4 } };
  b.buildings = Object.fromEntries(["stockade", "merchant-stall", "barracks", "shrine", "library"]
    .map((id) => [id, { startedTurn: 1, completed: true }]));
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 11, gold: 0, supplies: 4 });
  assert.ok(b.buildings.barracks);
  assert.ok(b.buildings.shrine);
  assert.ok(b.buildings.library);
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.deepEqual(b.resources, { morale: 10, gold: 0, supplies: 4 });
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.deepEqual(b.resources, { morale: 11, gold: 0, supplies: 4 });
});

test("capped upkeep reverses only the gold actually spent", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { gold: 1 } };
  b.buildings = Object.fromEntries(["barracks", "shrine", "library"]
    .map((id) => [id, { startedTurn: 1, completed: true }]));
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.gold, 0);
  b.resources.gold += 2;
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.equal(b.resources.gold, 3);
  assert.equal(b.round.buildingGoldDelta, undefined);
});

test("merchant income is spent on upkeep before the gold floor is applied", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { gold: 0 } };
  b.buildings = Object.fromEntries(["merchant-stall", "barracks"]
    .map((id) => [id, { startedTurn: 1, completed: true }]));
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.gold, 0);
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.equal(b.resources.gold, 0);
});

test("scenario income combines with building upkeep once and reverses the actual gold change", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { gold: 0, morale: 4, supplies: 2 },
    buildings: { barracks: { startedTurn: 1, completed: true }, shrine: { startedTurn: 1, completed: true },
      library: { startedTurn: 1, completed: true } } };
  const bonuses = [{ effect: { gold: 2 } }, { effect: { supplies: 1 } }, { effect: { morale: 1 } }];
  assert.equal(flow.setBuildingEffects(b, true, bonuses), "");
  assert.deepEqual(b.resources, { gold: 0, morale: 5, supplies: 3 });
  assert.equal(flow.setBuildingEffects(b, true, bonuses), "");
  assert.deepEqual(b.resources, { gold: 0, morale: 5, supplies: 3 });
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.deepEqual(b.resources, { gold: 0, morale: 4, supplies: 2 });
  b.round = board().round;
  b.turn++;
  assert.equal(flow.setBuildingEffects(b, true, bonuses), "");
  assert.deepEqual(b.resources, { gold: 0, morale: 5, supplies: 3 });
});

test("scenario income requires valid resource totals without partially applying effects", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { gold: 1, supplies: null } };
  assert.match(flow.setBuildingEffects(b, true, [{ effect: { gold: 2, supplies: 1 } }]), /current supplies/);
  assert.deepEqual(b.resources, { gold: 1, supplies: null });
  assert.equal(b.round.buildingEffects, undefined);
});

test("building effects saved before gold-delta tracking still reverse correctly", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { gold: 2 } };
  b.round.buildingEffects = { barracks: { startedTurn: 1, effect: { gold: -1 } } };
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.equal(b.resources.gold, 3);
});

test("building effects require valid resources and reverse atomically", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { morale: null, gold: 0, supplies: 0 } };
  b.buildings = { tavern: { startedTurn: 1, completed: true }, barracks: { startedTurn: 1, completed: true } };
  assert.match(flow.setBuildingEffects(b, true), /Set the current morale/);
  assert.equal(b.resources.gold, 0);
  b.resources.gold = 1;
  b.resources.morale = 2;
  assert.equal(flow.setBuildingEffects(b, true), "");
  b.resources.morale = 1;
  assert.match(flow.setBuildingEffects(b, false), /morale total/);
  assert.equal(b.resources.gold, 0);
  assert.ok(b.round.buildingEffects);
  b.resources.morale = 2;
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.deepEqual(b.resources, { morale: 0, gold: 1, supplies: 0 });
});

test("stockade built after effects waits until next turn, while undo reverses an applied stockade", () => {
  const b = { ...board(), turn: 1, phase: "base", resources: { morale: 5, gold: 0, supplies: 4 } };
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(flow.startConstruction(b, "stockade"), "");
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.morale, 5);
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.morale, 5);
  b.round = board().round;
  b.turn++;
  assert.equal(flow.setBuildingEffects(b, true), "");
  assert.equal(b.resources.morale, 6);

  const early = { ...board(), turn: 1, phase: "base", resources: { morale: 5, gold: 0, supplies: 4 } };
  assert.equal(flow.startConstruction(early, "stockade"), "");
  assert.equal(flow.setBuildingEffects(early, true), "");
  assert.equal(early.resources.morale, 6);
  assert.equal(flow.undoConstruction(early, "stockade"), "");
  assert.deepEqual(early.resources, { morale: 5, gold: 0, supplies: 4 });
  assert.equal(flow.setBuildingEffects(early, false), "");
  assert.equal(early.resources.morale, 5);
});

test("undoing a rebuilt stockade does not reverse the destroyed stockade's earlier effect", () => {
  const b = { ...board(), turn: 2, phase: "base", resources: { morale: 5, gold: 0, supplies: 4 } };
  b.buildings = { stockade: { startedTurn: 1, completed: true } };
  assert.equal(flow.setBuildingEffects(b, true), "");
  delete b.buildings.stockade;
  assert.equal(flow.startConstruction(b, "stockade"), "");
  assert.equal(flow.undoConstruction(b, "stockade"), "");
  assert.equal(b.resources.morale, 6);
  assert.equal(flow.setBuildingEffects(b, false), "");
  assert.equal(b.resources.morale, 5);
});

test("requires a crisis decision and responders when a crisis occurs", () => {
  const b = board();
  assert.match(flow.crisisError(b), /Specify/);
  b.round.crisis = "yes";
  assert.match(flow.crisisError(b), /at least one/);
  b.round.assignments.amara = "crisis";
  assert.equal(flow.crisisError(b), "");
  b.round.crisis = "no";
  assert.match(flow.crisisError(b), /Remove/);
});

test("validates party and idle assignment limits and hero states", () => {
  const b = board();
  assert.match(flow.partyError(b, heroes), /at least one/);
  b.round.assignments["ajax-aurelius"] = "scenario";
  b.round.assignments.kijo = "scenario";
  assert.match(flow.assignmentError(b, heroes, heroes[2], "scenario"), /two Martial/);
  b.heroStates["grey-wolf"] = "Injured";
  assert.match(flow.assignmentError(b, heroes, heroes[2], "scenario"), /available or tired/);
  assert.match(flow.assignmentError(b, heroes, heroes[2], "idle"), /must be available/);
  b.round.assignments["moss-beard"] = "idle";
  assert.equal(flow.partyError(b, heroes), "");
  b.heroStates.kijo = "Exhausted";
  assert.match(flow.partyError(b, heroes), /available or tired/);
});

test("requires a scenario outcome and knockout result for each participating hero", () => {
  const b = board();
  b.round.assignments.kijo = "scenario";
  assert.match(flow.resultError(b, heroes), /scenario name/);
  b.round.scenario = "Test scenario";
  assert.match(flow.resultError(b, heroes), /outcome/);
  b.round.outcome = "Victory";
  assert.match(flow.resultError(b, heroes), /Kijo/);
  b.round.knockedOut.kijo = "no";
  assert.equal(flow.resultError(b, heroes), "");
});

test("derives knockout status from survived turns", () => {
  const b = board();
  flow.setKnockedOutFromSurvival(b.round, "kijo", 0);
  assert.equal(b.round.knockedOut.kijo, "yes");
  flow.setKnockedOutFromSurvival(b.round, "kijo", 5);
  assert.equal(b.round.knockedOut.kijo, "yes");
  flow.setKnockedOutFromSurvival(b.round, "kijo", 6);
  assert.equal(b.round.knockedOut.kijo, "no");
  flow.setKnockedOutFromSurvival(b.round, "kijo", undefined);
  assert.equal(b.round.knockedOut.kijo, undefined);
});

test("final battle includes every hero without losing crisis XP or carrying idle tasks forward", () => {
  const b = board();
  const { states, stateFor } = sheets();
  b.round.allHeroesScenario = true;
  b.round.scenario = "The Final Battle";
  b.round.outcome = "Victory";
  b.round.assignments = { amara: "crisis", "moss-beard": "idle" };
  b.heroStates.kijo = "Injured";
  assert.equal(flow.partyError(b, heroes), "");
  assert.match(flow.resultError(b, heroes), /Ajax Aurelius/);
  for (const hero of heroes) {
    const slug = hero.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    b.round.knockedOut[slug] = "no";
  }
  b.round.knockedOut.kijo = "yes";
  assert.equal(flow.resultError(b, heroes), "");
  flow.resolveTurn(b, heroes, stateFor);
  assert.equal(states.Amara.xp, 50);
  assert.equal(b.heroStates.kijo, "Injured");
  assert.deepEqual(b.round.assignments, {});
  assert.equal(b.round.completedAssignments["moss-beard"], "scenario");
  assert.equal(b.round.completedAssignments.amara, "crisis");
});

test("awards previous archetype idle XP once and skips other and pre-update tasks", () => {
  const b = board();
  const { states, stateFor } = sheets();
  b.history.push({ idleAssignments: { "ajax-aurelius": "idle", kijo: "other" } });
  assert.match(flow.assignmentError(b, heroes, heroes[0], "crisis"), /crisis/);
  b.round.crisis = "yes";
  assert.match(flow.assignmentError(b, heroes, heroes[0], "crisis"), /previous idle/);
  flow.resolveIdle(b, heroes, stateFor);
  flow.resolveIdle(b, heroes, stateFor);
  assert.equal(states["Ajax Aurelius"].xp, 30);
  assert.equal(states.Kijo.xp, 0);
  assert.equal(flow.previousIdle(b, heroes).length, 0);
  b.round.idleResolved = false;
  flow.resolveIdle(b, heroes, stateFor);
  assert.equal(states["Ajax Aurelius"].xp, 30);
  const old = board();
  old.history.push({ idleHeroes: "Ajax Aurelius", assignments: "Ajax Aurelius: archetype idle" });
  flow.resolveIdle(old, heroes, stateFor);
  assert.equal(states["Ajax Aurelius"].xp, 30);
});

test("resolves crisis XP and hero states once, preserving idle assignments and history snapshot", () => {
  const b = board();
  const { states, stateFor } = sheets();
  b.round.assignments = { "ajax-aurelius": "scenario", kijo: "scenario", "inquisitor-daegon-kalth": "crisis", amara: "crisis", "moss-beard": "idle" };
  b.round.knockedOut = { "ajax-aurelius": "yes", kijo: "no" };
  b.heroStates = { "ajax-aurelius": "Available", kijo: "Tired", "inquisitor-daegon-kalth": "Tired", amara: "Available", "grey-wolf": "Exhausted" };
  flow.resolveTurn(b, heroes, stateFor);
  flow.resolveTurn(b, heroes, stateFor);
  assert.equal(states.Amara.xp, 50);
  assert.equal(states["Inquisitor Daegon Kalth"].xp, 50);
  assert.deepEqual(b.heroStates, {
    "ajax-aurelius": "Injured", kijo: "Exhausted", "inquisitor-daegon-kalth": "Tired",
    amara: "Tired", "grey-wolf": "Available", "moss-beard": "Available",
  });
  assert.deepEqual(b.round.assignments, { "moss-beard": "idle" });
  assert.equal(b.round.completedAssignments.amara, "crisis");
});

test("does not repeat updates already performed in a pre-update turn", () => {
  const b = board();
  const { states, stateFor } = sheets();
  b.round.legacy = true;
  b.round.legacyCrisisXp = "yes";
  b.round.legacyHeroStates = "yes";
  b.round.assignments.amara = "crisis";
  b.heroStates.amara = "Tired";
  flow.resolveTurn(b, heroes, stateFor);
  assert.equal(states.Amara.xp, 0);
  assert.equal(b.heroStates.amara, "Tired");
  assert.deepEqual(b.round.assignments, {});
});

test("completes only unfinished hero state updates in a partially resolved legacy turn", () => {
  const b = board();
  const { states, stateFor } = sheets();
  b.round.legacy = true;
  b.round.legacyCrisisXp = "no";
  b.round.legacyHeroStates = "no";
  b.round.checks["resolve-1"] = true;
  b.round.assignments = { kijo: "scenario", amara: "crisis" };
  b.round.knockedOut = { kijo: "no" };
  b.heroStates = { kijo: "Tired", amara: "Tired", "grey-wolf": "Exhausted" };
  flow.resolveTurn(b, heroes, stateFor);
  assert.equal(states.Amara.xp, 50);
  assert.equal(b.heroStates.kijo, "Tired");
  assert.equal(b.heroStates.amara, "Tired");
  assert.equal(b.heroStates["grey-wolf"], "Available");
});
