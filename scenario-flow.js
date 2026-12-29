const ScenarioFlow = (() => {
  const aftermath = {
    1: { required: 2 },
    2: { unlocks: [3, 5, 10] },
    4: { required: 6 },
    6: { unlocks: [7, 8, 9, 11, 13] },
    11: { unlocks: [25] },
    12: { unlocks: [14] },
    13: { unlocks: [19] },
    14: { unlocks: [15] },
    15: { unlocks: [17] },
    17: { required: 18 },
    18: { unlocks: [20] },
    20: { unlocks: [21, 22, 23, 24, 29] },
    22: { unlocks: [26] },
    26: { required: 27 },
    27: { unlocks: [30] },
    30: { unlocks: [32] },
  };
  const requirements = {
    6: { hero: "Kar Bjornson" },
    7: { hero: "Dalnon the Dashing" },
    8: { hero: "Moss Beard" },
    9: { hero: "Brother Boldstand" },
    10: { hero: "Kijo" },
    12: { turn: 9 },
    14: { turn: 11 },
    15: { hero: "Grey Wolf" },
    17: { turn: 13 },
    20: { hero: "Amara" },
    21: { hero: "Tatianne" },
    22: { turn: 15 },
    23: { hero: "Song of the Phoenix" },
    24: { hero: "Ajax Aurelius" },
    26: { turn: 17, building: "siege-grounds" },
    27: { hero: "Inquisitor Daegon Kalth" },
    29: { hero: "Jib Job" },
    30: { turn: 19 },
    32: { turn: 19 },
    33: { morale: 20 },
    34: { morale: 60 },
    35: { morale: 100 },
  };
  const expansion = [[33, 20], [34, 60], [35, 100]];
  const recurringRewards = {
    7: { gold: 2 },
    8: { supplies: 1 },
    9: { morale: 1 },
  };

  function recordRecurringReward(board, scenarioId, outcome) {
    if (!recurringRewards[scenarioId] || !isVictory(outcome)) return;
    if (!board.scenarioBonuses) board.scenarioBonuses = {};
    board.scenarioBonuses[scenarioId] = true;
  }

  function recurringBonuses(board) {
    return Object.entries(recurringRewards)
      .filter(([id]) => board.scenarioBonuses && board.scenarioBonuses[id])
      .map(([id, effect]) => ({ id: Number(id), effect }));
  }

  function observeMorale(board) {
    const tracking = board.scenarioAvailability;
    const morale = board.resources && board.resources.morale;
    if (tracking && tracking.ghorgantus && Number.isSafeInteger(morale) && morale >= 0) {
      tracking.highestMorale = Math.max(tracking.highestMorale || 0, morale);
    }
  }

  function availability(board, scenarios) {
    const tracking = board.scenarioAvailability || {};
    const unlocked = new Set([1]);
    const pending = [];
    const played = new Set();
    const victories = new Set();
    for (const [index, entry] of (board.history || []).entries()) {
      const scenario = scenarios.find((item) => item.id === entry.scenarioId) ||
        scenarios.find((item) => item.title.toLowerCase() === (entry.scenario || "").trim().toLowerCase());
      if (!scenario) continue;
      played.add(scenario.id);
      if (isVictory(entry.outcome)) victories.add(scenario.id);
      unlocked.add(scenario.id);
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].id === scenario.id) pending.splice(i, 1);
      }
      if (!hasKnownOutcome(entry.outcome)) continue;
      if ((scenario.id === 1 || scenario.id === 2) && !isVictory(entry.outcome)) continue;
      const result = aftermath[scenario.id] || {};
      (result.unlocks || []).forEach((id) => unlocked.add(id));
      if (result.required) {
        unlocked.add(result.required);
        pending.push({ id: result.required, key: `history-${index}`, source: "Scenario aftermath" });
      }
    }
    if (tracking.ghorgantus) {
      for (const [id, threshold] of expansion) {
        if ((tracking.highestMorale || 0) >= threshold && !played.has(id)) {
          unlocked.add(id);
          pending.unshift({ id, key: `expansion-${id}`, source: `Ghorgantus: morale reached ${threshold}` });
        }
      }
    }
    // Earlier Ghorgantus thresholds take precedence when several are pending.
    const expansionPending = pending.filter((item) => item.key.startsWith("expansion-")).reverse();
    const otherPending = pending.filter((item) => !item.key.startsWith("expansion-"));
    if (tracking.requiredId) {
      unlocked.add(tracking.requiredId);
      otherPending.unshift({ id: tracking.requiredId, key: "manual", source: "Manually required" });
    }
    const required = [...expansionPending, ...otherPending].map((item) => ({
      ...item, dismissed: Boolean((tracking.dismissed || {})[item.key]),
    }));
    return { unlocked, required, victories };
  }

  function scenarioWarnings(board, scenario, party, scenarios) {
    const tracking = board.scenarioAvailability || {};
    const state = availability(board, scenarios);
    const warnings = [];
    const required = state.required.find((item) => !item.dismissed);
    if (required && (!scenario || scenario.id !== required.id)) {
      const target = scenarios.find((item) => item.id === required.id);
      if (target) warnings.push(`Required next: ${target.title} (${required.source}).`);
    }
    if (!scenario || !scenario.id) return warnings;
    const override = (tracking.overrides || {})[scenario.id];
    if (override === "unavailable" || (override !== "available" && !state.unlocked.has(scenario.id))) {
      warnings.push("This scenario is not marked as unlocked. Check the Campaign Map or mark it available.");
    }
    const rule = requirements[scenario.id] || {};
    if (rule.turn && board.turn < rule.turn) warnings.push(`Cannot be attempted before campaign turn ${rule.turn}.`);
    if (rule.hero && !party.some((hero) => hero.name === rule.hero)) warnings.push(`The party must contain ${rule.hero}.`);
    if (rule.building && !(board.buildings && board.buildings[rule.building] && board.buildings[rule.building].completed)) {
      warnings.push("The Siege Grounds must be built before this scenario.");
    }
    if (rule.morale && (!board.resources || !Number.isSafeInteger(board.resources.morale) || board.resources.morale < rule.morale)) {
      warnings.push(`Listed requirement: morale ${rule.morale} or higher. Check the rules if morale has since fallen.`);
    }
    return warnings;
  }

  function isVictory(outcome) {
    return /^(victory|success|win|won)$/i.test((outcome || "").trim());
  }

  function hasKnownOutcome(outcome) {
    return isVictory(outcome) || /^(defeat|failure|loss|lost)$/i.test((outcome || "").trim());
  }

  function previousAwards(sheet) {
    if (sheet.appliedXp) return sheet.appliedXp;
    const awards = {};
    for (const kill of Object.values(sheet.kills || {})) {
      if (kill.hero) awards[kill.hero] = (awards[kill.hero] || 0) + kill.xp;
    }
    return awards;
  }

  function calculate(sheet, scenario, participants, outcome) {
    let monsterXp = 0;
    for (const kill of Object.values(sheet.kills || {})) {
      if (!Number.isSafeInteger(kill.xp) || kill.xp < 0) return { error: "A monster has an invalid XP reward." };
      monsterXp += kill.xp;
    }
    const objectiveXp = (scenario.objectiveXp || []).reduce((total, xp, index) =>
      total + ((sheet.checks || {})[index] ? xp : 0), 0);
    const rawOther = (sheet.fields || {})["other-party-xp"];
    const otherXp = rawOther === "" || rawOther === undefined ? 0 : Number(rawOther);
    if (!Number.isSafeInteger(otherXp) || otherXp < 0) return { error: "Enter non-negative whole-number extra party XP." };
    const successXp = isVictory(outcome) ? (scenario.successXp || 0) : 0;
    const partyXp = monsterXp + objectiveXp + otherXp + successXp;
    if (!Number.isSafeInteger(partyXp) || partyXp < 0) return { error: "The party XP total is invalid or too large." };
    const share = participants.length ? Math.ceil(partyXp / participants.length) : 0;
    const rate = scenario.survivalXp || 6;
    const byHero = {};
    for (const id of participants) {
      const turns = (sheet.survivalTurns || {})[id];
      if (turns !== undefined && (!Number.isInteger(turns) || turns < 0 || turns > 6)) {
        return { error: "Enter between 0 and 6 full turns survived for each hero." };
      }
      const xp = share + (turns === undefined ? 0 : turns * rate);
      if (!Number.isSafeInteger(xp)) return { error: "A hero's scenario XP is too large." };
      byHero[id] = xp;
    }
    return { error: "", monsterXp, objectiveXp, otherXp, successXp, partyXp, share, byHero };
  }

  function resourceFields(sheet, scenario, outcome) {
    const fields = { ...sheet.fields };
    if (sheet.appliedResources && !sheet.autoResourceRewards) return fields;

    const rules = scenario.rules || [];
    const checks = sheet.checks || {};
    const selected = (pattern) => (scenario.checks || []).filter((check, index) =>
      checks[index] && pattern.test(check)).length;
    const suggestions = {};
    const clock = rules.map((rule) => /^Reinforcements Clock: Add (\d+) turns? to the Reinforcements Clock\.$/i.exec(rule)).find(Boolean);
    if (clock) suggestions.time = Number(clock[1]);
    if (isVictory(outcome)) {
      const morale = (scenario.outcomes || []).map((text) => /^Scenario Victory: Morale \+(\d+)$/i.exec(text)).find(Boolean);
      if (morale) suggestions.morale = Number(morale[1]);
      const supplies = rules.map((rule) => /^Benefit of Success: The Party receives (\d+) Supplies\.$/i.exec(rule)).find(Boolean);
      if (supplies) suggestions.supplies = Number(supplies[1]);
    }
    if (rules.some((rule) => /^Freed Captive Bonus: Each captive freed grants 1 Morale and 10 Party Exp\.$/i.test(rule))) {
      suggestions.morale = (suggestions.morale || 0) + selected(/^Captive \d+$/);
    }
    if (rules.some((rule) => /^Treasure Chest Bonus: Each Treasure Chest secured grants the Party 18 party Exp and 1 Supply\.$/i.test(rule))) {
      suggestions.supplies = (suggestions.supplies || 0) + selected(/^Treasure Chest \d+$/);
    }
    for (const [key, value] of Object.entries(suggestions)) {
      if (fields[key] === undefined && value > 0) fields[key] = String(value);
    }
    return fields;
  }

  function applyResourceRewards(resources, fields, applied = {}) {
    const rewards = [
      ["time", "clock", "reinforcement clock"],
      ["morale", "morale", "morale"],
      ["supplies", "supplies", "supplies"],
      ["gold", "gold", "gold"],
    ];
    const next = { ...resources };
    const appliedRewards = {};
    for (const [field, resource, label] of rewards) {
      const raw = (fields || {})[field];
      const amount = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "") ? 0 : Number(raw);
      const previous = applied[field] === undefined ? 0 : applied[field];
      if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(previous) || previous < 0) {
        return { error: "Enter non-negative whole-number scenario resource rewards." };
      }
      appliedRewards[field] = amount;
      const difference = amount - previous;
      if (difference === 0) continue;
      const current = resources[resource];
      if (!Number.isSafeInteger(current) || current < 0) {
        return { error: `Set the current ${label} on the campaign board before applying this scenario reward.` };
      }
      const total = current + difference;
      if (!Number.isSafeInteger(total) || total < 0) {
        return { error: `The ${label} total is invalid or too large.` };
      }
      next[resource] = total;
    }
    return { error: "", resources: next, appliedRewards };
  }

  function reconcile(previous, next, scenario, participants, outcome, heroes, stateFor) {
    const result = calculate(next, scenario, participants, outcome);
    if (result.error) return result;
    const before = previousAwards(previous);
    const ids = new Set([...Object.keys(before), ...Object.keys(result.byHero)]);
    const changes = [];
    for (const id of ids) {
      const hero = heroes.find((item) => item.id === id);
      const oldXp = before[id] === undefined ? 0 : before[id];
      if (!hero || !Number.isSafeInteger(oldXp) || oldXp < 0) {
        return { error: "A previously awarded scenario XP record is invalid." };
      }
      const state = stateFor(hero);
      const nextXp = state.xp - oldXp + (result.byHero[id] || 0);
      if (!Number.isSafeInteger(state.xp) || !Number.isSafeInteger(nextXp) || nextXp < 0) {
        return { error: `Cannot adjust ${hero.name}'s scenario XP; check their current XP first.` };
      }
      changes.push({ state, nextXp });
    }
    changes.forEach(({ state, nextXp }) => { state.xp = nextXp; });
    next.appliedXp = result.byHero;
    next.xpVersion = 1;
    return result;
  }

  return { availability, observeMorale, scenarioWarnings, isVictory, hasKnownOutcome, previousAwards, calculate, resourceFields, applyResourceRewards, reconcile, recordRecurringReward, recurringBonuses };
})();

if (typeof module !== "undefined" && module.exports) module.exports = ScenarioFlow;
