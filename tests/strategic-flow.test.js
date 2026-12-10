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
