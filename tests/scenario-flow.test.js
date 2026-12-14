const test = require("node:test");
const assert = require("node:assert/strict");
const flow = require("../scenario-flow.js");
const scenarios = require("../scenarios.json");

const heroes = [{ id: "amara", name: "Amara" }, { id: "kijo", name: "Kijo" }];
const scenario = { objectiveXp: [18, 10], successXp: 30, survivalXp: 6 };

function setup() {
  const states = { amara: { xp: 40 }, kijo: { xp: 20 } };
  return { states, stateFor: (hero) => states[hero.id] };
}

test("shares monsters, secured objectives and victory XP, rounding up and adding survival", () => {
  const sheet = {
    kills: { one: { hero: "amara", xp: 13 }, two: { hero: "", xp: 8 } },
    checks: { 0: true, 1: false },
    fields: { "other-party-xp": "2" },
    survivalTurns: { amara: 6, kijo: 0 },
  };
  const result = flow.calculate(sheet, scenario, ["amara", "kijo"], "Victory");
  assert.deepEqual(result, {
    error: "", monsterXp: 21, objectiveXp: 18, otherXp: 2, successXp: 30,
    partyXp: 71, share: 36, byHero: { amara: 72, kijo: 36 },
  });
  const failed = flow.calculate(sheet, scenario, ["amara", "kijo"], "Defeat");
  assert.equal(failed.successXp, 0);
  assert.equal(failed.partyXp, 41);
  assert.equal(failed.share, 21);
});

test("enforces 0–6 survived turns and the scenario-specific survival rate", () => {
  const special = { ...scenario, survivalXp: 12 };
  assert.equal(flow.calculate({ survivalTurns: { amara: 6 } }, special, ["amara"], "").byHero.amara, 72);
  for (const turns of [-1, 7, 1.5, "6"]) {
    assert.match(flow.calculate({ survivalTurns: { amara: turns } }, scenario, ["amara"], "").error, /0 and 6/);
  }
  for (const other of ["-1", "1.5", "not a number"]) {
    assert.match(flow.calculate({ fields: { "other-party-xp": other } }, scenario, [], "").error, /non-negative/);
  }
});

test("suggests deterministic resource gains from outcome and secured objectives", () => {
  const caravan = scenarios[0];
  const sheet = { checks: { 0: true, 2: true } };
  assert.deepEqual(flow.resourceFields(sheet, caravan, ""), { supplies: "2" });
  assert.deepEqual(flow.resourceFields(sheet, caravan, "Victory"), { morale: "1", supplies: "2" });
  assert.deepEqual(flow.resourceFields(sheet, caravan, "Defeat"), { supplies: "2" });
  assert.deepEqual(flow.resourceFields({ checks: { 0: true } }, scenarios[2], "Victory"), { morale: "2" });
  assert.deepEqual(flow.resourceFields({}, scenarios[3], "Victory"), { time: "3", morale: "2" });
  assert.deepEqual(flow.resourceFields({}, scenarios[4], "Victory"), { morale: "1", supplies: "5" });
  assert.deepEqual(flow.resourceFields({ checks: { 1: true } }, scenarios[1], "Victory"), { morale: "1" });
  assert.deepEqual(flow.resourceFields({}, scenarios[6], "Victory"), { morale: "1" });
});

test("preserves manual rewards and avoids changing legacy applied rewards", () => {
  const caravan = scenarios[0];
  const sheet = { fields: { morale: "", supplies: "7" }, checks: { 0: true } };
  assert.deepEqual(flow.resourceFields(sheet, caravan, "Victory"), { morale: "", supplies: "7" });
  const legacy = { appliedResources: { morale: 1 }, fields: {} };
  assert.deepEqual(flow.resourceFields(legacy, caravan, "Victory"), {});
  const automatic = { appliedResources: { morale: 1 }, autoResourceRewards: true };
  assert.deepEqual(flow.resourceFields(automatic, caravan, "Defeat"), {});
  assert.deepEqual(flow.resourceFields(automatic, caravan, "Victory"), { morale: "1" });
});

test("adds entered scenario resource rewards to campaign totals", () => {
  const resources = { clock: 4, morale: 12, supplies: 2, gold: 7 };
  const result = flow.applyResourceRewards(resources, {
    time: "1", morale: "3", supplies: "2", gold: "",
  });
  assert.deepEqual(result, {
    error: "", resources: { clock: 5, morale: 15, supplies: 4, gold: 7 },
    appliedRewards: { time: 1, morale: 3, supplies: 2, gold: 0 },
  });
  assert.deepEqual(resources, { clock: 4, morale: 12, supplies: 2, gold: 7 });
});

test("applies only resource reward changes after completing a scenario", () => {
  const resources = { clock: 4, morale: 12, supplies: 2, gold: 7 };
  const first = flow.applyResourceRewards(resources, { time: "1", morale: "3", gold: "2" });
  const repeated = flow.applyResourceRewards(first.resources, { time: "1", morale: "3", gold: "2" }, first.appliedRewards);
  assert.deepEqual(repeated.resources, first.resources);
  const edited = flow.applyResourceRewards(repeated.resources, { time: "2", morale: "", gold: "1" }, repeated.appliedRewards);
  assert.deepEqual(edited.resources, { clock: 6, morale: 12, supplies: 2, gold: 8 });
  assert.deepEqual(edited.appliedRewards, { time: 2, morale: 0, supplies: 0, gold: 1 });
});

test("rejects reversing applied resource rewards when the current total is insufficient", () => {
  const resources = { clock: 4, morale: 1, supplies: 2, gold: 7 };
  const result = flow.applyResourceRewards(resources, { morale: "0" }, { morale: 3 });
  assert.match(result.error, /morale total/);
  assert.equal(resources.morale, 1);
});

test("rejects resource rewards without a known starting total or with invalid totals", () => {
  assert.match(flow.applyResourceRewards(
    { clock: null, morale: 12, supplies: 2, gold: 7 }, { time: "1" },
  ).error, /Set the current reinforcement clock/);
  assert.match(flow.applyResourceRewards(
    { clock: Number.MAX_SAFE_INTEGER, morale: 12, supplies: 2, gold: 7 }, { time: "1" },
  ).error, /reinforcement clock total/);
  assert.match(flow.applyResourceRewards(
    { clock: 4, morale: 12, supplies: 2, gold: 7 }, { gold: "1.5" },
  ).error, /whole-number/);
});

test("reconciles party changes and repeated calculations without double awards", () => {
  const { states, stateFor } = setup();
  const first = { kills: { one: { hero: "", xp: 11 } }, survivalTurns: { amara: 2 } };
  assert.equal(flow.reconcile({}, first, scenario, ["amara"], "Defeat", heroes, stateFor).error, "");
  assert.equal(states.amara.xp, 63);
  const second = { ...first, survivalTurns: { amara: 2, kijo: 1 } };
  assert.equal(flow.reconcile(first, second, scenario, ["amara", "kijo"], "Defeat", heroes, stateFor).error, "");
  assert.deepEqual(states, { amara: { xp: 58 }, kijo: { xp: 32 } });
  const repeat = { ...second };
  assert.equal(flow.reconcile(second, repeat, scenario, ["amara", "kijo"], "Defeat", heroes, stateFor).error, "");
  assert.deepEqual(states, { amara: { xp: 58 }, kijo: { xp: 32 } });
  const removed = { ...repeat, kills: {} };
  assert.equal(flow.reconcile(repeat, removed, scenario, ["kijo"], "Defeat", heroes, stateFor).error, "");
  assert.deepEqual(states, { amara: { xp: 40 }, kijo: { xp: 26 } });
});

test("migrates only existing killer awards once, including when no party is selected", () => {
  const { states, stateFor } = setup();
  const old = { kills: { one: { hero: "amara", xp: 11 } } };
  states.amara.xp += 11;
  const noParty = { ...old };
  assert.equal(flow.reconcile(old, noParty, scenario, [], "", heroes, stateFor).error, "");
  assert.deepEqual(states, { amara: { xp: 40 }, kijo: { xp: 20 } });
  const newParty = { ...noParty };
  assert.equal(flow.reconcile(noParty, newParty, scenario, ["amara", "kijo"], "", heroes, stateFor).error, "");
  assert.deepEqual(states, { amara: { xp: 46 }, kijo: { xp: 26 } });
  assert.deepEqual(newParty.appliedXp, { amara: 6, kijo: 6 });
});

test("rejects impossible reversals atomically", () => {
  const { states, stateFor } = setup();
  const previous = { appliedXp: { amara: 10, kijo: 30 }, xpVersion: 1 };
  const next = { kills: {} };
  states.kijo.xp = 5;
  assert.match(flow.reconcile(previous, next, scenario, [], "", heroes, stateFor).error, /Kijo/);
  assert.deepEqual(states, { amara: { xp: 40 }, kijo: { xp: 5 } });
  assert.equal(next.appliedXp, undefined);
});
