const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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
