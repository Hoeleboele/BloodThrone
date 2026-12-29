const StrategicFlow = (() => {
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const stateOf = (board, hero) => board.heroStates[slug(hero.name)] || "Available";

  const buildings = [
    { id: "stockade", name: "Stockade", cost: 2, instant: true, effect: { morale: 1 } },
    { id: "tavern", name: "Tavern", cost: 2, effect: { morale: 2 } },
    { id: "merchant-stall", name: "Merchant stall", cost: 4, effect: { gold: 1 } },
    { id: "siege-grounds", name: "Siege grounds", cost: 5, effect: { morale: 2 } },
    { id: "barracks", name: "Barracks", cost: 4, effect: { gold: -1 } },
    { id: "shrine", name: "Shrine to the deh'vas", cost: 4, effect: { gold: -1 } },
    { id: "blacksmith", name: "Blacksmith", cost: 4, effect: { supplies: 1 } },
    { id: "library", name: "Library", cost: 4, effect: { gold: -1 } },
  ];

  function adjustBuildingResources(resources, effects, direction, floorGold = false) {
    const deltas = {};
    for (const effect of effects) {
      for (const [resource, amount] of Object.entries(effect)) {
        deltas[resource] = (deltas[resource] || 0) + direction * amount;
      }
    }
    const next = { ...resources };
    for (const [resource, delta] of Object.entries(deltas)) {
      const current = resources[resource];
      if (!Number.isSafeInteger(current) || current < 0) {
        return { error: `Set the current ${resource} before adjusting building effects.` };
      }
      const value = floorGold && resource === "gold" ? Math.max(0, current + delta) : current + delta;
      if (!Number.isSafeInteger(value) || value < 0) {
        return { error: `Cannot adjust building effects: the ${resource} total would be invalid.` };
      }
      next[resource] = value;
    }
    return { error: "", resources: next };
  }

  function setBuildingEffects(board, checked, scenarioBonuses = []) {
    const applied = board.round.buildingEffects;
    if (checked && applied) return "";
    if (!checked && !applied) return "Previously recorded building effects cannot be undone automatically.";
    const effects = checked ? Object.fromEntries(buildings
      .filter((building) => {
        const state = board.buildings && board.buildings[building.id];
        return state && state.completed && (!state.effectsStartTurn || state.effectsStartTurn <= board.turn);
      })
      .map((building) => [building.id, { startedTurn: board.buildings[building.id].startedTurn, effect: building.effect }])) : applied;
    const scenarioEffects = checked ? scenarioBonuses.map((bonus) => ({ ...bonus.effect })) : (board.round.scenarioEffects || []);
    let resourceEffects = [...Object.values(effects).map((entry) => entry.effect), ...scenarioEffects];
    if (!checked && board.round.buildingGoldDelta !== undefined) {
      resourceEffects = resourceEffects.map(({ gold, ...other }) => other);
      resourceEffects.push({ gold: board.round.buildingGoldDelta });
    }
    const update = adjustBuildingResources(board.resources, resourceEffects, checked ? 1 : -1, checked);
    if (update.error) return update.error;
    if (checked && resourceEffects.some((effect) => Object.prototype.hasOwnProperty.call(effect, "gold"))) {
      board.round.buildingGoldDelta = update.resources.gold - board.resources.gold;
    }
    board.resources = update.resources;
    if (checked) {
      board.round.buildingEffects = effects;
      board.round.scenarioEffects = scenarioEffects;
    }
    else {
      delete board.round.buildingEffects;
      delete board.round.buildingGoldDelta;
      delete board.round.scenarioEffects;
    }
    return "";
  }

  function constructionError(board, id) {
    const building = buildings.find((item) => item.id === id);
    if (!building) return "Choose a valid building.";
    if (board.phase !== "base") return "Start construction during base management.";
    if (board.round.constructionStarted) return "Only one construction project may be started per turn.";
    if (board.round.constructionSkipped) return "Undo the decision not to build before starting construction.";
    if (board.buildings && board.buildings[id]) return `${building.name} is already built or under construction.`;
    if (!Number.isSafeInteger(board.resources.supplies) || board.resources.supplies < 0) return "Set your current supplies first.";
    if (board.resources.supplies < building.cost) return `Not enough supplies to construct ${building.name}.`;
    return "";
  }

  function startConstruction(board, id) {
    const error = constructionError(board, id);
    if (error) return error;
    const building = buildings.find((item) => item.id === id);
    if (!board.buildings) board.buildings = {};
    board.resources.supplies -= building.cost;
    board.buildings[id] = { startedTurn: board.turn, completed: Boolean(building.instant) };
    if (building.instant && (board.round.buildingEffects || board.round.checks["base-0"])) {
      board.buildings[id].effectsStartTurn = board.turn + 1;
    }
    board.round.constructionStarted = true;
    return "";
  }

  function undoConstruction(board, id) {
    const building = buildings.find((item) => item.id === id);
    const state = board.buildings && board.buildings[id];
    if (!building || !state || !board.round.constructionStarted || state.startedTurn !== board.turn) {
      return "Only construction started this turn can be undone.";
    }
    const appliedEntry = board.round.buildingEffects && board.round.buildingEffects[id];
    const applied = appliedEntry && appliedEntry.startedTurn === state.startedTurn ? appliedEntry.effect : null;
    const effects = [{ supplies: building.cost }];
    if (applied) effects.push(Object.fromEntries(Object.entries(applied).map(([resource, amount]) => [resource, -amount])));
    const update = adjustBuildingResources(board.resources, effects, 1);
    if (update.error) return update.error;
    board.resources = update.resources;
    if (applied) delete board.round.buildingEffects[id];
    delete board.buildings[id];
    delete board.round.constructionStarted;
    delete board.round.checks["base-2"];
    return "";
  }

  function constructionDecisionError(board) {
    return board.round.constructionStarted || board.round.constructionSkipped
      ? "" : "Start construction or choose not to build on the Strategic resources tab first.";
  }

  function skipConstruction(board) {
    if (board.phase !== "base") return "Make the construction decision during base management.";
    if (board.round.constructionStarted) return "Undo the current construction before choosing not to build.";
    board.round.constructionSkipped = true;
    return "";
  }

  function undoSkipConstruction(board) {
    if (!board.round.constructionSkipped) return "There is no decision not to build to undo.";
    delete board.round.constructionSkipped;
    delete board.round.checks["base-2"];
    return "";
  }

  function completeConstruction(board) {
    Object.values(board.buildings || {}).forEach((building) => {
      if (!building.completed && building.startedTurn < board.turn) building.completed = true;
    });
  }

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
    buildings, constructionError, startConstruction, undoConstruction, completeConstruction, setBuildingEffects,
    constructionDecisionError, skipConstruction, undoSkipConstruction,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = StrategicFlow;
