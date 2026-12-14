const ScenarioFlow = (() => {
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

  return { isVictory, hasKnownOutcome, previousAwards, calculate, resourceFields, applyResourceRewards, reconcile };
})();

if (typeof module !== "undefined" && module.exports) module.exports = ScenarioFlow;
