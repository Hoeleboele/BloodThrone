const StrategicFlow = (() => {
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const stateOf = (board, hero) => board.heroStates[slug(hero.name)] || "Available";

  function previousIdle(board, heroes) {
    const last = board.history[board.history.length - 1];
    if (!last || board.round.idleResolved) return [];
    if (last.idleAssignments) {
      return heroes.filter((hero) => ["idle", "other"].includes(last.idleAssignments[slug(hero.name)]));
    }
    const idleNames = (last.idleHeroes || "").split(", ");
    const assignments = (last.assignments || "").split("; ");
    return heroes.filter((hero) => idleNames.includes(hero.name) ||
      assignments.includes(`${hero.name}: other idle / forging`));
  }

  function assignmentError(board, heroes, hero, assignment, state = stateOf(board, hero)) {
    const id = slug(hero.name);
    if (assignment === "scenario" && !["Available", "Tired"].includes(state)) {
      return `${hero.name} must be available or tired to join the scenario.`;
    }
    if (assignment === "idle" && state !== "Available") {
      return `${hero.name} must be available for an archetype idle task.`;
    }
    if (assignment === "crisis" && board.round.crisis !== "yes") {
      return "Mark the event as a crisis before assigning responders.";
    }
    if (assignment === "crisis" && previousIdle(board, heroes).includes(hero)) {
      return `${hero.name} is still on a previous idle task until the idle resolution step.`;
    }
    if (assignment === "scenario" || assignment === "idle") {
      const count = heroes.filter((other) => other.archetype === hero.archetype &&
        slug(other.name) !== id && board.round.assignments[slug(other.name)] === assignment).length;
      if (assignment === "scenario" && count >= 2) return `At most two ${hero.archetype} heroes may join the scenario.`;
      if (assignment === "idle" && count >= 1) return `At most one ${hero.archetype} hero may take an archetype idle task.`;
    }
    return "";
  }

  function crisisError(board) {
    const crisis = board.round.crisis;
    const responders = Object.values(board.round.assignments).filter((value) => value === "crisis").length;
    if (crisis !== "yes" && crisis !== "no") return "Specify whether the event is a crisis.";
    if (crisis === "yes" && !responders) return "Assign at least one crisis responder before continuing.";
    if (crisis === "no" && responders) return "Remove crisis responders or mark the event as a crisis.";
    return "";
  }

  function partyError(board, heroes) {
    if (board.round.allHeroesScenario) return "";
    if (!heroes.some((hero) => board.round.assignments[slug(hero.name)] === "scenario")) {
      return "Assign at least one hero to the scenario.";
    }
    for (const hero of heroes) {
      const assignment = board.round.assignments[slug(hero.name)];
      const error = assignmentError(board, heroes, hero, assignment);
      if (error) return error;
    }
    return "";
  }

  function resultError(board, heroes) {
    if (!board.round.scenario.trim()) return "Enter the scenario name first.";
    if (!board.round.outcome.trim()) return "Enter the scenario outcome first.";
    const participants = board.round.allHeroesScenario ? heroes
      : heroes.filter((hero) => board.round.assignments[slug(hero.name)] === "scenario");
    if (!participants.length) return "Assign at least one hero to the scenario.";
    const missing = participants.find((hero) => !["yes", "no"].includes(board.round.knockedOut[slug(hero.name)]));
    return missing ? `Record whether ${missing.name} was knocked out.` : "";
  }

  function setKnockedOutFromSurvival(round, heroId, survivedTurns) {
    if (survivedTurns === undefined) {
      delete round.knockedOut[heroId];
      return;
    }
    round.knockedOut[heroId] = survivedTurns === 6 ? "no" : "yes";
  }

  function resolveIdle(board, heroes, stateFor) {
    if (board.round.idleResolved) return;
    const previous = board.history[board.history.length - 1];
    const alreadyHandled = board.round.legacy && board.round.checks["idle-1"];
    if (previous && previous.idleAssignments && !previous.idleXpResolved && !alreadyHandled) {
      heroes.forEach((hero) => {
        if (previous.idleAssignments[slug(hero.name)] === "idle") stateFor(hero).xp += 30;
      });
    }
    if (previous && previous.idleAssignments) previous.idleXpResolved = true;
    board.round.idleResolved = true;
  }

  function resolveTurn(board, heroes, stateFor) {
    const round = board.round;
    if (round.turnResolved) return;
    const assignments = { ...round.assignments };
    const allHeroes = Boolean(round.allHeroesScenario);
    const skipCrisisXp = round.legacy && round.legacyCrisisXp === "yes";
    heroes.forEach((hero) => {
      const id = slug(hero.name);
      const role = assignments[id];
      const state = stateOf(board, hero);
      const skipStates = round.legacy && (round.legacyHeroStates === "yes" ||
        (role === "crisis" && (round.checks["resolve-0"] || round.checks["resolve-1"])) ||
        (role === "scenario" && round.checks["resolve-1"]) ||
        (!["scenario", "crisis"].includes(role) && round.checks["resolve-2"]));
      if (role === "crisis" && !skipCrisisXp) stateFor(hero).xp += 50;
      if (!skipStates) {
        if ((role === "scenario" || allHeroes) && round.knockedOut[id] === "yes") board.heroStates[id] = "Injured";
        else if (role === "scenario" || role === "crisis" || allHeroes) {
          if (state === "Available") board.heroStates[id] = "Tired";
          else if (state === "Tired") board.heroStates[id] = hero.name === "Inquisitor Daegon Kalth" ? "Tired" : "Exhausted";
        } else board.heroStates[id] = "Available";
      }
      if (role === "scenario" || role === "crisis" || allHeroes) delete round.assignments[id];
    });
    round.completedAssignments = allHeroes
      ? Object.fromEntries(heroes.map((hero) => {
        const id = slug(hero.name);
        return [id, assignments[id] === "crisis" ? "crisis" : "scenario"];
      })) : assignments;
    round.turnResolved = true;
  }

  return {
    previousIdle, assignmentError, crisisError, partyError, resultError,
    setKnockedOutFromSurvival, resolveIdle, resolveTurn,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = StrategicFlow;
