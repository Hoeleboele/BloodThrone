(() => {
  "use strict";

  const STORAGE_KEY = "bloodthrone-campaigns-v2";
  const LEGACY_KEY = "bloodthrone-tracker-v1";
  const MAX_LEVEL = 10;
  const XP_PER_LEVEL = 100;
  const HP_GAIN_LEVELS = [3, 5, 7, 9];
  const CLASS_FEAT_LEVELS = [2, 4, 6, 8];
  const GENERAL_FEAT_LEVELS = [3, 7];
  const FEAT_LEVELS = [2, 3, 4, 6, 7, 8];
  const BOOST_LEVELS = [5, 9];

  const STATS = [
    ["hp", "HP"],
    ["accuracy", "Accuracy"],
    ["metaphysics", "Metaphysics"],
    ["finesse", "Finesse"],
    ["denial", "Denial"],
    ["evasion", "Evasion"],
    ["fortitude", "Fortitude"],
    ["will", "Will"],
    ["initiative", "Initiative"],
    ["movement", "Movement"],
    ["class_skills", "Class Skills"],
    ["hp_gained_per_odd_level", "HP Gained / odd level"],
  ];
  const STAT_LABEL = Object.fromEntries(STATS);

  const ATTRIBUTES = [
    ["might", "Might"],
    ["constitution", "Constitution"],
    ["perception", "Perception"],
    ["dexterity", "Dexterity"],
    ["resolve", "Resolve"],
    ["intelligence", "Intelligence"],
  ];
  const ATTR_LABEL = Object.fromEntries(ATTRIBUTES);

  // Which derived stats each attribute feeds, as labelled on the printed sheets.
  const ATTRIBUTE_STATS = {
    might: [],
    constitution: ["hp", "fortitude", "hp_gained_per_odd_level"],
    perception: ["accuracy", "finesse"],
    dexterity: ["evasion"],
    resolve: ["metaphysics", "denial"],
    intelligence: ["will", "class_skills"],
  };

  // Bonuses that are not rows on the sheet but are still worth showing.
  const EXTRA_LABEL = { dr: "Damage Reduction", pd: "PD", power: "Power", consumables: "Consumable Cards" };

  const STAT_ALIASES = {
    hp: "hp", accuracy: "accuracy", metaphysics: "metaphysics", finesse: "finesse", denial: "denial",
    evasion: "evasion", fortitude: "fortitude", will: "will", initiative: "initiative", movement: "movement",
    "class skills": "class_skills", dr: "dr", "damage reduction": "dr", pd: "pd", power: "power",
  };

  const EQUIPMENT_SLOTS = [
    ["main_hand", "Main Hand"],
    ["off_hand", "Off Hand"],
    ["armor", "Armor"],
  ];

  const STRATEGIC_STEPS = [
    { id: "base", title: "Base management", tasks: [
      "Complete last turn's construction and apply building effects and tracked scenario bonuses. Enter other gold income first.",
      "Apply idle-hero and other untracked resource effects; enter gold income before applying building upkeep.",
      "Decide whether to start a construction project (at most one per turn).",
    ] },
    { id: "event", title: "Random event", tasks: [
      "Draw and resolve an event using the morale guidance below.",
      "Record any crisis and assign responding heroes; they cannot join the scenario.",
    ] },
    { id: "idle", title: "Resolve previous idle heroes", tasks: [
      "Resolve remaining idle effects and return those heroes to the roster.",
      "Archetype idle heroes receive 30 XP when you continue; check their sheets for level-ups.",
    ] },
    { id: "prepare", title: "Choose and prepare a scenario", tasks: [
      "Choose an available or mandatory scenario; check expansion priorities if applicable.",
      "Select available or tired heroes, with at most two of each archetype.",
      "Assign eligible heroes to idle tasks or forging, and prepare decks and equipment.",
    ] },
    { id: "scenario", title: "Play the tactical scenario", tasks: [
      "Play the chosen scenario and record its result and rewards.",
    ] },
    { id: "resolve", title: "Resolve heroes and rewards", tasks: [
      "Continuing awards each crisis responder 50 XP and updates hero states automatically.",
      "Knocked-out heroes become injured; Kalth does not become exhausted.",
      "Heroes who did not participate or respond to a crisis become available.",
      "Apply XP, level-ups, scenario resources and changes to average party level.",
    ] },
    { id: "end", title: "End of turn", tasks: [
      "Check that all scenario and other resource adjustments have been applied.",
    ] },
  ];

  const STRATEGY_TABS = [
    ["resources", "Strategic resources"],
    ["phase", "Scenario phase"],
    ["heroes", "Heroes"],
    ["notes", "Notes"],
    ["history", "History"],
  ];

  function isAutomaticStrategicTask(key) {
    return key === "idle-1" || ["resolve-0", "resolve-1", "resolve-2"].includes(key);
  }

  let heroes = [];
  let sheetData = {};
  let scenarios = [];
  let leveling = {};
  let db = { version: 2, campaigns: [] };
  let campaign = null;
  let strategyError = "";
  let levelUpHero = null;
  let savedCampaigns = new Map();
  let lastInputTarget = null;
  let filterCampaign = null;
  let heroFilters = { state: "", attention: "", archetype: "" };
  let campaignSearch = "";
  let pendingTabFocus = "";
  let setupCampaignId = null;
  const scenarioViews = new Map();
  let scenarioReturn = null;
  let previousRoute = null;
  let hostedSession = null;
  let hostSessionBusy = false;

  const app = document.getElementById("app");
  const titleEl = document.getElementById("title");
  const backBtn = document.getElementById("back");
  const menuBtn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu");
  const toastEl = document.getElementById("toast");
  const referenceDialog = document.getElementById("reference-dialog");
  const referenceSearch = document.getElementById("reference-search");
  const referenceResults = document.getElementById("reference-results");
  const referenceAll = document.getElementById("reference-all");
  const referenceStatus = document.getElementById("reference-status");
  const actionDialog = document.getElementById("action-dialog");
  const actionForm = document.getElementById("action-form");
  const actionInput = document.getElementById("action-input");
  const setupDialog = document.getElementById("setup-dialog");
  const setupForm = document.getElementById("setup-form");
  const feedbackDialog = document.getElementById("feedback-dialog");
  const feedbackTitle = document.getElementById("feedback-title");
  const feedbackDescription = document.getElementById("feedback-description");
  let feedbackType = "Bug";
  const referenceRecent = document.getElementById("reference-recent");
  const referenceEntries = RULE_REFERENCE.flatMap((group) => group.entries.map((entry) => ({
    ...entry, category: group.category, source: entry.source || group.source,
  })));
  const referenceSearchStorageKey = "blood-throne-recent-rule-searches";
  const maxRecentReferenceSearches = 6;
  let selectedReference = null;
  let officialEntries = null;
  let referenceRequest = null;
  let referenceTimer = null;
  let recentReferenceSearches = [];

  try {
    const savedSearches = JSON.parse(localStorage.getItem(referenceSearchStorageKey) || "[]");
    if (Array.isArray(savedSearches)) {
      recentReferenceSearches = savedSearches.filter((query) => typeof query === "string" && query.trim())
        .slice(0, maxRecentReferenceSearches);
    }
  } catch (error) {
    console.warn("Could not load recent rules searches:", error);
    toast("Could not load recent rules searches.");
  }

  // ---------- helpers ----------

  const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const toInt = (v, fallback = 0) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : fallback;
  };

  function esc(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const RULE_ICON_NAMES = [
    "Melee Attack Action", "Ranged Attack Action", "Full Round Action", "Automatic Success",
    "Damage Reduction", "Crafting Materials", "Magical Accessory", "Standard Action",
    "Action Dice", "Damage Dice", "Block Dice", "Raw Dice", "Black Explosion",
    "Attack Action", "Casting Action", "Charge Action", "Mechanics Action",
    "Negation Action", "Reactive Action", "Defend Action", "Dodge Action",
    "Parry Action", "Resist Action", "Ritual Action", "Simple Action",
    "Throw Action", "Move Action", "Free Action", "Delay Action", "Block Action",
    "Short Range", "Medium Range", "Long Range", "Reach Range", "Melee Range",
    "Weapon Range", "Class Skills", "Metaphysics", "Metaphysical", "Initiative",
    "Movement", "Accuracy", "Fortitude", "Dexterity", "Evasion", "Finesse",
    "Denial", "Accessory", "Affliction", "Blessing", "Consumable", "Enchantment",
    "Inspiration", "Physical", "Universal", "Explosion", "Swirl", "Unlucky",
    "Power", "Will", "HP", "HoT", "DoT", "Aura", "Bomb", "Curse", "Shout Action",
    "Line", "Loot", "None", "Passive", "Rune", "Scroll", "Skull", "Unlimited",
    "Once Per Game", "One Time Use",
  ];
  const RULE_ICON_ASSETS = { "Action Die": "Action Dice", "Block Die": "Block Dice", "Damage Die": "Damage Dice" };
  const RULE_ICON_LABELS = Object.fromEntries([
    ...RULE_ICON_NAMES.map((name) => [name.toLowerCase(), name]),
    ...Object.keys(RULE_ICON_ASSETS).map((name) => [name.toLowerCase(), name]),
  ]);
  const RULE_ICON_TOKENS = Object.fromEntries([
    ...RULE_ICON_NAMES.map((name) => [name.replace(/ /g, "").toLowerCase(), name]),
    ["explosiondice", "Explosion"], ["blckexplosiondice", "Black Explosion"],
    ["blackexplosiondice", "Black Explosion"], ["skulldice", "Skull"],
    ["swirldice", "Swirl"], ["unluckydice", "Unlucky"],
  ]);
  const RULE_RESULT_TOKENS = {
    anchor: { file: "anchor.svg", label: "No result", count: 1 },
    sworddice: { file: "sword.svg", label: "One sword", count: 1 },
    twosworddice: { file: "sword.svg", label: "Two swords", count: 2 },
    twosworddice_redicon: { file: "sword-red.svg", label: "Two red swords", count: 2 },
    threesworddice: { file: "sword.svg", label: "Three swords", count: 3 },
    shielddice: { file: "shield.svg", label: "One shield", count: 1 },
    twoshielddice: { file: "shield.svg", label: "Two shields", count: 2 },
    twoshieldsdice: { file: "shield.svg", label: "Two shields", count: 2 },
    threeshielddice: { file: "shield.svg", label: "Three shields", count: 3 },
  };
  const RULE_ICON_PATTERN = new RegExp(
    `(^|[^A-Za-z0-9_])(?:#(${[...Object.keys(RULE_ICON_TOKENS), ...Object.keys(RULE_RESULT_TOKENS)].join("|")})(?=$|[^A-Za-z0-9_])|#?(${[...RULE_ICON_NAMES, ...Object.keys(RULE_ICON_ASSETS)].map((name) =>
      name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(s?)|#([A-Za-z][A-Za-z0-9_]*))(?=$|[^A-Za-z0-9_])`,
    "gi",
  );

  function iconizedRuleText(value) {
    const text = String(value);
    let html = "";
    let cursor = 0;
    RULE_ICON_PATTERN.lastIndex = 0;
    let match;
    while ((match = RULE_ICON_PATTERN.exec(text))) {
      const start = match.index;
      const labelStart = start + match[1].length;
      html += esc(text.slice(cursor, labelStart));
      cursor = start + match[0].length;
      if (match[2] || match[5]) {
        const token = (match[2] || match[5]).toLowerCase();
        const result = Object.hasOwn(RULE_RESULT_TOKENS, token) ? RULE_RESULT_TOKENS[token] : null;
        const label = Object.hasOwn(RULE_ICON_TOKENS, token) ? RULE_ICON_TOKENS[token] : null;
        if (result) {
          html += `<span class="rule-symbol" role="img" aria-label="${result.label}" title="${result.label}">${Array.from({ length: result.count }, () =>
            `<img class="rule-icon" src="icons/${result.file}" alt="">`).join("")}</span>`;
        } else if (label) {
          html += `<img class="rule-icon" src="icons/${encodeURIComponent(label)}.png" alt="${esc(label)}" title="${esc(label)}">`;
        } else {
          html += esc(text.slice(labelStart, cursor));
        }
        continue;
      }
      const label = RULE_ICON_LABELS[match[3].toLowerCase()] || match[3];
      const icon = RULE_ICON_ASSETS[label] || label;
      const originalLabel = text.slice(labelStart, cursor).replace(/^#/, "");
      html += `<img class="rule-icon" src="icons/${encodeURIComponent(icon)}.png" alt="${esc(originalLabel)}" title="${esc(originalLabel)}">`;
    }
    return html + esc(text.slice(cursor));
  }

  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { toastEl.hidden = true; }, 2200);
  }

  let actionCallback = null;
  function askAction({ title, message, confirmLabel, value }, callback) {
    document.getElementById("action-title").textContent = title;
    document.getElementById("action-message").textContent = message;
    document.getElementById("action-confirm").textContent = confirmLabel;
    document.getElementById("action-input-label").hidden = value === undefined;
    actionInput.required = value !== undefined;
    actionInput.value = value === undefined ? "" : value;
    actionCallback = { callback, hash: location.hash };
    actionDialog.showModal();
    if (value !== undefined) actionInput.focus();
    else document.getElementById("action-cancel").focus();
  }

  actionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const action = actionCallback;
    const value = actionInput.value;
    if (actionInput.required && !value.trim()) {
      actionInput.focus();
      return;
    }
    actionCallback = null;
    actionDialog.close();
    if (action && action.hash !== location.hash) toast("The page changed. Please try the action again.");
    else if (action) action.callback(value);
  });
  document.getElementById("action-cancel").addEventListener("click", () => actionDialog.close());
  actionDialog.addEventListener("close", () => { actionCallback = null; });

  function referencesInText(text) {
    const matches = [];
    referenceEntries.forEach((entry) => {
      if (entry.category === "Forge upgrades" || entry.category === "Healing and damage over time") return;
      const names = [entry.name, ...(entry.aliases || [])];
      const found = names.some((name) => {
        const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (entry.category === "Weapon keywords" && !["Dual Wield", "Natural Weapons"].includes(entry.name)) {
          return new RegExp(`\\b${pattern}\\s+keyword\\b`, "i").test(text);
        }
        if (entry.name === "Defense") return /\bdefense\s+(?:status|inspiration|effect)\b/i.test(text);
        return new RegExp(`\\b${pattern}\\b`, "i").test(text);
      });
      if (found) matches.push(entry);
    });
    return matches;
  }

  function upgradeReferences(option, slot) {
    const value = option.toLowerCase();
    const names = [];
    if (/\bblessed\b/.test(value)) names.push("Blessed Weapon");
    if (/\bcustom fit\b/.test(value)) names.push("Custom Fit Armor");
    if (/\bpockets\b/.test(value)) names.push("Extra Pockets");
    if (/\bfortified\b/.test(value)) names.push("Fortified");
    if (/\breinforced\b/.test(value)) names.push("Reinforced Tool");
    if (/\bshield spikes\b/.test(value)) names.push("Shield Spikes");
    if (/\bsturdy\b/.test(value)) names.push("Sturdy Construction");
    if (/\bswift\b/.test(value)) names.push(slot === "armor" ? "Swift Armor" : "Swift Weapon");
    if (/\benhanced\b/.test(value)) names.push("Enhanced Focus", "Enhanced Tool");
    return referenceEntries.filter((entry) => entry.category === "Forge upgrades" && names.includes(entry.name));
  }

  function referenceLinks(entries) {
    if (!entries.length) return "";
    return `<div class="related-rules"><span>Rules:</span> ${entries.map((entry) =>
      `<button type="button" class="reference-link" data-reference="${slugify(entry.name)}">${iconizedRuleText(entry.name)}</button>`).join(" ")}</div>`;
  }

  function renderLocalReference() {
    const query = referenceSearch.value.trim().toLowerCase();
    referenceAll.hidden = !selectedReference;
    const groups = RULE_REFERENCE.map((group) => {
      const entries = referenceEntries.filter((entry) => entry.category === group.category &&
        (selectedReference ? slugify(entry.name) === selectedReference :
          [entry.name, entry.text, entry.category, entry.source, ...(entry.aliases || [])].some((text) => text.toLowerCase().includes(query))));
      if (!entries.length) return "";
      return `<section class="reference-group"><h3>${esc(group.category)}</h3>${entries.map((entry) => {
        const related = referencesInText(entry.text).filter((other) => other.name !== entry.name);
        return `<article class="reference-entry"><h4>${iconizedRuleText(entry.name)}</h4><p>${iconizedRuleText(entry.text)}</p>
          <p class="muted small">${esc(entry.source)}</p>${selectedReference ? referenceLinks(related) : ""}</article>`;
      }).join("")}</section>`;
    }).join("");
    return groups;
  }

  function renderOfficialReference(entries) {
    function renderBlocks(blocks) {
      let html = "";
      let listOpen = false;
      blocks.forEach((block) => {
        if (block.type === "li") {
          if (!listOpen) html += "<ul>";
          listOpen = true;
          html += `<li>${iconizedRuleText(block.text)}</li>`;
        } else {
          if (listOpen) html += "</ul>";
          listOpen = false;
          html += block.type === "h" ? `<h5>${iconizedRuleText(block.text)}</h5>` : `<p>${iconizedRuleText(block.text)}</p>`;
        }
      });
      return html + (listOpen ? "</ul>" : "");
    }
    const groups = new Map();
    entries.forEach((entry) => {
      if (!groups.has(entry.category)) groups.set(entry.category, []);
      groups.get(entry.category).push(entry);
    });
    return [...groups].map(([category, items]) => `
      <section class="reference-group"><h3>${esc(category)}</h3>
        ${items.map((entry) => `<article class="reference-entry">
          <h4>${iconizedRuleText(entry.name)}</h4>
          ${renderBlocks(entry.blocks)}
          ${entry.badge && entry.badge !== "As printed" ? `<p class="muted small">${esc(entry.badge)}</p>` : ""}
          ${entry.page ? `<p class="muted small">${typeof entry.page === "number" ? `Core Rulebook p.${esc(entry.page)}` : esc(entry.page)}</p>` : ""}
          ${selectedReference ? referenceLinks(referencesInText(entry.text).filter((other) => slugify(other.name) !== selectedReference)) : ""}
        </article>`).join("")}
      </section>`).join("");
  }

  function renderReferenceResults(official = [], checkingOfficial = false) {
    const local = renderLocalReference();
    const officialHtml = official.length
      ? `<div class="reference-official"><p class="muted small">Official Blood Throne rules</p>${renderOfficialReference(official)}</div>`
      : "";
    referenceResults.innerHTML = `${local}${officialHtml}` ||
      `<p class="muted">${checkingOfficial ? "No matching local rules found; checking official rules…" : "No matching rules found."}</p>`;
  }

  function renderRecentReferenceSearches() {
    referenceRecent.hidden = selectedReference || !recentReferenceSearches.length;
    referenceRecent.innerHTML = recentReferenceSearches.length
      ? `<span class="muted small">Recent searches:</span> ${recentReferenceSearches.map((query) =>
        `<button type="button" class="reference-link" data-reference-query="${esc(query)}">${esc(query)}</button>`).join(" ")}`
      : "";
  }

  function rememberReferenceSearch(query) {
    const normalized = query.trim().replace(/\s+/g, " ");
    if (!normalized) return;
    recentReferenceSearches = [normalized, ...recentReferenceSearches.filter((item) =>
      item.toLowerCase() !== normalized.toLowerCase())].slice(0, maxRecentReferenceSearches);
    try {
      localStorage.setItem(referenceSearchStorageKey, JSON.stringify(recentReferenceSearches));
    } catch (error) {
      console.warn("Could not save recent rules searches:", error);
      toast("Could not save recent rules searches.");
    }
    renderRecentReferenceSearches();
  }

  function cancelReferenceLookup() {
    clearTimeout(referenceTimer);
    referenceTimer = null;
    if (referenceRequest) referenceRequest.abort();
    referenceRequest = null;
    referenceResults.setAttribute("aria-busy", "false");
  }

  async function lookupReference() {
    cancelReferenceLookup();
    const controller = new AbortController();
    referenceRequest = controller;
    const localEntry = selectedReference && referenceEntries.find((entry) => slugify(entry.name) === selectedReference);
    const selectedNames = localEntry ? [localEntry.name, ...(localEntry.aliases || [])] : null;
    const query = referenceSearch.value;
    referenceAll.hidden = !selectedReference;
    referenceStatus.textContent = "Showing local results; searching the official rules…";
    referenceResults.setAttribute("aria-busy", "true");
    try {
      const lookup = await OfficialRules.lookup({ cached: officialEntries, query, selectedNames, signal: controller.signal });
      if (controller.signal.aborted) return;
      officialEntries = lookup.entries;
      if (lookup.result.length) {
        referenceStatus.textContent = "Showing local results and official Blood Throne rules.";
        renderReferenceResults(lookup.result);
      } else {
        referenceStatus.textContent = lookup.reason === "unavailable"
          ? "Official rules unavailable after two attempts. Showing the local reference."
          : "No matching official rule after two attempts. Showing the local reference.";
        renderReferenceResults();
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        referenceStatus.textContent = "Could not search the official rules. Showing the local reference.";
        console.error("Official rules lookup failed:", error);
        renderReferenceResults();
      }
    } finally {
      if (referenceRequest === controller) {
        referenceRequest = null;
        referenceResults.setAttribute("aria-busy", "false");
      }
    }
  }

  function openReference(id) {
    selectedReference = id || null;
    referenceSearch.value = "";
    if (!referenceDialog.open) referenceDialog.showModal();
    renderRecentReferenceSearches();
    referenceSearch.focus();
    referenceDialog.scrollTop = 0;
    referenceStatus.textContent = "Showing local results; searching the official rules…";
    renderReferenceResults([], true);
    lookupReference();
  }

  document.getElementById("reference-btn").addEventListener("click", () => openReference());
  document.getElementById("reference-close").addEventListener("click", () => referenceDialog.close());
  referenceSearch.addEventListener("input", () => {
    selectedReference = null;
    cancelReferenceLookup();
    renderRecentReferenceSearches();
    referenceAll.hidden = true;
    referenceStatus.textContent = "Showing local results; searching the official rules…";
    renderReferenceResults([], true);
    referenceTimer = setTimeout(() => {
      referenceTimer = null;
      rememberReferenceSearch(referenceSearch.value);
      lookupReference();
    }, 300);
  });
  referenceRecent.addEventListener("click", (e) => {
    const button = e.target.closest("[data-reference-query]");
    if (!button) return;
    selectedReference = null;
    referenceSearch.value = button.dataset.referenceQuery;
    cancelReferenceLookup();
    renderRecentReferenceSearches();
    referenceSearch.focus();
    referenceStatus.textContent = "Showing local results; searching the official rules…";
    renderReferenceResults([], true);
    rememberReferenceSearch(referenceSearch.value);
    lookupReference();
  });
  referenceAll.addEventListener("click", () => openReference());
  referenceDialog.addEventListener("click", (e) => {
    const link = e.target.closest("[data-reference]");
    if (link) openReference(link.dataset.reference);
  });
  referenceDialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      referenceDialog.close();
    }
  });
  referenceDialog.addEventListener("close", cancelReferenceLookup);

  /** Parse bonuses like "Swift Gladius (Initiative +1)", "Fortified (DR +1)" or "Pockets (+1 Consumable Card)". */
  function parseOptionBonuses(text) {
    const bonuses = {};
    const paren = /\(([^)]*)\)/.exec(text);
    if (!paren) return bonuses;
    const inner = paren[1].trim();
    const consumable = /^([+-]\d+)\s+consumable/i.exec(inner);
    if (consumable) {
      bonuses.consumables = toInt(consumable[1]);
      return bonuses;
    }
    const m = /^([a-z ,]+?)\s*([+-]\d+)$/i.exec(inner);
    if (!m) return bonuses;
    const names = m[1].split(",").map((s) => s.trim().toLowerCase());
    if (!names.every((n) => STAT_ALIASES[n])) return bonuses;
    names.forEach((n) => { bonuses[STAT_ALIASES[n]] = toInt(m[2]); });
    return bonuses;
  }

  function splitFeat(text) {
    const m = /^([^(]+?)\s*\((.*)\)\s*$/.exec(text);
    return m ? { name: m[1], detail: m[2] } : { name: text, detail: "" };
  }

  function featInfo(hero, name) {
    const feats = (sheetData[hero.name] && sheetData[hero.name].feats) || {};
    return feats[name] || { text: "", bonuses: {} };
  }

  function boostSlots(hero) {
    const slots = [];
    const gifted = hero.level_1_feats.some((f) => /stat boost point/i.test(f));
    if (gifted) slots.push({ key: "level_1", level: 1, label: "Level 1 (feat)" });
    BOOST_LEVELS.forEach((lvl) => slots.push({ key: `level_${lvl}`, level: lvl, label: `Level ${lvl}` }));
    return slots;
  }

  function boostUsedElsewhere(hero, state, slotKey, attribute) {
    return boostSlots(hero).some((slot) => slot.key !== slotKey && state.boosts[slot.key] === attribute);
  }

  // ---------- state ----------

  function defaultState(hero) {
    return {
      level: hero.level || 1,
      xp: 0,
      damage: 0,
      feats: {},
      boosts: {},
      upgrades: {},
      custom: {},
      notes: "",
    };
  }

  function stateFor(hero) {
    const slug = slugify(hero.name);
    const saved = campaign.heroes[slug];
    const state = Object.assign(defaultState(hero), saved || {});
    campaign.heroes[slug] = state;
    return state;
  }

  function newCampaign(name, heroesState) {
    const now = Date.now();
    return {
      id: now.toString(36) + Math.random().toString(36).slice(2, 6),
      name: (name || "").trim() || `Campaign ${db.campaigns.length + 1}`,
      created: now,
      updated: now,
      heroes: heroesState || {},
    };
  }

  function newStrategicState() {
    return {
      openingCompleted: 0, openingTurnsVersion: 1, turn: 0, phase: "opening",
      resources: { gold: null, supplies: null, morale: null, clock: null },
      boardNotes: "", heroStates: {}, round: newStrategicRound(), history: [],
    };
  }

  function newStrategicRound() {
    return { scenario: "", outcome: "", event: "", notes: "", assignments: {}, checks: {},
      crisis: "", knockedOut: {}, idleResolved: false, turnResolved: false, automationVersion: 1 };
  }

  function strategicState() {
    if (!campaign.strategic) campaign.strategic = newStrategicState();
    const s = campaign.strategic;
    if (!s.openingTurnsVersion) {
      const recordedOpenings = (s.history || []).filter((entry) => /^Opening [12]$/.test(entry.label || "")).length;
      const completedOpenings = Math.min(2, Math.max(Number.isSafeInteger(s.openingCompleted) ? s.openingCompleted : 0, recordedOpenings));
      s.turn = (Number.isSafeInteger(s.turn) ? s.turn : 0) + completedOpenings;
      s.openingTurnsVersion = 1;
    }
    const r = s.round;
    if (!r.automationVersion) {
      r.legacy = !["opening", "ready"].includes(s.phase);
      r.automationVersion = 1;
      r.crisis = Object.values(r.assignments).includes("crisis") ? "yes" : "";
      r.knockedOut = {};
      r.idleResolved = ["prepare", "scenario", "resolve", "end"].includes(s.phase);
      r.turnResolved = s.phase === "end";
      r.legacyCrisisXp = r.checks["resolve-0"] ? "yes" : "";
      r.legacyHeroStates = r.checks["resolve-1"] && r.checks["resolve-2"] ? "yes" : "";
    }
    if (s.phase === "base" && StrategicFlow.constructionDecisionError(s)) delete r.checks["base-2"];
    return campaign.strategic;
  }

  function findCampaign(id) {
    return db.campaigns.find((c) => c.id === id) || null;
  }

  function campaignSnapshot(c) {
    const { undo, ...snapshot } = c;
    return JSON.parse(JSON.stringify(snapshot));
  }

  function comparableCampaign(c) {
    const { updated, ...content } = campaignSnapshot(c);
    const savedHeroes = content.heroes || {};
    const normalized = {};
    heroes.forEach((hero) => {
      const id = slugify(hero.name);
      normalized[id] = Object.assign(defaultState(hero), savedHeroes[id] || {});
    });
    Object.keys(savedHeroes).filter((id) => !normalized[id]).sort().forEach((id) => { normalized[id] = savedHeroes[id]; });
    content.heroes = normalized;
    if (!content.strategic) content.strategic = newStrategicState();
    const round = content.strategic.round;
    if (round && round.scenarioSheets) {
      Object.keys(round.scenarioSheets).forEach((key) => {
        if (!Object.keys(round.scenarioSheets[key]).length) delete round.scenarioSheets[key];
      });
      if (!Object.keys(round.scenarioSheets).length) delete round.scenarioSheets;
    }
    return JSON.stringify(content);
  }

  function rememberCampaigns() {
    savedCampaigns = new Map(db.campaigns.map((c) => [c.id, campaignSnapshot(c)]));
  }

  function save(inputTarget = null, restoring = false) {
    if (campaign) campaign.updated = Date.now();
    if (campaign && campaign.strategic) ScenarioFlow.observeMorale(campaign.strategic);
    db.campaigns.forEach((c) => {
      const previous = savedCampaigns.get(c.id);
      if (!restoring && previous && comparableCampaign(previous) !== comparableCampaign(c) &&
          (!inputTarget || inputTarget !== lastInputTarget)) {
        c.undo = previous;
      }
    });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      rememberCampaigns();
      lastInputTarget = inputTarget;
      renderMenu();
      return true;
    } catch (err) {
      toast("Could not save – storage is unavailable.");
      return false;
    }
  }

  function undoLastChange() {
    if (!campaign || !campaign.undo) return;
    const index = db.campaigns.findIndex((c) => c.id === campaign.id);
    if (index < 0 || campaign.undo.id !== campaign.id) {
      toast("The saved undo state is invalid.");
      return;
    }
    const current = campaign;
    campaign = campaignSnapshot(current.undo);
    db.campaigns[index] = campaign;
    if (!save(null, true)) {
      db.campaigns[index] = current;
      campaign = current;
      return;
    }
    route();
    toast("Last campaign change undone.");
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.campaigns)) db = parsed;
        return;
      }
      // Carry progress from the single-campaign version over as the first campaign.
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "null");
      if (legacy && legacy.heroes && Object.keys(legacy.heroes).length) {
        db.campaigns.push(newCampaign("My campaign", legacy.heroes));
        save();
      }
    } catch (err) {
      db = { version: 2, campaigns: [] };
    }
  }

  // ---------- calculations ----------

  function compute(hero, state) {
    const level = state.level;
    const breakdown = (sheetData[hero.name] && sheetData[hero.name].breakdown) || {};
    const stats = {};

    STATS.forEach(([key]) => {
      const printed = hero.stats[key];
      const b = breakdown[key];
      const sheetMods = [];
      let starting = printed;
      if (b && b.starting !== null && b.starting !== undefined) {
        starting = b.starting;
        b.modifiers.forEach((m) => sheetMods.push({ label: m.label, value: m.value }));
        const diff = printed - (starting + sheetMods.reduce((s, m) => s + m.value, 0));
        if (diff !== 0) sheetMods.push({ label: "Sheet adjustment", value: diff });
      }
      stats[key] = { printed, starting, sheetMods, mods: [], total: printed };
    });

    const extras = {};
    const addBonus = (statKey, value, label, source) => {
      if (stats[statKey]) {
        stats[statKey].mods.push({ label, value, source });
        stats[statKey].total += value;
      } else {
        extras[statKey] = extras[statKey] || { total: 0, sources: [] };
        extras[statKey].total += value;
        extras[statKey].sources.push(`${label} ${signed(value)}`);
      }
    };

    // Level 1 feats that are not plain sheet stats (e.g. Mule, Dual Wield) carry no extra numbers;
    // their sheet bonuses are already in the printed totals.
    FEAT_LEVELS.forEach((lvl) => {
      const chosen = state.feats[`level_${lvl}`];
      if (!chosen || lvl > level) return;
      const info = featInfo(hero, chosen);
      Object.entries(info.bonuses || {}).forEach(([k, v]) => addBonus(k, v, chosen, "feat"));
    });

    EQUIPMENT_SLOTS.forEach(([slot]) => {
      (state.upgrades[slot] || []).forEach((opt) => {
        Object.entries(parseOptionBonuses(opt)).forEach(([k, v]) => addBonus(k, v, opt.replace(/\s*\(.*\)/, ""), "upgrade"));
      });
    });

    const attributes = {};
    ATTRIBUTES.forEach(([key]) => { attributes[key] = { base: hero.attributes[key], boost: 0, total: hero.attributes[key] }; });
    boostSlots(hero).forEach((slot) => {
      const attr = state.boosts[slot.key];
      if (!attr || slot.level > level || !attributes[attr]) return;
      attributes[attr].boost += 1;
      attributes[attr].total += 1;
    });
    // A boosted attribute raises its own modifier line on every stat it feeds (e.g. "Constitution +2" becomes +3).
    ATTRIBUTES.forEach(([attr, label]) => {
      const n = attributes[attr].boost;
      if (!n) return;
      ATTRIBUTE_STATS[attr].forEach((statKey) => {
        const s = stats[statKey];
        let line = s.sheetMods.find((m) => m.label.toLowerCase() === label.toLowerCase());
        if (!line) {
          line = { label, value: 0, boost: 0 };
          const adj = s.sheetMods.findIndex((m) => m.label === "Sheet adjustment");
          s.sheetMods.splice(adj < 0 ? s.sheetMods.length : adj, 0, line);
        }
        line.value += n;
        line.boost = (line.boost || 0) + n;
        s.total += n;
      });
    });

    Object.entries(state.custom || {}).forEach(([statKey, list]) => {
      (list || []).forEach((m) => addBonus(statKey, toInt(m.value), m.label || "Custom", "custom"));
    });

    const gains = HP_GAIN_LEVELS.filter((l) => l <= level).length;
    const perGain = stats.hp_gained_per_odd_level.total;
    const maxHp = Math.max(1, stats.hp.total + perGain * gains);
    const currentHp = clamp(maxHp - state.damage, 0, maxHp);

    return { stats, extras, attributes, gains, perGain, maxHp, currentHp };
  }

  function xpLevel(xp) {
    return clamp(Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1, 1, MAX_LEVEL);
  }

  function pendingChoices(hero, state) {
    let count = 0;
    FEAT_LEVELS.forEach((lvl) => {
      if (lvl <= state.level && hero.feat_options[`level_${lvl}`] && !state.feats[`level_${lvl}`]) count += 1;
    });
    boostSlots(hero).forEach((slot) => {
      if (slot.level <= state.level && !state.boosts[slot.key]) count += 1;
    });
    return count;
  }

  function heroesNeedingLevelUps() {
    return heroes.filter((hero) => {
      const state = stateFor(hero);
      return xpLevel(state.xp) > state.level || pendingChoices(hero, state) > 0;
    });
  }

  // ---------- rendering: start menu ----------

  function campaignSummary(c) {
    const started = Object.values(c.heroes || {}).filter((s) => (s.level || 1) > 1 || s.xp > 0 || s.damage > 0);
    if (!started.length) return "Fresh start";
    const top = Math.max(...started.map((s) => s.level || 1));
    return `${started.length} hero${started.length > 1 ? "es" : ""} played · highest Lv ${top}`;
  }

  function renderStart() {
    titleEl.textContent = "Blood Throne";
    backBtn.hidden = true;
    document.title = "Blood Throne Hero Tracker";

    const ordered = [...db.campaigns].sort((a, b) => b.updated - a.updated);
    const latest = ordered[0];
    const strategic = latest && latest.strategic;
    const round = strategic && strategic.round;
    const selected = round && scenarioFor(round);
    const phase = !strategic || strategic.phase === "opening"
      ? "Opening scenarios"
      : strategic.phase === "ready" ? "Ready for next turn"
        : (STRATEGIC_STEPS.find((step) => step.id === strategic.phase) || {}).title || "Campaign board";
    const playScenario = selected && ["opening", "scenario"].includes(strategic.phase);
    const continuation = latest ? `<section class="card continue-card">
      <h2>Continue playing</h2>
      <p><strong>${esc(latest.name)}</strong></p>
      <p>Phase: ${esc(phase)}</p>
      <p>Scenario: ${selected ? esc(selected.title) : "Not selected"}</p>
      <a class="btn accent scenario-open" href="#/c/${esc(latest.id)}/${playScenario ? "scenario" : "strategy/phase"}">${playScenario ? "Continue scenario" : "Continue campaign"}</a>
    </section>` : "";
    const list = ordered.map((c) => `
      <li class="campaign">
        <a class="hero-card" href="#/c/${esc(c.id)}">
          <div class="hero-card-head">
            <span class="hero-name">${esc(c.name)}</span>
          </div>
          <div class="hero-meta">${esc(campaignSummary(c))}</div>
          <div class="hero-foot muted">
            <span>Last played ${new Date(c.updated).toLocaleDateString()}</span>
          </div>
        </a>
        <div class="campaign-actions">
          <button type="button" class="link" data-action="rename-campaign" data-id="${esc(c.id)}">Rename</button>
          <button type="button" class="link" data-action="export-campaign" data-id="${esc(c.id)}">Export</button>
          <button type="button" class="link danger" data-action="delete-campaign" data-id="${esc(c.id)}">Delete</button>
        </div>
      </li>`).join("");

    app.innerHTML = `
      ${continuation}
      <section class="card start">
        <h2>New campaign</h2>
        <form class="new-campaign">
          <input name="name" type="text" maxlength="60" placeholder="Campaign name" aria-label="Campaign name">
          <button class="btn accent" type="submit">Start</button>
        </form>
        <p class="muted small">Every new campaign starts with all heroes fresh at level 1.</p>
        <a class="btn" href="join.html">Join a session</a>
      </section>
      <h2 class="section-title">${db.campaigns.length ? "Continue a campaign" : "No campaigns yet"}</h2>
      ${list ? `<ul class="hero-list">${list}</ul>` : ""}`;
  }

  // ---------- rendering: hero list ----------

  function heroMatches(hero) {
    const state = stateFor(hero);
    const status = (campaign.strategic && (campaign.strategic.heroStates || {})[slugify(hero.name)]) || "Available";
    const needsAttention = xpLevel(state.xp) > state.level || pendingChoices(hero, state) > 0;
    return (!heroFilters.state || status === heroFilters.state) &&
      (!heroFilters.archetype || hero.archetype === heroFilters.archetype) &&
      (!heroFilters.attention || (heroFilters.attention === "needs" ? needsAttention : !needsAttention));
  }

  function renderHeroFilters() {
    const select = (key, label, options) => `<label>${label}<select data-hero-filter="${key}">
      ${options.map(([value, text]) => `<option value="${esc(value)}" ${heroFilters[key] === value ? "selected" : ""}>${esc(text)}</option>`).join("")}
    </select></label>`;
    return `<div class="hero-filters">
      ${select("state", "State", [["", "All states"], ...["Available", "Tired", "Exhausted", "Injured"].map((item) => [item, item])])}
      ${select("attention", "Level-up", [["", "All heroes"], ["needs", "Needs attention"], ["done", "No pending choices"]])}
      ${select("archetype", "Archetype", [["", "All archetypes"], ...[...new Set(heroes.map((hero) => hero.archetype))].map((item) => [item, item])])}
    </div>`;
  }

  function renderHistoryEntry(entry) {
    return `<li><strong>${esc(entry.label)}: ${esc(entry.scenario)}</strong>${entry.outcome ? ` · ${esc(entry.outcome)}` : ""}
      ${entry.event ? `<div>Event: ${esc(entry.event)}</div>` : ""}
      ${entry.allHeroesScenario ? '<div>All heroes participated, including any crisis responders.</div>' : ""}
      ${entry.assignments ? `<div>${esc(entry.assignments)}</div>` : ""}
      ${entry.notes ? `<div class="preserve-lines">${esc(entry.notes)}</div>` : ""}
      ${entry.resources ? `<div class="muted small">Clock ${esc(entry.resources.clock)} · Morale ${esc(entry.resources.morale)} · Gold ${esc(entry.resources.gold === null ? "—" : entry.resources.gold)} · Supplies ${esc(entry.resources.supplies === null ? "—" : entry.resources.supplies)}</div>` : ""}
      ${entry.scenarioSheet && scenarioFor(entry)
        ? `<details><summary>Recorded scenario sheet</summary>${renderScenarioSheet(scenarioFor(entry), entry.scenarioSheet, true, null, entry.outcome)}</details>` : ""}
    </li>`;
  }

  function renderCampaignSearch(s) {
    const query = campaignSearch.trim().toLowerCase();
    if (!query) return "";
    const contains = (text) => String(text || "").toLowerCase().includes(query);
    const notes = [
      ["Campaign notes", s.boardNotes],
      ["Current event", s.round.event],
      ["Current turn notes", s.round.notes],
    ].filter(([, text]) => contains(text)).map(([label, text]) =>
      `<li><strong>${esc(label)}</strong><div class="preserve-lines">${esc(text)}</div></li>`);
    const history = [...s.history].reverse().filter((entry) =>
      [entry.label, entry.scenario, entry.outcome, entry.event, entry.notes, entry.assignments].some(contains))
      .map(renderHistoryEntry);
    const results = [...notes, ...history];
    return results.length ? `<p>${results.length} ${results.length === 1 ? "result" : "results"}</p><ul class="strategy-history">${results.join("")}</ul>`
      : '<p class="muted small">No matching campaign notes or history.</p>';
  }

  function campaignSearchMarkup(s) {
    return `<section class="card"><h2><label for="campaign-search">Search campaign notes &amp; history</label></h2>
      <input id="campaign-search" type="search" data-campaign-search value="${esc(campaignSearch)}" placeholder="Search notes, scenarios, events...">
      <div id="campaign-search-results" aria-live="polite">${renderCampaignSearch(s)}</div></section>`;
  }

  function renderList() {
    titleEl.textContent = campaign.name;
    backBtn.hidden = false;
    backBtn.setAttribute("aria-label", "Back to campaigns");
    document.title = `${campaign.name} – Blood Throne`;

    const cards = heroes.filter(heroMatches).map((hero) => {
      const state = stateFor(hero);
      const c = compute(hero, state);
      const pct = Math.round((c.currentHp / c.maxHp) * 100);
      const pending = pendingChoices(hero, state);
      const ready = xpLevel(state.xp) > state.level;
      return `
        <li>
          <a class="hero-card" href="#/c/${esc(campaign.id)}/hero/${slugify(hero.name)}">
            <div class="hero-card-head">
              <span class="hero-name">${esc(hero.name)} <span class="hero-class">${esc(hero.class)}</span></span>
              <span class="badge">Lv ${state.level}</span>
            </div>
            <div class="hero-meta">${esc(hero.heritage)} · ${esc(hero.archetype)}</div>
            <div class="hp-bar" role="img" aria-label="HP ${c.currentHp} of ${c.maxHp}">
              <span style="width:${pct}%" class="${pct <= 25 ? "low" : ""}"></span>
            </div>
            <div class="hero-foot">
              <span>HP ${c.currentHp}/${c.maxHp}</span>
              <span>${state.xp} XP</span>
              ${ready ? '<span class="flag">Level up!</span>' : ""}
              ${pending ? `<span class="flag">${pending} to choose</span>` : ""}
            </div>
          </a>
        </li>`;
    }).join("");

    app.innerHTML = `
      <a class="hero-card strategy-link" href="#/c/${esc(campaign.id)}/strategy">
        <div class="hero-card-head"><span class="hero-name">Campaign &amp; strategic phase</span><span aria-hidden="true">→</span></div>
        <div class="hero-meta">Resources, scenarios, turn steps and campaign history</div>
      </a>
      <h2 class="section-title">Heroes</h2>
      ${renderHeroFilters()}
      ${cards ? `<ul class="hero-list">${cards}</ul>` : '<p class="muted">No heroes match these filters.</p>'}`;
  }

  // ---------- rendering: campaign board ----------

  function renderStrategy() {
    const s = strategicState();
    const round = s.round;
    const activeTab = parseRoute().strategyTab || "phase";
    const levelUpHeroes = heroesNeedingLevelUps();
    if (activeTab === "levelups" && !levelUpHeroes.length) {
      location.replace(`#/c/${campaign.id}/strategy/phase`);
      return;
    }
    if (activeTab === "levelups" && !levelUpHeroes.some((hero) => slugify(hero.name) === levelUpHero)) {
      const previousIndex = heroes.findIndex((hero) => slugify(hero.name) === levelUpHero);
      const next = levelUpHeroes.find((hero) => heroes.indexOf(hero) > previousIndex) || levelUpHeroes[0];
      levelUpHero = slugify(next.name);
    }
    const previousIdle = StrategicFlow.previousIdle(s, heroes);
    const stepIndex = STRATEGIC_STEPS.findIndex((step) => step.id === s.phase);
    const step = STRATEGIC_STEPS[stepIndex];
    titleEl.textContent = "Campaign board";
    document.title = `Campaign board – ${campaign.name}`;
    backBtn.hidden = false;
    backBtn.setAttribute("aria-label", `Back to ${campaign.name}`);

    const resourceFields = [
      ["clock", "Reinforcement clock"], ["morale", "Morale"], ["gold", "Gold"], ["supplies", "Supplies"],
    ].map(([key, label]) => `
      <label>${label}<input type="number" min="0" step="1" inputmode="numeric"
        data-strategy-resource="${key}" value="${s.resources[key] === null ? "" : esc(s.resources[key])}" placeholder="Not set"></label>`).join("");
    const scenarioBonuses = ScenarioFlow.recurringBonuses(s);
    const lost = s.resources.clock === 0 || s.resources.morale === 0;
    const morale = s.resources.morale;
    const eventGuide = morale === null ? "Set morale to see event draw guidance."
      : morale < 20 ? "Draw two events and resolve the lower-numbered card."
        : morale < 60 ? "Draw one event card." : "Draw two events and resolve the higher-numbered card.";

    let phaseContent;
    if (s.phase === "opening") {
      phaseContent = `
        <h2>Opening scenario ${s.openingCompleted + 1} of 2</h2>
        <p>Play the first two scenarios consecutively without siege camp management. Apply any opening-specific adjustments from your scenario instructions manually.</p>
        <button type="button" class="btn accent" data-action="finish-opening">Record opening scenario</button>
        <button type="button" class="link" data-action="skip-opening">Already finished the opening?</button>`;
    } else if (s.phase === "ready") {
      phaseContent = `
        <h2>Ready for the next campaign turn</h2>
        <label class="strategy-field">Completed campaign turns
          <input type="number" min="0" step="1" inputmode="numeric" data-strategy-field="turn" value="${esc(s.turn)}">
        </label>
        <p class="muted small">Set this when bringing an existing campaign into the tracker.</p>
        <button type="button" class="btn accent" data-action="start-turn">Start turn ${s.turn + 1}</button>`;
    } else if (step) {
      const tasks = step.tasks.map((task, index) => {
        const key = `${step.id}-${index}`;
        if (isAutomaticStrategicTask(key)) {
          return `<p class="small">${esc(task)}</p>`;
        }
        const label = round.allHeroesScenario && key === "prepare-1"
          ? "All heroes participate, regardless of hero states."
          : round.allHeroesScenario && key === "prepare-2" ? "Prepare all heroes, decks and equipment." : task;
        const legacyBuildingCheck = key === "base-0" && round.checks[key] && !round.buildingEffects;
        return `<label class="strategy-check"><input type="checkbox" data-strategy-check="${key}" ${round.checks[key] ? "checked" : ""} ${legacyBuildingCheck ? "disabled" : ""}><span>${esc(label)}</span></label>`;
      }).join("");
      const previousBlocked = (step.id === "prepare" && round.idleResolved) || (step.id === "end" && round.turnResolved);
      phaseContent = `
        <p class="muted small">Turn ${s.turn} · Step ${stepIndex + 1} of ${STRATEGIC_STEPS.length}</p>
        <h2>${esc(step.title)}</h2>
        <div class="strategy-checks">${tasks}</div>
        ${step.id === "base" ? `<p class="small"><a class="strategy-sheet-link" href="#/c/${esc(campaign.id)}/strategy/resources">Manage construction in Strategic resources</a>.</p>` : ""}
        ${step.id === "base" && round.checks["base-0"] && !round.buildingEffects ? '<p class="muted small">This building-effects step was checked before automatic tracking; it is assumed to have been applied manually this turn.</p>' : ""}
        ${step.id === "event" ? `<p class="callout">${esc(eventGuide)}</p>` : ""}
        ${step.id === "event" ? `<label class="strategy-field">Does the event require a crisis response?
          <select data-strategy-crisis>
            <option value="" ${!round.crisis ? "selected" : ""}>Choose yes or no</option>
            <option value="yes" ${round.crisis === "yes" ? "selected" : ""}>Yes</option>
            <option value="no" ${round.crisis === "no" ? "selected" : ""}>No</option>
          </select></label>` : ""}
        ${step.id === "prepare" ? '<p class="muted small">Manage scenario availability and optional Ghorgantus tracking below.</p>' : ""}
        ${step.id === "resolve" && round.legacy ? `
          <p class="muted small">This turn began before automatic resolution was added. Confirm any work already done to avoid applying it twice.</p>
          ${Object.values(round.assignments).includes("crisis") ? `<label class="strategy-field">Was crisis XP already added?
            <select data-strategy-legacy-crisis><option value="" ${!round.legacyCrisisXp ? "selected" : ""}>Choose yes or no</option>
              <option value="yes" ${round.legacyCrisisXp === "yes" ? "selected" : ""}>Yes</option>
              <option value="no" ${round.legacyCrisisXp === "no" ? "selected" : ""}>No</option></select></label>` : ""}
          <label class="strategy-field">Were hero states already updated?
            <select data-strategy-legacy-states><option value="" ${!round.legacyHeroStates ? "selected" : ""}>Choose yes or no</option>
              <option value="yes" ${round.legacyHeroStates === "yes" ? "selected" : ""}>Yes</option>
              <option value="no" ${round.legacyHeroStates === "no" ? "selected" : ""}>No</option></select></label>` : ""}
        ${step.id === "idle" && previousIdle.length
          ? `<p class="small">Previous idle heroes: ${esc(previousIdle.map((hero) => hero.name).join(", "))}.</p>
            ${!s.history[s.history.length - 1].idleAssignments ? '<p class="muted small">Pre-update tasks are assumed to have already received XP.</p>' : ""}` : ""}
        ${step.id === "end" ? '<p class="muted small">Finishing applies −2 morale and −1 reinforcement clock exactly once. Enter both current values first.</p>' : ""}
        ${step.id === "scenario" ? `<a class="btn accent scenario-open" href="#/c/${esc(campaign.id)}/scenario">Open scenario screen</a>` : ""}
        ${strategyError ? `<p class="strategy-warning" role="alert">${esc(strategyError)}</p>` : ""}
        <div class="strategy-actions">
          ${stepIndex > 0 && !previousBlocked ? '<button type="button" class="btn" data-action="previous-step">Previous</button>' : ""}
          <button type="button" class="btn accent" data-action="${step.id === "end" ? "finish-turn" : "next-step"}">${step.id === "end" ? "Finish turn" : "Next step"}</button>
        </div>
        ${previousBlocked ? '<p class="muted small">Earlier steps are locked because their automatic resolution has been applied.</p>' : ""}`;
    } else {
      phaseContent = '<p class="error">This campaign has an unrecognized strategic phase.</p>';
    }

    const heroRows = heroes.filter(heroMatches).map((hero) => {
      const slug = slugify(hero.name);
      const state = s.heroStates[slug] || "Available";
      const assignment = round.assignments[slug] || "";
      const waitingOnIdle = previousIdle.includes(hero) && !assignment;
      const roleEditable = s.phase === "opening" || s.phase === "event" ||
        (s.phase === "prepare" && assignment !== "crisis" && !round.allHeroesScenario);
      const stateLocked = ["scenario", "resolve"].includes(s.phase) && (round.allHeroesScenario || ["scenario", "crisis"].includes(assignment));
      const options = [["", "Unassigned"], ["scenario", "Scenario"], ["crisis", "Crisis"], ["idle", "Archetype idle"], ["other", "Other idle / forging"]];
      const optionMarkup = waitingOnIdle ? '<option value="" selected>Previous idle task</option>' : options.map(([value, label]) => {
        const allowed = s.phase === "opening" || value === "" || value === assignment ||
          (s.phase === "event" ? value === "crisis" : s.phase === "prepare" && value !== "crisis");
        return `<option value="${value}" ${assignment === value ? "selected" : ""} ${allowed ? "" : "disabled"}>${label}</option>`;
      }).join("");
      return `<div class="strategy-hero">
        <a href="#/c/${esc(campaign.id)}/hero/${slug}">${esc(hero.name)} <span class="hero-class">${esc(hero.class)}</span></a>
        <span class="muted small">${esc(hero.archetype)}</span>
        <label><span class="sr-only">${esc(hero.name)} state</span><select data-strategy-hero-state="${slug}" ${stateLocked ? "disabled" : ""}>
          ${["Available", "Tired", "Exhausted", "Injured"].map((value) => `<option ${state === value ? "selected" : ""}>${value}</option>`).join("")}
        </select></label>
        <label><span class="sr-only">${esc(hero.name)} assignment</span><select data-strategy-assignment="${slug}" ${roleEditable && !waitingOnIdle ? "" : "disabled"}>
          ${optionMarkup}
        </select></label>
        ${previousIdle.includes(hero) ? '<span class="muted small strategy-hero-detail">Previous idle task (until idle resolution)</span>' : ""}
        ${["scenario", "resolve"].includes(s.phase) && (assignment === "scenario" || round.allHeroesScenario) ? `<label class="strategy-hero-detail">Was ${esc(hero.name)} knocked out?
          <select data-strategy-knocked-out="${slug}">
            <option value="" ${!round.knockedOut[slug] ? "selected" : ""}>Choose yes or no</option>
            <option value="yes" ${round.knockedOut[slug] === "yes" ? "selected" : ""}>Yes</option>
            <option value="no" ${round.knockedOut[slug] === "no" ? "selected" : ""}>No</option>
          </select></label>` : ""}
      </div>`;
    }).join("");
    const assignmentWarnings = [];
    const party = round.allHeroesScenario ? heroes : heroes.filter((hero) => round.assignments[slugify(hero.name)] === "scenario");
    ["Martial", "Skill", "Arcane"].forEach((archetype) => {
      const group = heroes.filter((hero) => hero.archetype === archetype);
      if (!round.allHeroesScenario && group.filter((hero) => round.assignments[slugify(hero.name)] === "scenario").length > 2) {
        assignmentWarnings.push(`More than two ${archetype} heroes are assigned to the scenario.`);
      }
      if (!round.allHeroesScenario && group.filter((hero) => round.assignments[slugify(hero.name)] === "idle").length > 1) {
        assignmentWarnings.push(`More than one ${archetype} hero has an archetype idle task.`);
      }
    });
    heroes.forEach((hero) => {
      const slug = slugify(hero.name);
      const state = s.heroStates[slug] || "Available";
      const assignment = round.assignments[slug];
      if (!round.allHeroesScenario && assignment === "scenario" && !["Available", "Tired"].includes(state)) {
        assignmentWarnings.push(`${hero.name} is ${state.toLowerCase()} and cannot join the scenario.`);
      }
      if (!round.allHeroesScenario && assignment === "idle" && state !== "Available") {
        assignmentWarnings.push(`${hero.name} must be available for an archetype idle task.`);
      }
    });
    const history = [...s.history].reverse().map(renderHistoryEntry).join("");
    const selectedScenario = scenarios.find((item) => item.id === round.scenarioId);
    const tracking = s.scenarioAvailability || {};
    const availability = ScenarioFlow.availability(s, scenarios);
    if (round.checks["scenario-0"] && selectedScenario && ScenarioFlow.isVictory(round.outcome)) {
      availability.victories.add(selectedScenario.id);
    }
    const scenarioWarnings = ScenarioFlow.scenarioWarnings(s, selectedScenario, party, scenarios);
    const warningMarkup = scenarioWarnings.map((warning) => `<p class="strategy-warning">${esc(warning)}</p>`).join("");
    const scenarioOptions = (items) => items.map((item) => {
      const override = (tracking.overrides || {})[item.id];
      const available = override === "available" || (!override && availability.unlocked.has(item.id));
      const label = item.plot ? `Plot ${item.plot}: ${item.title}` : item.title;
      return `<option value="${item.id}" ${selectedScenario === item ? "selected" : ""}>${esc(label)} · ${available ? "Available" : "Not marked available"}${availability.victories.has(item.id) ? " · Victory" : ""}</option>`;
    }).join("");
    const requiredOptions = scenarios.map((item) =>
      `<option value="${item.id}" ${tracking.requiredId === item.id ? "selected" : ""}>${esc(item.title)}</option>`).join("");
    const tabs = [...STRATEGY_TABS, ...(levelUpHeroes.length ? [["levelups", `Level-ups (${levelUpHeroes.length})`]] : [])];
    const activeTabLabel = tabs.find(([id]) => id === activeTab)[1];
    const tabIndex = tabs.findIndex(([id]) => id === activeTab);
    const previousTab = tabs[(tabIndex - 1 + tabs.length) % tabs.length];
    const nextTab = tabs[(tabIndex + 1) % tabs.length];

    app.innerHTML = `
      <div class="strategy-board">
        <nav id="strategy-tabs" class="strategy-tabs" aria-label="Campaign board sections">
          ${tabs.map(([id, label]) => `<a href="#/c/${esc(campaign.id)}/strategy/${id}"
            ${activeTab === id ? 'aria-current="page"' : ""}>${label}</a>`).join("")}
        </nav>
        <div class="strategy-mobile-nav">
        <a class="strategy-tab-arrow" data-tab-direction="previous" href="#/c/${esc(campaign.id)}/strategy/${previousTab[0]}" aria-label="Previous tab: ${esc(previousTab[1])}">&#8592;</a>
        <button type="button" class="strategy-menu-toggle" aria-expanded="false" aria-controls="strategy-tabs">
          <span>${esc(activeTabLabel)}</span>
          <span class="strategy-menu-indicator">
            ${levelUpHeroes.length ? `<span class="levelup-badge"><span aria-hidden="true">${levelUpHeroes.length}</span><span class="sr-only">${levelUpHeroes.length} ${levelUpHeroes.length === 1 ? "hero needs" : "heroes need"} level-up attention</span></span>` : ""}
            <span class="strategy-menu-icon" aria-hidden="true">&#9776;</span>
          </span>
          <span class="sr-only">Toggle campaign board sections</span>
        </button>
        <a class="strategy-tab-arrow" data-tab-direction="next" href="#/c/${esc(campaign.id)}/strategy/${nextTab[0]}" aria-label="Next tab: ${esc(nextTab[1])}">&#8594;</a>
        </div>
        ${activeTab === "levelups" ? `<section class="card">${renderPartyLevel()}</section>${renderLevelUps(levelUpHeroes)}` : ""}
        ${activeTab === "resources" ? `<section class="card">
          <h2>Strategic resources</h2>
          <p class="muted small">Enter the values from your campaign board. Apply event effects manually; building effects and scenario rewards are added during their respective steps.</p>
          <div class="strategy-resources">${resourceFields}</div>
          ${lost ? '<p class="strategy-warning" role="alert">Morale or the reinforcement clock is zero: the campaign is lost unless a scenario has already won it.</p>' : ""}
          <h3>Scenario bonuses per turn</h3>
          ${scenarioBonuses.length ? `<ul>${scenarioBonuses.map(({ id, effect }) => {
            const scenario = scenarios.find((item) => item.id === id);
            const bonus = Object.entries(effect).map(([resource, amount]) => `+${amount} ${resource}`).join(", ");
            return `<li>${esc(scenario ? scenario.title : `Scenario ${id}`)}: ${esc(bonus)}</li>`;
          }).join("")}</ul>` : '<p class="muted small">No tracked scenario bonuses yet.</p>'}
          <p class="muted small">Bonuses from newly recorded victories apply at the next base-management building-effects step. Previously recorded victories are not added automatically.</p>
        </section>
        <section class="card">
          <h2>Base construction</h2>
          <p class="muted small">Start one project or choose not to build during base management. Supplies are spent immediately. The Stockade is built immediately; other buildings finish at the start of the next turn. Building effects apply when the base-management construction task is checked. Apply gold income before upkeep; gold cannot fall below zero and buildings are not lost for unpaid upkeep. A Stockade built after that applies its effect next turn. Undo this turn's construction to refund its cost, or destroy a completed building without a refund.</p>
          ${s.phase !== "base" ? '<p class="muted small">Construction is available during base management.</p>' : ""}
          ${round.constructionStarted ? '<p class="muted small">A construction project has already been started this turn.</p>' : ""}
          ${round.constructionSkipped ? '<p class="muted small">You chose not to build this turn.</p>' : ""}
          ${round.constructionSkipped
            ? '<button type="button" class="btn" data-action="undo-skip-construction">Undo no construction decision</button>'
            : `<button type="button" class="btn" data-action="skip-construction" ${s.phase !== "base" || round.constructionStarted ? "disabled" : ""}>Do not build this turn</button>`}
          ${s.phase === "base" && s.resources.supplies === null ? '<p class="muted small">Set your current supplies before starting construction.</p>' : ""}
          <div class="construction-list">${StrategicFlow.buildings.map((building) => {
            const state = (s.buildings || {})[building.id];
            const error = StrategicFlow.constructionError(s, building.id);
            const effect = Object.entries(building.effect).map(([resource, amount]) =>
              `${amount > 0 ? "+" : ""}${amount} ${resource} per turn`).join(", ");
            const canUndo = state && round.constructionStarted && state.startedTurn === s.turn;
            const status = state ? (state.completed ? "Built" : `Under construction · completes turn ${state.startedTurn + 1}`)
              : s.phase === "base" && !round.constructionStarted && !round.constructionSkipped && Number.isSafeInteger(s.resources.supplies) &&
                s.resources.supplies < building.cost ? "Not enough supplies" : "";
            return `<div class="construction-row">
              <div><strong>${esc(building.name)}</strong><div class="muted small">${building.cost} supplies${status ? ` · ${esc(status)}` : ""}</div><div class="muted small">${esc(effect)}</div></div>
              <div class="construction-actions">
                ${canUndo ? `<button type="button" class="btn" data-action="undo-construction" data-building="${building.id}">Undo <span class="sr-only">${esc(building.name)}</span></button>` : ""}
                ${state && state.completed ? `<button type="button" class="btn" data-action="destroy-building" data-building="${building.id}">Destroy <span class="sr-only">${esc(building.name)}</span></button>`
                  : state ? "" : `<button type="button" class="btn" data-action="start-construction" data-building="${building.id}" ${error ? `disabled title="${esc(error)}"` : ""}>Build <span class="sr-only">${esc(building.name)}</span></button>`}
              </div>
            </div>`;
          }).join("")}</div>
        </section>` : ""}
        ${activeTab === "phase" ? `<section class="card">${phaseContent}</section>
        ${s.phase !== "ready" ? `<section class="card">
          <h2>Current scenario</h2>
          <div class="strategy-fields">
            <label>Predefined scenario
              <select data-scenario-select>
                <option value="">Custom scenario</option>
                <optgroup label="Plot scenarios">${scenarioOptions(scenarios.filter((item) => item.plot && !availability.victories.has(item.id)))}</optgroup>
                <optgroup label="Side quests">${scenarioOptions(scenarios.filter((item) => !item.plot && !availability.victories.has(item.id)))}</optgroup>
                ${availability.victories.size ? `<optgroup label="Victories">${scenarioOptions(scenarios.filter((item) => availability.victories.has(item.id)))}</optgroup>` : ""}
              </select>
            </label>
          </div>
          ${warningMarkup}
          <a class="btn accent scenario-open" href="#/c/${esc(campaign.id)}/scenario">Open scenario screen</a>
        </section>` : ""}
        <section class="card">
          <h2>Scenario availability</h2>
          <p class="muted small">Known aftermath unlocks and required follow-ups come from recorded scenarios. Check your Campaign Map and adjust anything not tracked here. Warnings do not block play.</p>
          <label class="strategy-check"><input type="checkbox" data-ghorgantus ${tracking.ghorgantus ? "checked" : ""}><span>Use the Ghorgantus expansion</span></label>
          ${tracking.ghorgantus ? `<p class="muted small">Highest morale observed while enabled: ${esc(tracking.highestMorale || 0)}. Earlier thresholds take priority when several are pending. For existing campaigns, dismiss encounters already played.</p>` : ""}
          ${selectedScenario ? `<label class="strategy-field">Availability of ${esc(selectedScenario.title)}
            <select data-scenario-availability>
              <option value="auto" ${!((tracking.overrides || {})[selectedScenario.id]) ? "selected" : ""}>Automatic (${availability.unlocked.has(selectedScenario.id) ? "unlocked" : "not known to be unlocked"})</option>
              <option value="available" ${(tracking.overrides || {})[selectedScenario.id] === "available" ? "selected" : ""}>Available</option>
              <option value="unavailable" ${(tracking.overrides || {})[selectedScenario.id] === "unavailable" ? "selected" : ""}>Not available</option>
            </select></label>` : '<p class="muted small">Select a predefined scenario above to adjust its availability.</p>'}
          <label class="strategy-field">Manually required next scenario
            <select data-required-scenario><option value="">None</option>${requiredOptions}</select></label>
          ${availability.required.length ? `<div class="strategy-checks">${availability.required.map((item) => {
            const target = scenarios.find((scenario) => scenario.id === item.id);
            if (!target) return "";
            return item.key === "manual" ? `<p class="small">Manually required: ${esc(target.title)}</p>`
              : `<label class="strategy-check"><input type="checkbox" data-dismiss-required="${esc(item.key)}" ${item.dismissed ? "checked" : ""}><span>Dismiss required ${esc(target.title)} (${esc(item.source)})</span></label>`;
          }).join("")}</div>` : '<p class="muted small">No required follow-up is currently tracked.</p>'}
        </section>` : ""}
        ${activeTab === "heroes" ? `<section class="card">
          <h2>Hero states &amp; assignments</h2>
          <p class="muted small">Assign crisis responders during the event and choose the party and idle tasks during preparation. Scenario and crisis heroes return at resolution; idle tasks finish next turn. Scenario XP is managed on the scenario screen; level-ups are managed on hero sheets.</p>
          ${round.allHeroesScenario ? '<p class="callout">All heroes participate regardless of state. Existing scenario and idle assignments are ignored; crisis responders still receive crisis XP, and no current-turn idle assignments are recorded.</p>' : ""}
          ${warningMarkup}
          ${renderPartyLevel()}
          ${strategyError ? `<p class="strategy-warning" role="alert">${esc(strategyError)}</p>` : ""}
          ${["prepare", "scenario"].includes(s.phase) ? assignmentWarnings.map((warning) => `<p class="strategy-warning">${esc(warning)}</p>`).join("") : ""}
          ${renderHeroFilters()}
          ${heroRows ? `<div class="strategy-heroes">${heroRows}</div>` : '<p class="muted">No heroes match these filters.</p>'}
        </section>` : ""}
        ${activeTab === "notes" ? `${campaignSearchMarkup(s)}<section class="card">
          <h2><label for="board-notes">Siege camp &amp; campaign notes</label></h2>
          <p class="muted small">Track inventory and other ongoing campaign effects here.</p>
          <textarea id="board-notes" rows="5" data-strategy-field="boardNotes">${esc(s.boardNotes)}</textarea>
        </section><section class="card">
          <h2>Current turn</h2>
          ${s.phase !== "opening" ? `<label class="strategy-field">Random event / crisis<input type="text" maxlength="160" data-strategy-round="event" value="${esc(round.event)}"></label>` : ""}
          <label class="strategy-field">Turn notes<textarea rows="3" data-strategy-round="notes" placeholder="Rewards, idle effects, mandatory next scenario...">${esc(round.notes)}</textarea></label>
        </section>` : ""}
        ${activeTab === "history" ? `${campaignSearchMarkup(s)}<section id="campaign-history-list" class="card" ${campaignSearch.trim() ? "hidden" : ""}>
          <h2>Scenario history</h2>
          ${history ? `<ol class="strategy-history">${history}</ol>` : '<p class="muted small">No scenarios recorded yet.</p>'}
        </section>` : ""}
      </div>`;
  }

  function renderLevelUps(available) {
    const index = available.findIndex((hero) => slugify(hero.name) === levelUpHero);
    const hero = available[index];
    const state = stateFor(hero);
    const hasBoost = boostSlots(hero).some((slot) => slot.level <= state.level && !state.boosts[slot.key]);
    const hasFeat = FEAT_LEVELS.some((level) =>
      level <= state.level && hero.feat_options[`level_${level}`] && !state.feats[`level_${level}`]);
    return `<div class="levelup-panel">
      <section class="card levelup-navigation">
        <h2>${esc(hero.name)} <span class="hero-class">${esc(hero.class)}</span></h2>
        <p class="muted small">Hero ${index + 1} of ${available.length} · Swipe to navigate</p>
        <div class="btn-row">
          <button type="button" class="btn" data-action="previous-levelup-hero" ${index === 0 ? "disabled" : ""}>Previous hero</button>
          <button type="button" class="btn" data-action="next-levelup-hero" ${index === available.length - 1 ? "disabled" : ""}>Next hero</button>
        </div>
        <a class="link" href="#/c/${esc(campaign.id)}/hero/${esc(levelUpHero)}">Open hero sheet</a>
      </section>
      ${xpLevel(state.xp) > state.level ? renderProgress(hero, state) : ""}
      ${hasBoost ? renderAttributes(hero, state, compute(hero, state), true) : ""}
      ${hasFeat ? renderFeats(hero, state, true) : ""}
    </div>`;
  }

  function moveLevelUpHero(delta) {
    const available = heroesNeedingLevelUps();
    const index = available.findIndex((hero) => slugify(hero.name) === levelUpHero);
    const next = available[index + delta];
    if (!next) return;
    levelUpHero = slugify(next.name);
    renderStrategy();
    window.scrollTo(0, 0);
  }

  function scenarioFor(round) {
    if (round.scenarioId) return scenarios.find((item) => item.id === round.scenarioId) || null;
    if (!round.scenario.trim()) return null;
    return { title: round.scenario, custom: true, setup: [], rules: [], checks: [], monsters: [], outcomes: [] };
  }

  function scenarioKey(round) {
    return round.scenarioId || "custom";
  }

  function currentScenarioSheet(round) {
    round.scenarioSheets = round.scenarioSheets || {};
    const key = scenarioKey(round);
    return round.scenarioSheets[key] = round.scenarioSheets[key] || {};
  }

  function scenarioMonsters(scenario, sheet) {
    return [
      ...scenario.monsters.map((monster, index) => ({ key: `base-${index}`, monster })),
      ...(sheet.extraMonsters || []).map((monster) => ({ key: `extra-${monster.id}`, monster, extra: true })),
    ];
  }

  function monsterTemplates() {
    const templates = new Map();
    scenarios.flatMap((scenario) => scenario.monsters).forEach((monster) => {
      const name = monster.name.replace(/^\d+[:.]\s*/, "").replace(/:$/, "");
      const key = `${name}|${monster.group}|${monster.xp}`;
      if (!templates.has(key)) templates.set(key, { name, group: monster.group, xp: monster.xp });
    });
    return [...templates.values()];
  }

  function scenarioHeroes(round) {
    if (!round || round.allHeroesScenario) return heroes;
    const assignments = round.completedAssignments || round.assignments;
    return heroes.filter((hero) => assignments[slugify(hero.name)] === "scenario");
  }

  function renderPartyLevel() {
    if (!heroes.length) return '<p class="muted small">No heroes available to calculate average party level (AvPL).</p>';
    const level = Math.ceil(heroes.reduce((sum, hero) => sum + stateFor(hero).level, 0) / heroes.length);
    const monsterTier = level >= 7 ? "AvPL 7+" : level >= 4 ? "AvPL 4–6" : "AvPL 1–3";
    return `<div class="callout">
      <p>Party average level (AvPL): <strong>${level}</strong> (${heroes.length} ${heroes.length === 1 ? "hero" : "heroes"}, rounded up).</p>
      <p class="small">Treasure deck: check that cards up to level ${level} are included; add any newly eligible cards when AvPL increases.</p>
      <p class="small">Monster HP: use the ${monsterTier} values on monster cards, unless the scenario says otherwise. HP improves at AvPL 4 and 7.</p>
    </div>`;
  }

  function changeScenario(round, change = () => {}) {
    const scenario = scenarioFor(round);
    if (!scenario) return "Choose a scenario first.";
    const previous = currentScenarioSheet(round);
    const next = {
      ...previous, fields: { ...previous.fields }, checks: { ...previous.checks },
      kills: { ...previous.kills }, survivalTurns: { ...previous.survivalTurns },
      extraMonsters: [...(previous.extraMonsters || [])],
    };
    change(next);
    const party = scenarioHeroes(round).map((hero) => slugify(hero.name));
    const roster = heroes.map((hero) => ({ ...hero, id: slugify(hero.name) }));
    const result = ScenarioFlow.reconcile(previous, next, scenario, party, round.outcome, roster, stateFor);
    if (result.error) return result.error;
    round.scenarioSheets[scenarioKey(round)] = next;
    party.forEach((id) => {
      if (next.survivalTurns[id] !== undefined) {
        StrategicFlow.setKnockedOutFromSurvival(round, id, next.survivalTurns[id]);
      }
    });
    return "";
  }

  function scenarioResourceUpdate(s, round) {
    const sheet = currentScenarioSheet(round);
    return ScenarioFlow.applyResourceRewards(s.resources,
      ScenarioFlow.resourceFields(sheet, scenarioFor(round), round.outcome), sheet.appliedResources);
  }

  function applyScenarioResources(s, round, update) {
    s.resources = update.resources;
    ScenarioFlow.observeMorale(s);
    const sheet = currentScenarioSheet(round);
    if (!sheet.appliedResources) sheet.autoResourceRewards = true;
    sheet.appliedResources = update.appliedRewards;
  }

  function scenarioCompletionError(round) {
    const scenario = scenarioFor(round);
    if (!scenario) return "Choose or enter a scenario first.";
    const party = scenarioHeroes(round);
    if (!party.length) return "Select the heroes who participated on the campaign board.";
    const sheet = currentScenarioSheet(round);
    const missing = party.find((hero) => !Number.isInteger((sheet.survivalTurns || {})[slugify(hero.name)]));
    if (missing) return `Enter the full turns survived by ${missing.name} on the scenario screen.`;
    if (scenario.successXp && !ScenarioFlow.hasKnownOutcome(round.outcome)) {
      return "Choose Victory or Defeat on the scenario screen to calculate the success bonus.";
    }
    return "";
  }

  function scenarioHeroAbilities(hero, state) {
    const levelOne = hero.level_1_feats.filter((feat) =>
      !Object.keys(parseOptionBonuses(feat)).length && !/\((?:stat boost point|hp)\s*\+/i.test(feat))
      .map((feat) => {
        const { name, detail } = splitFeat(feat);
        const knownRule = referenceEntries.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
        return { kind: "feat", name, text: detail || (knownRule && knownRule.text) || "",
          label: "", details: [], references: referencesInText(feat) };
      });
    const feats = FEAT_LEVELS.filter((level) => level <= state.level && state.feats[`level_${level}`])
      .flatMap((level) => {
        const name = state.feats[`level_${level}`];
        const info = featInfo(hero, name);
        if (Object.keys(info.bonuses || {}).length) return [];
        return [{ kind: "feat", name, text: info.text || "", label: "", details: [],
          references: referencesInText(`${name} ${info.text}`) }];
      });
    const upgrades = EQUIPMENT_SLOTS.flatMap(([slot, label]) => (state.upgrades[slot] || []).flatMap((option) => {
      const bonuses = parseOptionBonuses(option);
      if (Object.keys(bonuses).some((key) => key !== "consumables")) return [];
      const entries = upgradeReferences(option, slot);
      return [{ kind: "upgrade", name: option, text: "", label, details: entries.map(({ name, text }) => ({ name, text })), references: entries }];
    }));
    return [...levelOne, ...feats, ...upgrades];
  }

  function renderTableParty(round) {
    const party = scenarioHeroes(round);
    if (!party.length) return '<p class="muted">Select participating heroes on the campaign board to see them here.</p>';
    return `<div class="table-party">${party.map((hero) => {
      const id = slugify(hero.name);
      const state = stateFor(hero);
      const abilities = scenarioHeroAbilities(hero, state).map((ability) => {
        const description = ability.kind === "upgrade"
          ? ` <span class="muted">(${esc(ability.label)} upgrade)</span>
            ${ability.details.map((entry) => `<div>${esc(entry.name)}: ${esc(entry.text)}</div>`).join("")}`
          : ability.text ? `: ${esc(ability.text)}` : ' <span class="muted">(rules text not available in tracker)</span>';
        return `<li><strong>${esc(ability.name)}</strong>${description} ${referenceLinks(ability.references)}</li>`;
      }).join("");
      const current = compute(hero, state);
      const changes = current.maxHp === hero.stats.hp ? [] : [`Max HP ${hero.stats.hp} → ${current.maxHp}`];
      const statRow = (label, value, baseline) => {
        const changed = value !== baseline;
        if (changed) changes.push(`${label} ${baseline} → ${value}`);
        return `<div><dt>${esc(label)}</dt><dd${changed ? ' class="changed"' : ""}>${esc(value)}${changed
          ? `<span aria-hidden="true"> ★</span><span class="sr-only"> (level-1 value ${esc(baseline)})</span>` : ""}</dd></div>`;
      };
      const rows = STATS.filter(([key]) => key !== "hp").map(([key, label]) => {
        const stat = current.stats[key];
        return statRow(label, stat.total, stat.printed);
      }).join("");
      const attributes = ATTRIBUTES.map(([key, label]) => {
        const attribute = current.attributes[key];
        return statRow(label, attribute.total, attribute.base);
      }).join("");
      const extras = Object.entries(current.extras).filter(([, value]) => value.total !== 0).map(([key, value]) => {
        changes.push(`${EXTRA_LABEL[key] || key} ${signed(value.total)}`);
        return `<div><dt>${esc(EXTRA_LABEL[key] || key)}</dt><dd class="changed">${esc(signed(value.total))}<span aria-hidden="true"> ★</span><span class="sr-only"> (additional bonus)</span></dd></div>`;
      }).join("");
      return `<article class="table-hero${changes.length ? " stats-changed" : ""}">
        <h3><a href="#/c/${esc(campaign.id)}/hero/${esc(id)}">${esc(hero.name)}</a></h3>
        <p class="muted small">Level ${esc(state.level)}</p>
        ${changes.length ? `<p class="stat-changes small"><strong>★ Update stats on the table:</strong> ${esc(changes.join(", "))}</p>` : ""}
        <details data-scenario-detail="${esc(`hero-${id}-stats`)}">
          <summary>Stats</summary>
          <p class="muted small">★ Differs from the level-1 sheet or is an additional bonus.</p>
          <dl class="scenario-stat-grid">${rows}${attributes}${extras}</dl>
        </details>
        <details data-scenario-detail="${esc(`hero-${id}-abilities`)}">
          <summary>Abilities and upgrades</summary>
          ${abilities ? `<ul>${abilities}</ul>` : '<p class="muted small">No additional abilities or upgrades to show.</p>'}
        </details>
      </article>`;
    }).join("")}</div>`;
  }

  function renderInitiativeOrder(scenario, sheet, party) {
    const entries = party.map((hero) => {
      const current = compute(hero, stateFor(hero));
      return { name: hero.name, type: "Hero",
        initiative: current.stats.initiative.total, dexterity: current.attributes.dexterity.total };
    });
    const groups = new Set();
    scenarioMonsters(scenario, sheet).forEach(({ monster }) => {
      // Monster groups are printed as "Name Mob (Initiative 8/1):", where the second number is Dexterity.
      const match = /^(.*?)(?:\s+Mob)?\s*\(Initiative\s+(\d+)\/(\d+)\)/.exec(monster.group);
      if (!match || groups.has(match[1])) return;
      groups.add(match[1]);
      entries.push({ name: match[1], type: "Monster", initiative: Number(match[2]), dexterity: Number(match[3]) });
    });
    const compare = (a, b) => b.initiative - a.initiative || b.dexterity - a.dexterity;
    entries.sort(compare);
    const rows = entries.map((entry) => {
      const tied = entries.some((other) => other !== entry && compare(entry, other) === 0);
      return `<li${tied ? ' class="initiative-tie"' : ""}><strong>${esc(entry.name)}</strong> <span class="muted small">${entry.type}</span>
        · Initiative ${esc(entry.initiative)}, Dex ${esc(entry.dexterity)}${tied ? " <strong>⚠ Tie – you decide</strong>" : ""}</li>`;
    }).join("");
    return `<h4>Initiative order</h4>
      ${party.length ? "" : '<p class="muted small">Select participating heroes on the campaign board to include them.</p>'}
      ${rows ? `<ol class="initiative-order">${rows}</ol>` : ""}`;
  }

  function sessionSnapshot(round) {
    return { heroes: scenarioHeroes(round).map((hero) => {
      const state = stateFor(hero);
      const current = compute(hero, state);
      const stat = (label, value, baseline) => ({
        label, value: String(value), changed: value !== baseline,
        description: value !== baseline ? `Level-1 value ${baseline}` : "",
      });
      return {
        id: slugify(hero.name), name: hero.name, level: state.level,
        stats: [
          ...STATS.filter(([key]) => key !== "hp").map(([key, label]) =>
            stat(label, current.stats[key].total, current.stats[key].printed)),
          ...ATTRIBUTES.map(([key, label]) => stat(label, current.attributes[key].total, current.attributes[key].base)),
          ...Object.entries(current.extras).filter(([, value]) => value.total !== 0).map(([key, value]) => ({
            label: EXTRA_LABEL[key] || key, value: signed(value.total), changed: true, description: "Additional bonus",
          })),
        ],
        abilities: scenarioHeroAbilities(hero, state).map(({ kind, name, text, label, details }) =>
          ({ kind, name, text, label, details })),
      };
    }) };
  }

  function renderHostSession() {
    if (!hostedSession) return `<div class="session-host">
      <button type="button" class="btn" data-action="host-session" ${hostSessionBusy ? "disabled" : ""}>Host session</button>
      <p class="muted small">Share a snapshot of the participating heroes with up to two players over the internet.</p>
    </div>`;
    return `<div class="session-host">
      <h3>Hosted session</h3>
      <p>Join code: <strong class="session-code">${esc(hostedSession.code)}</strong></p>
      <p>Players open this app, choose Join a session and enter the code.</p>
      <p class="muted small">Stats and abilities are a snapshot. Keep this tab open; reloading it ends the session. A four-digit code is not private.</p>
      <button type="button" class="btn danger" data-action="end-session" ${hostSessionBusy ? "disabled" : ""}>End session</button>
    </div>`;
  }

  function refreshHostSession() {
    if (campaign && parseRoute().scenario) {
      rememberScenarioDetails(strategicState().round);
      renderScenario();
    }
  }

  function endHostSession() {
    if (!hostedSession || hostSessionBusy) return;
    hostedSession.close();
    hostedSession = null;
    refreshHostSession();
    toast("Session closed.");
  }

  function scenarioView(round) {
    const key = `${campaign.id}:${scenarioKey(round)}`;
    if (!scenarioViews.has(key)) scenarioViews.set(key, { stage: "setup", scroll: 0 });
    return scenarioViews.get(key);
  }

  function rememberScenarioDetails(round) {
    scenarioView(round).openDetails = [...app.querySelectorAll("details[data-scenario-detail]")]
      .filter((detail) => detail.open)
      .map((detail) => detail.dataset.scenarioDetail);
  }

  function focusScenarioControl(action, values) {
    const control = [...app.querySelectorAll(`[data-action="${action}"]`)]
      .find((element) => Object.entries(values).every(([key, value]) => element.dataset[key] === value));
    if (control) control.focus({ preventScroll: true });
  }

  function scenarioPanel(stage, content, readonly = false) {
    const hidden = !readonly && scenarioView(strategicState().round).stage !== stage ? " hidden" : "";
    return `<section data-scenario-panel="${stage}"${hidden}>${content}</section>`;
  }

  function renderScenario() {
    const s = strategicState();
    const round = s.round;
    const scenario = scenarioFor(round);
    titleEl.textContent = "Scenario";
    document.title = `Scenario – ${campaign.name}`;
    backBtn.hidden = false;
    backBtn.setAttribute("aria-label", "Back to campaign board");
    const back = `<a class="link" href="#/c/${esc(campaign.id)}/strategy">← Back to campaign board</a>`;
    const customName = !round.scenarioId ? `<label class="strategy-field">Custom scenario name
      <input type="text" maxlength="120" data-strategy-round="scenario" value="${esc(round.scenario)}" placeholder="Name or map location"></label>` : "";
    if (!scenario) {
      app.innerHTML = `<section class="card">${back}${customName}<p class="error">${round.scenarioId ? "This scenario could not be found." : "Enter a custom scenario name to continue."}</p></section>`;
      return;
    }
    const view = scenarioView(round);
    const stages = [["setup", "Setup"], ["play", "Play"], ["aftermath", "Aftermath"]];
    app.innerHTML = `<div class="strategy-board"><section class="card">
      <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="#/c/${esc(campaign.id)}">${esc(campaign.name)}</a> <span aria-hidden="true">→</span> <span aria-current="page">Scenario</span></nav>
      ${customName}
      ${ScenarioFlow.scenarioWarnings(s, scenario, scenarioHeroes(round), scenarios).map((warning) =>
        `<p class="strategy-warning">${esc(warning)}</p>`).join("")}
      <nav class="scenario-stages" aria-label="Scenario sections">
        ${stages.map(([id, label]) => `<button type="button" class="btn${view.stage === id ? " accent" : ""}" data-action="scenario-stage" data-stage="${id}" ${view.stage === id ? 'aria-current="step"' : ""}>${label}</button>`).join("")}
      </nav>
      ${scenarioPanel("play", `${renderHostSession()}<h2>Party at the table</h2>${renderTableParty(round)}
        <details data-scenario-detail="quick-actions"><summary>Common action rules</summary>
          ${referenceLinks(referenceEntries.filter((entry) => entry.category === "Common actions"))}
        </details>
        <details data-scenario-detail="status-rules"><summary>Status effect rules</summary>
          ${referenceLinks(referenceEntries.filter((entry) => /^(Beneficial|Harmful) status effects$/.test(entry.category)))}
        </details>
        <details data-scenario-detail="scenario-rules"><summary>Scenario objectives and rules</summary>
          ${scenario.rules.map((text) => `<p class="preserve-lines">${esc(text)}</p>`).join("")}
        </details>`)}
      ${scenarioPanel("aftermath", `
      <label class="strategy-field">Outcome<select data-scenario-result>
        <option value="" ${!round.outcome ? "selected" : ""}>Not recorded</option>
        <option value="Victory" ${ScenarioFlow.isVictory(round.outcome) ? "selected" : ""}>Victory</option>
        <option value="Defeat" ${ScenarioFlow.hasKnownOutcome(round.outcome) && !ScenarioFlow.isVictory(round.outcome) ? "selected" : ""}>Defeat</option>
        ${round.outcome && !ScenarioFlow.hasKnownOutcome(round.outcome) ? `<option value="${esc(round.outcome)}" selected>${esc(round.outcome)} (choose Victory or Defeat)</option>` : ""}
      </select></label>
      <label class="strategy-field">Other outcome<input type="text" maxlength="120" data-strategy-round="outcome"
        value="${ScenarioFlow.hasKnownOutcome(round.outcome) ? "" : esc(round.outcome)}" placeholder="Optional custom outcome"></label>`)}
      ${renderScenarioSheet(scenario, currentScenarioSheet(round), false, round)}
      ${scenarioPanel("aftermath", `${["opening", "scenario", "resolve", "end"].includes(s.phase)
        ? '<button type="button" class="btn accent scenario-open" data-action="complete-scenario">Complete scenario</button>'
        : '<p class="muted small">Complete the scenario during the opening or scenario step.</p>'}`)}
      <a class="btn scenario-open" href="#/c/${esc(campaign.id)}/strategy">Back to campaign board</a>
    </section></div>`;
    app.querySelectorAll("details[data-scenario-detail]").forEach((detail) => {
      if (view.openDetails) detail.open = view.openDetails.includes(detail.dataset.scenarioDetail);
    });
  }

  function renderScenarioSheet(scenario, state, readonly = false, round = null, recordedOutcome = "") {
    const fields = state.fields || {};
    const resourceFields = readonly && !state.autoResourceRewards ? fields
      : ScenarioFlow.resourceFields(state, scenario, round ? round.outcome : recordedOutcome);
    const checks = state.checks || {};
    const kills = state.kills || {};
    const legacyHistory = readonly && !state.xpVersion;
    const disabled = readonly ? "disabled" : "";
    const numberField = (key, label) => `<label>${esc(label)}<input type="number" min="0" step="1" inputmode="numeric"
      data-scenario-field="${esc(key)}" value="${esc(fields[key] === undefined ? "" : fields[key])}" ${disabled}></label>`;
    const eligible = round ? scenarioHeroes(round) : heroes.filter((hero) => Object.prototype.hasOwnProperty.call(state.appliedXp || {}, slugify(hero.name)));
    const eligibleIds = eligible.map((hero) => slugify(hero.name));
    const result = ScenarioFlow.calculate(state, scenario, eligibleIds, round ? round.outcome : recordedOutcome);
    const partyRows = eligible.map((hero) => {
      const id = slugify(hero.name);
      const turns = (state.survivalTurns || {})[id];
      return `<div class="scenario-party-row">
        <strong>${esc(hero.name)}</strong>
        <label>Full turns survived <input type="number" min="0" max="6" step="1" inputmode="numeric"
          data-scenario-turns="${esc(id)}" value="${turns === undefined ? "" : esc(turns)}" placeholder="0–6" ${disabled}></label>
        ${readonly ? "" : `<button type="button" class="btn" data-action="scenario-survived" data-hero-id="${esc(id)}" aria-label="${esc(`${hero.name} survived all 6 turns`)}">Survived</button>`}
      </div>`;
    }).join("");
    const monsters = scenarioMonsters(scenario, state).map(({ key, monster, extra }) => {
      const kill = kills[key];
      const killer = kill && kill.hero;
      const options = heroes.filter((hero) => eligible.includes(hero) || slugify(hero.name) === killer)
        .map((hero) => `<option value="${esc(slugify(hero.name))}" ${slugify(hero.name) === killer ? "selected" : ""}>${esc(hero.name)}</option>`).join("");
      return `<div class="scenario-monster">
        <span>${esc(monster.group)}<br><strong>${esc(monster.name)}</strong> · ${esc(monster.xp)} XP</span>
        ${readonly ? "" : `<button type="button" class="btn" data-action="scenario-toggle-monster" data-monster-key="${esc(key)}" aria-label="${kill ? "Undo slain" : "Mark slain"}: ${esc(monster.name)}, ${esc(monster.group)}">${kill ? "✓ Slain · undo" : "○ Mark slain"}</button>`}
        <details data-scenario-detail="${esc(`monster-${key}`)}"><summary>Slain by${killer ? `: ${esc((heroes.find((hero) => slugify(hero.name) === killer) || {}).name || killer)}` : ""}</summary>
        <label>Slain by <select aria-label="${esc(`Slain by for ${monster.name}, ${monster.group}`)}" data-scenario-killer="${esc(key)}" ${disabled}>
          <option value="" ${!kill ? "selected" : ""}>Not marked slain</option>
          <option value="unattributed" ${kill && !killer ? "selected" : ""}>Slain (hero not specified)</option>${options}
        </select></label></details>
        ${extra && !readonly ? `<button type="button" class="link" data-action="remove-scenario-monster" data-monster-key="${esc(key)}">Remove</button>` : ""}
      </div>`;
    }).join("");
    const awarded = ScenarioFlow.previousAwards(state);
    const heroAwards = heroes.filter((hero) => Object.prototype.hasOwnProperty.call(awarded, slugify(hero.name))).map((hero) => {
      const id = slugify(hero.name);
      const turns = (state.survivalTurns || {})[id];
      const breakdown = state.xpVersion && !result.error && eligibleIds.includes(id)
        ? ` (${result.share} party + ${(turns === undefined ? 0 : turns) * (scenario.survivalXp || 6)} individual)` : "";
      return `<li>${esc(hero.name)}: ${esc(awarded[id])} XP${esc(breakdown)}</li>`;
    }).join("");
    const extras = readonly ? "" : `<label class="strategy-field">Additional monster
      <select data-extra-monster>${monsterTemplates().map((monster, index) =>
        `<option value="${index}">${esc(monster.name)} · ${esc(monster.group)} · ${esc(monster.xp)} XP</option>`).join("")}</select></label>
      <button type="button" class="btn" data-action="add-scenario-monster">Add monster</button>`;
    const rewards = [["time", "Time gained"], ["morale", "Morale gained"],
      ["supplies", "Supplies gained"], ["gold", "Gold gained"]]
      .map(([key, label]) => `<label>${esc(label)}<input type="number" min="0" step="1" inputmode="numeric"
        data-scenario-field="${esc(key)}" value="${esc(resourceFields[key] === undefined ? "" : resourceFields[key])}" ${disabled}></label>`).join("");
    const oldNotes = Object.entries(fields).filter(([key, value]) =>
      /^(scenario-xp|monster-xp|party-xp|hero-\d+-(individual|total))$/.test(key) && value !== "");
    return `<div class="scenario-sheet">
      <h3>${esc(scenario.custom ? "" : scenario.plot ? `Plot scenario ${scenario.plot}: ` : "Side quest: ")}${esc(scenario.title)}</h3>
      ${scenarioPanel("setup", `
      ${round ? renderPartyLevel() : ""}
      ${round ? renderInitiativeOrder(scenario, state, scenarioHeroes(round)) : ""}
      ${scenario.custom ? "" : `<p class="muted small">Source: scenario sheets, part ${scenario.part}, page ${scenario.page}.</p>`}
      <h4>Game board setup</h4>
      ${scenario.setup.map((text) => `<p>${esc(text)}</p>`).join("")}
      ${scenario.custom ? `<label class="strategy-field">Setup and objectives<textarea rows="4" data-scenario-text="setup" ${disabled}>${esc(fields.setup || "")}</textarea></label>`
        : `<img class="scenario-map" src="${esc(scenario.map)}" alt="Deployment map and monster legend for ${esc(scenario.title)}" loading="lazy">`}
      <h4>Objectives and special rules</h4>
      ${scenario.rules.map((text) => `<p class="preserve-lines">${esc(text)}</p>`).join("")}
      ${scenario.rule_image ? `<img class="scenario-rule-image" src="${esc(scenario.rule_image)}" alt="Printed treasure chest bonus dice symbols" loading="lazy">` : ""}`, readonly)}
      ${scenarioPanel("play", `
      <h4>Objectives</h4>
      ${scenario.checks.map((text, index) => `<label class="strategy-check">
        <input type="checkbox" data-scenario-check="${index}" ${checks[index] ? "checked" : ""} ${disabled}><span>${esc(text)}${(scenario.objectiveXp || [])[index] ? ` · ${scenario.objectiveXp[index]} party XP` : ""}</span></label>`).join("")}
      <div class="scenario-fields">${numberField("campaign-turn", "Campaign turn")}</div>
      <h4>Monsters and rewards</h4>
      <p class="muted small">Mark each destroyed monster. Its XP is shared by the party, regardless of who defeated it.</p>
      ${!readonly && monsters ? '<button type="button" class="btn" data-action="scenario-slay-all">Mark all monsters slain</button>' : ""}
      <div class="scenario-monsters">${monsters}</div>
      ${readonly ? "" : `<details data-scenario-detail="extra-monsters"><summary>Additional monsters</summary>${extras}</details>`}`, readonly)}
      ${scenarioPanel("aftermath", `
      <h4>Party and survival</h4>
      <p class="muted small">The party is selected on the campaign board. Enter each participating hero's 0–6 full turns survived; each earns ${esc(scenario.survivalXp || 6)} individual XP per turn (maximum ${(scenario.survivalXp || 6) * 6}).</p>
      ${partyRows}
      ${!readonly && !eligible.length ? '<p class="strategy-warning">Select the participating heroes on the campaign board to distribute party XP.</p>' : ""}
      <h4>Party XP</h4>
      ${legacyHistory ? '<p class="muted small">This completed scenario was recorded under the previous XP rules and has not been recalculated.</p>' : `
        ${numberField("other-party-xp", "Other party XP (additional objectives or bonuses)")}
        ${result.error ? `<p class="strategy-warning" role="alert">${esc(result.error)}</p>` : `<p>Monsters: ${esc(result.monsterXp)} · Objectives: ${esc(result.objectiveXp)} · Success bonus: ${esc(result.successXp)} · Other: ${esc(result.otherXp)}</p>
          <p>Party XP: <strong>${esc(result.partyXp)}</strong> · Share per hero: <strong>${esc(result.share)}</strong> (rounded up)</p>`}
        ${scenario.successXp && !ScenarioFlow.hasKnownOutcome(round ? round.outcome : recordedOutcome) ? '<p class="strategy-warning">Choose Victory or Defeat to determine the success bonus.</p>' : ""}`}
      <p class="muted small">The amounts below have been applied to hero XP${state.xpVersion ? " and include individual survival XP" : ""}.</p>
      ${heroAwards ? `<ul>${heroAwards}</ul>` : ""}
      <details data-scenario-detail="rewards"><summary>Other rewards</summary>
      <p class="muted small">${readonly
        ? "Resource gains are shown below; previously completed scenarios were not updated."
        : "Known gains are filled in automatically until edited. Dice rolls, ongoing bonuses and losses must be handled manually. Completing or recording applies changes to the campaign board; clear gains already applied manually."}</p>
      <div class="scenario-fields">${rewards}</div></details>
      ${oldNotes.length ? `<details><summary>Previous manual XP notes</summary>${oldNotes.map(([key, value]) => `<p>${esc(key)}: ${esc(value)}</p>`).join("")}</details>` : ""}
      <details data-scenario-detail="outcomes"><summary>Victory, failure and aftermath</summary>
        ${scenario.outcomes.map((text) => `<p>${esc(text)}</p>`).join("")}
        ${scenario.aftermath ? `<p><strong>Aftermath:</strong> ${esc(scenario.aftermath)}</p>` : ""}
      </details>`, readonly)}
    </div>`;
  }

  // ---------- rendering: hero sheet ----------

  function renderSheet(hero) {
    const state = stateFor(hero);
    const c = compute(hero, state);
    const slug = slugify(hero.name);
    titleEl.textContent = hero.name;
    document.title = `${hero.name} – ${campaign.name}`;
    backBtn.hidden = false;
    const fromScenario = scenarioReturn && scenarioReturn.campaignId === campaign.id &&
      scenarioReturn.heroSlug === slug;
    backBtn.setAttribute("aria-label", fromScenario ? "Back to scenario" : `Back to ${campaign.name}`);

    app.innerHTML = `
      <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="#/c/${esc(campaign.id)}">${esc(campaign.name)}</a>
        ${fromScenario ? ` <span aria-hidden="true">→</span> <a href="#/c/${esc(campaign.id)}/scenario">Scenario</a>` : ""}
        <span aria-hidden="true">→</span> <span aria-current="page">${esc(hero.name)}</span></nav>
      <article class="sheet" data-slug="${slug}">
        ${renderHeader(hero, state)}
        ${renderVitals(hero, state, c)}
        ${renderProgress(hero, state)}
        ${renderStats(hero, state, c)}
        ${renderAttributes(hero, state, c)}
        ${renderFeats(hero, state)}
        ${renderEquipment(hero, state)}
        ${renderNotes(hero, state)}
        <section class="card">
          <button type="button" class="btn danger wide" data-action="reset-hero">Reset ${esc(hero.name)}</button>
        </section>
      </article>`;
  }

  function renderHeader(hero) {
    const notes = (hero.notes || []).map((n) => `<p class="note">${esc(n)}</p>`).join("");
    return `
      <section class="card identity">
        <dl class="id-grid">
          <div><dt>Class</dt><dd>${esc(hero.class)}</dd></div>
          <div><dt>Archetype</dt><dd>${esc(hero.archetype)}</dd></div>
          <div><dt>Heritage</dt><dd>${esc(hero.heritage)}</dd></div>
          <div><dt>Faction</dt><dd>${esc(hero.faction)}</dd></div>
        </dl>
        <div class="ability">
          <h3>Class Ability</h3>
          <p>${esc(hero.class_ability)}</p>
          ${referenceLinks(referencesInText(hero.class_ability))}
        </div>
        ${notes}
        <p><a class="strategy-sheet-link" href="#/c/${esc(campaign.id)}/strategy">Campaign board</a></p>
      </section>`;
  }

  function renderVitals(hero, state, c) {
    const pct = Math.round((c.currentHp / c.maxHp) * 100);
    const reached = HP_GAIN_LEVELS.filter((l) => l <= state.level);
    const gainText = c.gains
      ? ` = HP ${c.stats.hp.total} + ${c.perGain} HP gained × ${c.gains} (level${c.gains > 1 ? "s" : ""} ${reached.join(", ")})`
      : "";
    return `
      <section class="card vitals">
        <h2>Hit Points</h2>
        <div class="hp-big"><strong>${c.currentHp}</strong> / ${c.maxHp}</div>
        <div class="hp-bar"><span style="width:${pct}%" class="${pct <= 25 ? "low" : ""}"></span></div>
        <p class="muted small">Max HP${esc(gainText)}</p>
        <div class="btn-row">
          <button type="button" class="btn" data-action="hp" data-delta="-5">−5</button>
          <button type="button" class="btn" data-action="hp" data-delta="-1">−1</button>
          <button type="button" class="btn" data-action="hp" data-delta="1">+1</button>
          <button type="button" class="btn" data-action="hp" data-delta="5">+5</button>
          <button type="button" class="btn accent" data-action="full-heal">Full</button>
        </div>
      </section>`;
  }

  function renderProgress(hero, state) {
    const target = xpLevel(state.xp);
    const nextXp = state.level < MAX_LEVEL ? state.level * XP_PER_LEVEL : null;
    const dots = Array.from({ length: MAX_LEVEL }, (_, i) => {
      const lvl = i + 1;
      return `<button type="button" class="lvl ${lvl <= state.level ? "on" : ""}" data-action="set-level" data-level="${lvl}"
        aria-label="Set level ${lvl}" aria-pressed="${lvl === state.level}">${lvl}</button>`;
    }).join("");
    const guide = leveling[`level_${state.level}`];
    return `
      <section class="card">
        <h2>Level &amp; Experience</h2>
        <div class="levels" role="group" aria-label="Level">${dots}</div>
        <div class="xp-row">
          <label for="xp-input">XP</label>
          <button type="button" class="btn" data-action="xp" data-delta="-10" aria-label="Remove 10 XP">−10</button>
          <input id="xp-input" type="number" inputmode="numeric" min="0" step="1" value="${state.xp}" data-field="xp">
          <button type="button" class="btn" data-action="xp" data-delta="10" aria-label="Add 10 XP">+10</button>
          <button type="button" class="btn" data-action="xp" data-delta="25" aria-label="Add 25 XP">+25</button>
        </div>
        <p class="muted small">${nextXp !== null ? `Next level at ${nextXp} XP.` : "Maximum level reached."}</p>
        ${target > state.level ? `
          <div class="callout">
            <span>XP is enough for level ${target}.</span>
            <button type="button" class="btn accent" data-action="level-up">Level up</button>
          </div>` : ""}
        ${guide && state.level > 1 ? `<p class="small"><strong>Level ${state.level}:</strong> ${esc(guide)}</p>` : ""}
      </section>`;
  }

  function renderStats(hero, state, c) {
    const rows = STATS.map(([key, label]) => {
      const s = c.stats[key];
      const sheetLine = [`Starting ${s.starting}`].concat(s.sheetMods.map((m) => (m.boost
        ? `<span class="boosted">${esc(m.label)} ${signed(m.value)}</span> <span class="muted">(boost +${m.boost})</span>`
        : `${esc(m.label)} ${signed(m.value)}`))).join(" · ");
      const modLines = s.mods.filter((m) => m.source !== "custom").map((m) => `
        <li class="${m.source}">
          <span>${esc(m.label)}</span><span>${signed(m.value)}</span>
        </li>`).join("");
      const custom = (state.custom[key] || []).map((m, i) => `
        <li class="custom-row">
          <span>${esc(m.label || "Custom")}</span>
          <span>${signed(toInt(m.value))} <button type="button" class="link danger" data-action="del-custom" data-stat="${key}" data-index="${i}" aria-label="Remove ${esc(m.label || "Custom")} modifier">Remove</button></span>
        </li>`).join("");
      const changed = s.total !== s.printed;
      return `
        <details class="stat">
          <summary>
            <span class="stat-name">${label}</span>
            <span class="stat-val ${changed ? "changed" : ""}">${s.total}</span>
          </summary>
          <div class="stat-body">
            <p class="small">${sheetLine}</p>
            ${changed ? `<p class="muted small">Printed on level-1 sheet: ${s.printed}</p>` : ""}
            ${modLines ? `<ul class="mods">${modLines}</ul>` : ""}
            ${custom ? `<ul class="mods">${custom}</ul>` : ""}
            <form class="custom-form" data-stat="${key}">
              <input name="label" type="text" placeholder="Modifier (e.g. Blessing)" aria-label="Modifier name" maxlength="40">
              <input name="value" type="number" inputmode="numeric" placeholder="±" aria-label="Modifier value" required step="1">
              <button class="btn" type="submit">Add</button>
            </form>
          </div>
        </details>`;
    }).join("");

    const extras = Object.entries(c.extras).filter(([, e]) => e.total !== 0).map(([k, e]) => `
      <li><span>${esc(EXTRA_LABEL[k] || k)} ${signed(e.total)}</span><span class="muted">${esc(e.sources.join(", "))}</span></li>`).join("");

    return `
      <section class="card">
        <h2>Stats</h2>
        <p class="muted small">Tap a stat to see its breakdown or add a modifier.</p>
        <div class="stats">${rows}</div>
        ${extras ? `<h3>Other bonuses</h3><ul class="extras">${extras}</ul>` : ""}
      </section>`;
  }

  function renderAttributes(hero, state, c, pendingOnly = false) {
    const tiles = ATTRIBUTES.map(([key, label]) => {
      const a = c.attributes[key];
      return `
        <div class="attr">
          <span class="attr-name">${label}</span>
          <span class="attr-val ${a.boost ? "changed" : ""}" ${a.boost ? `title="Boosted from ${a.base}"` : ""}>${a.total}</span>
        </div>`;
    }).join("");

    const boostChoices = boostSlots(hero);
    const hasDuplicateBoost = boostChoices.some((slot) => state.boosts[slot.key] &&
      boostUsedElsewhere(hero, state, slot.key, state.boosts[slot.key]));
    const slots = boostChoices.filter((slot) => !pendingOnly || (slot.level <= state.level && !state.boosts[slot.key])).map((slot) => {
      const locked = slot.level > state.level;
      const options = ATTRIBUTES.map(([key, label]) => {
        const linked = ATTRIBUTE_STATS[key].map((s) => STAT_LABEL[s]).join(", ");
        const selected = state.boosts[slot.key] === key;
        const unavailable = !selected && boostUsedElsewhere(hero, state, slot.key, key);
        return `<option value="${key}" ${selected ? "selected" : ""} ${unavailable ? "disabled" : ""}>${label}${linked ? ` (${linked})` : ""}${unavailable ? " — already boosted" : ""}</option>`;
      }).join("");
      return `
        <label class="boost ${locked ? "locked" : ""}">
          <span>${slot.label} stat boost${locked ? " 🔒" : ""}</span>
          <select data-field="boost" data-slot="${slot.key}" ${locked ? "disabled" : ""}>
            <option value="">— Choose attribute —</option>
            ${options}
          </select>
        </label>`;
    }).join("");

    return `
      <section class="card">
        <h2>Attributes</h2>
        <div class="attrs">${tiles}</div>
        <h3>Stat Boost Points</h3>
        <p class="muted small">Each attribute can be boosted only once. A boost raises the attribute by 1, and every stat it feeds goes up with it. A higher HP Gained counts for every odd level already reached.</p>
        ${hasDuplicateBoost ? '<p class="error" role="alert">This hero has duplicate attribute boosts. Change or clear a selection to fix them.</p>' : ""}
        <div class="boosts">${slots}</div>
      </section>`;
  }

  function renderFeats(hero, state, pendingOnly = false) {
    const level1 = hero.level_1_feats.map((f) => {
      const { name, detail } = splitFeat(f);
      return `<li><div class="feat chosen"><strong>${esc(name)}</strong>${detail ? `<span>${esc(detail)}</span>` : ""}</div>
        ${referenceLinks(referencesInText(f))}</li>`;
    }).join("");

    const groups = [];
    for (let lvl = 2; lvl <= MAX_LEVEL; lvl += 1) {
      if (pendingOnly && (!FEAT_LEVELS.includes(lvl) || lvl > state.level ||
        !hero.feat_options[`level_${lvl}`] || state.feats[`level_${lvl}`])) continue;
      const locked = lvl > state.level;
      const lockText = locked ? ' <span class="lock">🔒 Unlocks at level ' + lvl + "</span>" : "";
      if (FEAT_LEVELS.includes(lvl)) {
        const options = hero.feat_options[`level_${lvl}`] || [];
        const type = GENERAL_FEAT_LEVELS.includes(lvl) ? "General Feat" : "Class Feat";
        const chosen = state.feats[`level_${lvl}`];
        const radios = options.map((opt) => {
          const info = featInfo(hero, opt);
          const id = `feat-${lvl}-${slugify(opt)}`;
          return `
            <li>
              <input type="radio" id="${id}" name="feat-${lvl}" value="${esc(opt)}" data-field="feat" data-level="${lvl}"
                ${chosen === opt ? "checked" : ""} ${locked ? "disabled" : ""}>
              <label for="${id}" class="feat">
                <strong>${esc(opt)}</strong>
                ${info.text ? `<span>${esc(info.text)}</span>` : ""}
              </label>
              ${referenceLinks(referencesInText(`${opt} ${info.text}`))}
            </li>`;
        }).join("");
        groups.push(`
          <fieldset class="feat-group ${locked ? "locked" : ""} ${!locked && !chosen ? "pending" : ""}">
            <legend>Level ${lvl} – ${type}${lockText}</legend>
            <ul class="feat-options">${radios}</ul>
            ${chosen && !locked ? `<button type="button" class="link" data-action="clear-feat" data-level="${lvl}">Clear choice</button>` : ""}
          </fieldset>`);
      } else if (BOOST_LEVELS.includes(lvl)) {
        const attr = state.boosts[`level_${lvl}`];
        groups.push(`
          <div class="feat-group ${locked ? "locked" : ""} ${!locked && !attr ? "pending" : ""}">
            <div class="legend">Level ${lvl} – Stat Boost${lockText}</div>
            <p class="small">${attr ? `Boosted <strong>${ATTR_LABEL[attr]}</strong>.` : "Gain 1 stat boost point – choose it under Attributes."}</p>
          </div>`);
      } else if (lvl === MAX_LEVEL) {
        groups.push(`
          <div class="feat-group ${locked ? "locked" : ""}">
            <div class="legend">Level 10 – Ultimate Skill${lockText}</div>
            <p class="small">${locked ? "This model will gain their Ultimate Class Skill." : "✔ This model has gained their Ultimate Class Skill."}</p>
          </div>`);
      }
    }

    return `
      <section class="card">
        <h2>Feats</h2>
        ${pendingOnly ? "" : `<div class="feat-group">
          <div class="legend">Level 1 – Pre-selected</div>
          <ul class="feat-options static">${level1}</ul>
        </div>`}
        ${groups.join("")}
        <p class="muted small">Class Skills of level ${CLASS_FEAT_LEVELS.filter((l) => l <= state.level).concat(1).sort((a, b) => b - a)[0]} and below may be used.</p>
      </section>`;
  }

  function renderEquipment(hero, state) {
    const slots = EQUIPMENT_SLOTS.map(([slot, label]) => {
      const eq = hero.equipment[slot] || { item: "—", options: [] };
      const opts = (eq.options || []).filter((o) => o && o.toLowerCase() !== "none");
      const chosen = state.upgrades[slot] || [];
      const list = opts.length ? opts.map((opt) => {
        const id = `up-${slot}-${slugify(opt)}`;
        return `
          <li>
            <input type="checkbox" id="${id}" value="${esc(opt)}" data-field="upgrade" data-slot="${slot}" ${chosen.includes(opt) ? "checked" : ""}>
            <label for="${id}">${esc(opt)}</label>
            ${referenceLinks(upgradeReferences(opt, slot))}
          </li>`;
      }).join("") : '<li class="muted small">No upgrades available.</li>';
      return `
        <div class="equip">
          <div class="equip-head"><span class="muted small">${label}</span><strong>${esc(eq.item)}</strong></div>
          <ul class="upgrades">${list}</ul>
        </div>`;
    }).join("");
    return `
      <section class="card">
        <h2>Equipment</h2>
        <p class="muted small">Tick upgrades as you acquire them. Stat bonuses are applied automatically.</p>
        <div class="equipment">${slots}</div>
      </section>`;
  }

  function renderNotes(hero, state) {
    return `
      <section class="card">
        <h2><label for="notes">Notes</label></h2>
        <textarea id="notes" rows="5" data-field="notes" placeholder="Items, treasure, conditions, campaign notes…">${esc(state.notes)}</textarea>
      </section>`;
  }

  // ---------- routing ----------

  function parseRoute() {
    const m = /^#\/c\/([a-z0-9]+)(?:\/(strategy)(?:\/(resources|phase|heroes|notes|history|levelups))?|\/(scenario)|\/hero\/([a-z0-9-]+))?$/.exec(location.hash);
    return m ? { campaignId: m[1], strategy: Boolean(m[2]), strategyTab: m[3] || null, scenario: Boolean(m[4]), heroSlug: m[5] || null }
      : { campaignId: null, strategy: false, strategyTab: null, scenario: false, heroSlug: null };
  }

  function currentHero() {
    const route = parseRoute();
    const heroSlug = route.strategyTab === "levelups" ? levelUpHero : route.heroSlug;
    return campaign && heroSlug ? heroes.find((h) => slugify(h.name) === heroSlug) : null;
  }

  function route() {
    closeMenu();
    strategyError = "";
    const { campaignId, strategy, scenario } = parseRoute();
    campaign = campaignId ? findCampaign(campaignId) : null;
    if (campaignId && !campaign) {
      location.replace("#/");
      return;
    }
    if (filterCampaign !== campaignId) {
      filterCampaign = campaignId;
      heroFilters = { state: "", attention: "", archetype: "" };
      campaignSearch = "";
    }
    renderMenu();
    if (!campaign) return renderStart();
    if (campaign.strategic && campaign.strategic.round && scenarioFor(campaign.strategic.round)) {
      const round = campaign.strategic.round;
      const sheet = (round.scenarioSheets || {})[scenarioKey(round)];
      if (sheet && Object.keys(sheet).length && !sheet.xpVersion) {
        const error = changeScenario(round);
        if (error) toast(error);
        else {
          save();
          toast("Current scenario XP was recalculated using the party rules.");
        }
      }
    }
    if (strategy) return renderStrategy();
    if (scenario) return renderScenario();
    const hero = currentHero();
    if (hero) renderSheet(hero);
    else renderList();
  }

  function rerenderSheet() {
    const hero = currentHero();
    if (!hero) return;
    const y = window.scrollY;
    if (parseRoute().strategyTab === "levelups") {
      const previousHero = levelUpHero;
      renderStrategy();
      window.scrollTo(0, previousHero === levelUpHero ? y : 0);
      return;
    }
    const open = [...app.querySelectorAll("details[open] .custom-form")].map((f) => f.dataset.stat);
    renderSheet(hero);
    open.forEach((stat) => {
      const form = app.querySelector(`.custom-form[data-stat="${stat}"]`);
      if (form) form.closest("details").open = true;
    });
    window.scrollTo(0, y);
  }

  // ---------- events ----------

  function closeStrategyMenu(restoreFocus = false) {
    const toggle = app.querySelector(".strategy-menu-toggle");
    const tabs = app.querySelector(".strategy-tabs");
    if (!toggle || !tabs || toggle.getAttribute("aria-expanded") !== "true") return;
    toggle.setAttribute("aria-expanded", "false");
    tabs.classList.remove("is-open");
    if (restoreFocus) toggle.focus();
  }

  window.addEventListener("click", (e) => {
    const arrow = e.target.closest(".strategy-tab-arrow");
    if (arrow) pendingTabFocus = arrow.dataset.tabDirection;
    const toggle = e.target.closest(".strategy-menu-toggle");
    if (toggle) {
      const tabs = app.querySelector(".strategy-tabs");
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      tabs.classList.toggle("is-open", open);
    } else if (!e.target.closest(".strategy-tabs") || e.target.closest(".strategy-tabs a")) {
      closeStrategyMenu();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeStrategyMenu(true);
  });

  function update(mutator) {
    const hero = currentHero();
    if (!hero) return;
    mutator(stateFor(hero), hero);
    save();
    rerenderSheet();
  }

  function recordScenario(s, label, resources) {
    const r = s.round;
    const recordedAssignments = r.completedAssignments || r.assignments;
    const assignments = heroes.filter((hero) => recordedAssignments[slugify(hero.name)]).map((hero) => {
      const labels = { scenario: "scenario", crisis: "crisis", idle: "archetype idle", other: "other idle / forging" };
      return `${hero.name}: ${labels[recordedAssignments[slugify(hero.name)]]}`;
    }).join("; ");
    const idleHeroes = heroes.filter((hero) => recordedAssignments[slugify(hero.name)] === "idle").map((hero) => hero.name).join(", ");
    const idleAssignments = {};
    if (s.phase !== "opening") {
      Object.entries(recordedAssignments).forEach(([id, role]) => {
        if (role === "idle" || role === "other") idleAssignments[id] = role;
      });
    }
    s.history.push({ label, scenario: r.scenario.trim(), outcome: r.outcome.trim(), event: r.event.trim(), notes: r.notes.trim(), assignments, idleHeroes, idleAssignments, idleXpResolved: Boolean(r.legacy), resources,
      allHeroesScenario: Boolean(r.allHeroesScenario),
      scenarioId: r.scenarioId || null, scenarioSheet: (r.scenarioSheets || {})[scenarioKey(r)] || null });
    ScenarioFlow.recordRecurringReward(s, r.scenarioId, r.outcome);
    if (s.scenarioAvailability && s.scenarioAvailability.requiredId === r.scenarioId) {
      delete s.scenarioAvailability.requiredId;
    }
    s.round = newStrategicRound();
  }

  let refreshingStrategy = false;
  function refreshStrategy() {
    if (refreshingStrategy) return;
    refreshingStrategy = true;
    try {
      if (app.contains(document.activeElement)) document.activeElement.blur();
      save();
      const y = window.scrollY;
      if (parseRoute().scenario) {
        rememberScenarioDetails(strategicState().round);
        renderScenario();
      }
      else renderStrategy();
      window.scrollTo(0, y);
    } finally {
      refreshingStrategy = false;
    }
  }

  function deferStrategyRefresh() {
    save();
    setTimeout(() => {
      if (campaign && (parseRoute().strategy || parseRoute().scenario)) refreshStrategy();
    }, 0);
  }

  function hasScenarioAwards(round, heroId = "") {
    return Object.values(round.scenarioSheets || {}).some((sheet) =>
      Object.entries(ScenarioFlow.previousAwards(sheet)).some(([id, xp]) => xp > 0 && (!heroId || id === heroId)));
  }

  function hasAppliedScenarioResources(round) {
    return Object.values(round.scenarioSheets || {}).some((sheet) =>
      Object.values(sheet.appliedResources || {}).some((amount) => amount > 0));
  }

  function setHeroXp(state, hero, value) {
    const round = campaign.strategic && campaign.strategic.round;
    const awarded = round ? Object.values(round.scenarioSheets || {}).reduce((sum, sheet) =>
      sum + (ScenarioFlow.previousAwards(sheet)[slugify(hero.name)] || 0), 0) : 0;
    if (value < awarded) {
      toast(`Adjust scenario XP before reducing ${hero.name}'s XP below ${awarded}.`);
      return;
    }
    state.xp = value;
  }

  function handleStrategyAction(action, confirmed = false) {
    if (!campaign || !parseRoute().strategy) return false;
    const s = strategicState();
    const index = STRATEGIC_STEPS.findIndex((step) => step.id === s.phase);
    strategyError = "";
    if (index >= 0 && ((action === "next-step" && index < STRATEGIC_STEPS.length - 1) ||
      (action === "finish-turn" && s.phase === "end"))) {
      const step = STRATEGIC_STEPS[index];
      if (step.tasks.some((task, taskIndex) => {
        const key = `${step.id}-${taskIndex}`;
        return !isAutomaticStrategicTask(key) && !s.round.checks[key];
      })) {
        strategyError = "Check all tasks in this step before continuing.";
        refreshStrategy();
        return true;
      }
    }
    if (action === "skip-opening" && s.phase === "opening") {
      if (hasScenarioAwards(s.round) || hasAppliedScenarioResources(s.round)) {
        toast("Remove the current scenario's applied rewards before skipping the opening.");
        return true;
      }
      if (!confirmed) {
        askAction({ title: "Skip opening scenarios?", message: "Use this only if the remaining opening scenarios have already been played.", confirmLabel: "Skip opening" },
          () => handleStrategyAction(action, true));
        return true;
      }
      s.openingCompleted = 2;
      s.turn = Math.max(s.turn, 2);
      s.phase = "ready";
      s.round = newStrategicRound();
    } else if (action === "finish-opening" && s.phase === "opening") {
      if (!s.round.scenario.trim()) {
        toast("Enter the scenario name first.");
        return true;
      }
      if (!s.round.outcome.trim()) {
        toast("Enter the scenario outcome first.");
        return true;
      }
      const completionError = scenarioCompletionError(s.round);
      if (completionError) {
        toast(completionError);
        return true;
      }
      const resourceUpdate = scenarioResourceUpdate(s, s.round);
      if (resourceUpdate.error) {
        toast(resourceUpdate.error);
        return true;
      }
      const xpError = changeScenario(s.round);
      if (xpError) {
        toast(xpError);
        return true;
      }
      applyScenarioResources(s, s.round, resourceUpdate);
      recordScenario(s, `Opening ${s.openingCompleted + 1}`, null);
      s.openingCompleted += 1;
      s.turn += 1;
      if (s.openingCompleted === 2) s.phase = "ready";
    } else if (action === "start-turn" && s.phase === "ready") {
      s.turn += 1;
      StrategicFlow.completeConstruction(s);
      s.phase = STRATEGIC_STEPS[0].id;
    } else if (action === "previous-step" && index > 0 &&
      !(s.phase === "prepare" && s.round.idleResolved) && !(s.phase === "end" && s.round.turnResolved)) {
      s.phase = STRATEGIC_STEPS[index - 1].id;
    } else if (action === "next-step" && index >= 0 && index < STRATEGIC_STEPS.length - 1) {
      const error = s.phase === "event" ? StrategicFlow.crisisError(s)
        : s.phase === "prepare" ? (!s.round.scenario.trim() ? "Enter the scenario name first." : StrategicFlow.partyError(s, heroes))
          : ["scenario", "resolve"].includes(s.phase) ? StrategicFlow.resultError(s, heroes) : "";
      if (error) {
        strategyError = error;
        refreshStrategy();
        return true;
      }
      if (s.phase === "resolve" && s.round.legacy &&
        ((!s.round.legacyCrisisXp && Object.values(s.round.assignments).includes("crisis")) || !s.round.legacyHeroStates)) {
        strategyError = "Confirm which crisis XP and hero state updates were already completed.";
        refreshStrategy();
        return true;
      }
      if (s.phase === "idle") StrategicFlow.resolveIdle(s, heroes, stateFor);
      if (s.phase === "resolve") StrategicFlow.resolveTurn(s, heroes, stateFor);
      s.phase = STRATEGIC_STEPS[index + 1].id;
      if (s.phase === "scenario") {
        save();
        location.hash = `#/c/${campaign.id}/scenario`;
        return true;
      }
    } else if (action === "finish-turn" && s.phase === "end") {
      if (!s.round.scenario.trim()) {
        toast("Enter the scenario name first.");
        return true;
      }
      if (!s.round.outcome.trim()) {
        toast("Enter the scenario outcome first.");
        return true;
      }
      if (s.resources.morale === null || s.resources.clock === null) {
        toast("Set morale and the reinforcement clock first.");
        return true;
      }
      const completionError = scenarioCompletionError(s.round);
      if (completionError) {
        toast(completionError);
        return true;
      }
      const resourceUpdate = scenarioResourceUpdate(s, s.round);
      if (resourceUpdate.error) {
        toast(resourceUpdate.error);
        return true;
      }
      if (!confirmed) {
        askAction({ title: "Finish turn?", message: "Morale will decrease by 2 and the reinforcement clock by 1.", confirmLabel: "Finish turn" },
          () => handleStrategyAction(action, true));
        return true;
      }
      const xpError = changeScenario(s.round);
      if (xpError) {
        toast(xpError);
        return true;
      }
      applyScenarioResources(s, s.round, resourceUpdate);
      s.resources.morale = Math.max(0, s.resources.morale - 2);
      s.resources.clock = Math.max(0, s.resources.clock - 1);
      recordScenario(s, `Turn ${s.turn}`, { ...s.resources });
      s.phase = "ready";
    } else {
      return false;
    }
    refreshStrategy();
    return true;
  }

  app.addEventListener("click", (e) => {
    const reference = e.target.closest("[data-reference]");
    if (reference) {
      e.preventDefault();
      openReference(reference.dataset.reference);
      return;
    }
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (campaign && parseRoute().scenario && action === "host-session") {
      if (hostSessionBusy || hostedSession) return;
      const snapshot = sessionSnapshot(strategicState().round);
      if (!snapshot.heroes.length) {
        toast("Select participating heroes before hosting a session.");
        return;
      }
      hostSessionBusy = true;
      const sessionCampaignId = campaign.id;
      const sessionScenarioKey = scenarioKey(strategicState().round);
      refreshHostSession();
      SharedSession.host(snapshot, (message) => {
        hostedSession = null;
        refreshHostSession();
        toast(message);
      }).then((session) => {
        hostedSession = { ...session, campaignId: sessionCampaignId, scenarioKey: sessionScenarioKey };
      }).catch((error) => {
        toast(`Could not start session: ${error.message}`);
      }).finally(() => {
        hostSessionBusy = false;
        refreshHostSession();
      });
      return;
    }
    if (campaign && parseRoute().scenario && action === "end-session") {
      endHostSession();
      return;
    }
    if (campaign && parseRoute().scenario && action === "scenario-stage") {
      if (!["setup", "play", "aftermath"].includes(btn.dataset.stage)) return;
      rememberScenarioDetails(strategicState().round);
      scenarioView(strategicState().round).stage = btn.dataset.stage;
      renderScenario();
      window.scrollTo(0, 0);
      focusScenarioControl("scenario-stage", { stage: btn.dataset.stage });
      return;
    }
    if (campaign && parseRoute().scenario && action === "scenario-toggle-monster") {
      const round = strategicState().round;
      const scenario = scenarioFor(round);
      const sheet = currentScenarioSheet(round);
      const item = scenario && scenarioMonsters(scenario, sheet).find((monster) => monster.key === btn.dataset.monsterKey);
      if (!item) {
        toast("That monster could not be found.");
        return;
      }
      const error = changeScenario(round, (next) => {
        if (next.kills[item.key]) delete next.kills[item.key];
        else next.kills[item.key] = { hero: "", xp: item.monster.xp };
      });
      if (error) toast(error);
      refreshStrategy();
      focusScenarioControl("scenario-toggle-monster", { monsterKey: btn.dataset.monsterKey });
      return;
    }
    if (campaign && parseRoute().strategy && action === "start-construction") {
      const error = StrategicFlow.startConstruction(strategicState(), btn.dataset.building);
      if (error) toast(error);
      refreshStrategy();
      return;
    }
    if (campaign && parseRoute().strategy && action === "undo-construction") {
      const error = StrategicFlow.undoConstruction(strategicState(), btn.dataset.building);
      if (error) toast(error);
      refreshStrategy();
      return;
    }
    if (campaign && parseRoute().strategy && ["skip-construction", "undo-skip-construction"].includes(action)) {
      const s = strategicState();
      const error = action === "skip-construction" ? StrategicFlow.skipConstruction(s) : StrategicFlow.undoSkipConstruction(s);
      if (error) toast(error);
      refreshStrategy();
      return;
    }
    if (campaign && parseRoute().strategy && action === "destroy-building") {
      const s = strategicState();
      const building = StrategicFlow.buildings.find((item) => item.id === btn.dataset.building);
      if (!building || !s.buildings || !s.buildings[building.id] || !s.buildings[building.id].completed) {
        toast("Choose a completed building to destroy.");
      } else {
        askAction({ title: `Destroy ${building.name}?`, message: "Supplies will not be refunded.", confirmLabel: "Destroy building" }, () => {
          delete s.buildings[building.id];
          refreshStrategy();
        });
      }
      return;
    }
    if (campaign && parseRoute().scenario && ["scenario-slay-all", "scenario-survived"].includes(action)) {
      const round = strategicState().round;
      const scenario = scenarioFor(round);
      const id = btn.dataset.heroId;
      if (!scenario || (action === "scenario-survived" &&
        !scenarioHeroes(round).some((hero) => slugify(hero.name) === id))) {
        toast("Choose a valid scenario and participating hero.");
        return;
      }
      const error = changeScenario(round, (next) => {
        if (action === "scenario-survived") next.survivalTurns[id] = 6;
        else scenarioMonsters(scenario, next).forEach(({ key, monster }) => {
          if (!next.kills[key]) next.kills[key] = { hero: "", xp: monster.xp };
        });
      });
      if (error) toast(error);
      refreshStrategy();
      return;
    }
    if (campaign && parseRoute().scenario && action === "complete-scenario") {
      const s = strategicState();
      if (hostSessionBusy) {
        toast("Wait for the session request to finish before completing the scenario.");
        return;
      }
      const closeHostedSession = hostedSession && hostedSession.campaignId === campaign.id &&
        hostedSession.scenarioKey === scenarioKey(s.round);
      if (!["opening", "scenario", "resolve", "end"].includes(s.phase)) {
        toast("Complete the scenario during the opening or scenario step.");
        return;
      }
      const invalid = app.querySelector("input:invalid, select:invalid, textarea:invalid");
      if (invalid) {
        const panel = invalid.closest("[data-scenario-panel]");
        if (panel && panel.hidden) {
          scenarioView(s.round).stage = panel.dataset.scenarioPanel;
          renderScenario();
          const visibleInvalid = app.querySelector("input:invalid, select:invalid, textarea:invalid");
          if (visibleInvalid) {
            const details = visibleInvalid.closest("details");
            if (details) details.open = true;
            visibleInvalid.reportValidity();
          }
        } else {
          const details = invalid.closest("details");
          if (details) details.open = true;
          invalid.reportValidity();
        }
        return;
      }
      if (!s.round.outcome.trim()) {
        toast("Choose a scenario outcome first.");
        return;
      }
      const completionError = scenarioCompletionError(s.round);
      if (completionError) {
        toast(completionError);
        return;
      }
      const resourceUpdate = scenarioResourceUpdate(s, s.round);
      if (resourceUpdate.error) {
        toast(resourceUpdate.error);
        return;
      }
      const xpError = changeScenario(s.round);
      if (xpError) {
        toast(xpError);
        return;
      }
      applyScenarioResources(s, s.round, resourceUpdate);
      if (s.phase === "opening") {
        recordScenario(s, `Opening ${s.openingCompleted + 1}`, null);
        s.openingCompleted += 1;
        s.turn += 1;
        if (s.openingCompleted === 2) s.phase = "ready";
      } else if (s.phase === "scenario") {
        s.round.checks["scenario-0"] = true;
        s.phase = "resolve";
      }
      save();
      if (closeHostedSession) endHostSession();
      location.hash = `#/c/${campaign.id}/strategy`;
      toast("Scenario rewards applied.");
      return;
    }
    if (campaign && parseRoute().scenario && ["add-scenario-monster", "remove-scenario-monster"].includes(action)) {
      const round = strategicState().round;
      const scenario = scenarioFor(round);
      if (!scenario) {
        toast("Choose a scenario before adding or removing monsters.");
        return;
      }
      const sheet = currentScenarioSheet(round);
      if (action === "add-scenario-monster") {
        const selected = app.querySelector("[data-extra-monster]");
        const template = monsterTemplates()[Number(selected.value)];
        if (!template) {
          toast("Choose a valid monster.");
          return;
        }
        const error = changeScenario(round, (next) => {
          next.extraMonsters.push({ ...template, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
        });
        if (error) toast(error);
      } else {
        const item = scenarioMonsters(scenario, sheet).find((monster) => monster.extra && monster.key === btn.dataset.monsterKey);
        if (!item) {
          toast("That monster could not be found.");
          return;
        }
        const error = changeScenario(round, (next) => {
          delete next.kills[item.key];
          next.extraMonsters = next.extraMonsters.filter((monster) => `extra-${monster.id}` !== item.key);
        });
        if (error) toast(error);
      }
      refreshStrategy();
      return;
    }
    if (handleStrategyAction(action)) return;
    switch (action) {
      case "previous-levelup-hero":
        moveLevelUpHero(-1);
        break;
      case "next-levelup-hero":
        moveLevelUpHero(1);
        break;
      case "hp":
        update((s, hero) => {
          const c = compute(hero, s);
          s.damage = clamp(s.damage - toInt(btn.dataset.delta), 0, c.maxHp);
        });
        break;
      case "full-heal":
        update((s) => { s.damage = 0; });
        break;
      case "set-level":
        update((s) => { s.level = clamp(toInt(btn.dataset.level, 1), 1, MAX_LEVEL); });
        break;
      case "level-up":
        update((s) => { s.level = clamp(s.level + 1, 1, MAX_LEVEL); });
        toast("Level up! Check your new choices.");
        break;
      case "xp":
        update((s, hero) => { setHeroXp(s, hero, Math.max(0, s.xp + toInt(btn.dataset.delta))); });
        break;
      case "clear-feat":
        update((s) => { delete s.feats[`level_${btn.dataset.level}`]; });
        break;
      case "del-custom":
        update((s) => {
          const list = s.custom[btn.dataset.stat] || [];
          list.splice(toInt(btn.dataset.index), 1);
          if (!list.length) delete s.custom[btn.dataset.stat];
        });
        break;
      case "reset-hero": {
        const hero = currentHero();
        if (hero && campaign.strategic && hasScenarioAwards(campaign.strategic.round, slugify(hero.name))) {
          toast("Remove this hero's current scenario XP awards before resetting them.");
          break;
        }
        if (hero) askAction({ title: `Reset ${hero.name}?`, message: "All of this hero's progress will be reset.", confirmLabel: "Reset hero" }, () => {
          campaign.heroes[slugify(hero.name)] = defaultState(hero);
          save();
          rerenderSheet();
          toast(`${hero.name} reset.`);
        });
        break;
      }
      case "rename-campaign":
        renameCampaign(findCampaign(btn.dataset.id));
        break;
      case "export-campaign":
        exportCampaign(findCampaign(btn.dataset.id));
        break;
      case "delete-campaign":
        deleteCampaign(findCampaign(btn.dataset.id));
        break;
      default:
        break;
    }
  });

  app.addEventListener("change", (e) => {
    const el = e.target;
    if (campaign && el.dataset.heroFilter) {
      const key = el.dataset.heroFilter;
      if (Object.prototype.hasOwnProperty.call(heroFilters, key)) {
        heroFilters[key] = el.value;
        if (parseRoute().strategy) renderStrategy();
        else renderList();
        const filter = app.querySelector(`[data-hero-filter="${key}"]`);
        if (filter) filter.focus();
      }
      return;
    }
    if (campaign && ((parseRoute().strategy && parseRoute().strategyTab !== "levelups") || parseRoute().scenario)) {
      const s = strategicState();
      if ("ghorgantus" in el.dataset || "scenarioAvailability" in el.dataset ||
        "requiredScenario" in el.dataset || "dismissRequired" in el.dataset) {
        const tracking = s.scenarioAvailability = s.scenarioAvailability || {};
        if ("ghorgantus" in el.dataset) {
          tracking.ghorgantus = el.checked;
          ScenarioFlow.observeMorale(s);
        } else if ("scenarioAvailability" in el.dataset) {
          const selected = scenarios.find((item) => item.id === s.round.scenarioId);
          if (!selected || !["auto", "available", "unavailable"].includes(el.value)) {
            toast("Choose a valid scenario availability.");
          } else {
            tracking.overrides = tracking.overrides || {};
            if (el.value === "auto") delete tracking.overrides[selected.id];
            else tracking.overrides[selected.id] = el.value;
          }
        } else if ("requiredScenario" in el.dataset) {
          const id = Number(el.value);
          if (!el.value) delete tracking.requiredId;
          else if (scenarios.some((item) => item.id === id)) tracking.requiredId = id;
          else toast("Choose a valid required scenario.");
        } else {
          const item = ScenarioFlow.availability(s, scenarios).required.find((entry) => entry.key === el.dataset.dismissRequired && entry.key !== "manual");
          if (!item) toast("This required scenario is no longer pending.");
          else {
            tracking.dismissed = tracking.dismissed || {};
            if (el.checked) tracking.dismissed[item.key] = true;
            else delete tracking.dismissed[item.key];
          }
        }
        refreshStrategy();
        return;
      }
      if (["scenario", "outcome"].includes(el.dataset.strategyRound) && parseRoute().scenario) {
        refreshStrategy();
        return;
      }
      if ("scenarioSelect" in el.dataset) {
        const selected = scenarios.find((item) => item.id === Number(el.value));
        if ((selected ? selected.id : null) !== (s.round.scenarioId || null) &&
          (hasScenarioAwards(s.round) || hasAppliedScenarioResources(s.round))) {
          toast("Remove the current scenario's applied rewards before changing scenarios.");
          refreshStrategy();
          return;
        }
        const previous = { scenarioId: s.round.scenarioId, allHeroesScenario: s.round.allHeroesScenario, scenario: s.round.scenario };
        s.round.scenarioId = selected ? selected.id : null;
        s.round.allHeroesScenario = Boolean(selected && selected.allHeroes);
        if (selected) s.round.scenario = selected.title;
        const error = scenarioFor(s.round) ? changeScenario(s.round) : "";
        if (error) {
          Object.assign(s.round, previous);
          toast(error);
          refreshStrategy();
          return;
        }
        delete s.round.checks["scenario-0"];
        refreshStrategy();
        return;
      }
      if ("scenarioCheck" in el.dataset) {
        const error = changeScenario(s.round, (next) => { next.checks[el.dataset.scenarioCheck] = el.checked; });
        if (error) toast(error);
        refreshStrategy();
        return;
      }
      if ("scenarioKiller" in el.dataset) {
        const round = s.round;
        const scenario = scenarioFor(round);
        const sheet = currentScenarioSheet(round);
        const item = scenario && scenarioMonsters(scenario, sheet).find((monster) => monster.key === el.dataset.scenarioKiller);
        const eligible = scenarioHeroes(round);
        if (!item || (el.value && el.value !== "unattributed" && !eligible.some((hero) => slugify(hero.name) === el.value) &&
          (!sheet.kills || !sheet.kills[item.key] || sheet.kills[item.key].hero !== el.value))) {
          toast("Choose a participating hero and a valid monster.");
        } else {
          const error = changeScenario(round, (next) => {
            if (!el.value) delete next.kills[item.key];
            else next.kills[item.key] = { hero: el.value === "unattributed" ? "" : el.value, xp: item.monster.xp };
          });
          if (error) toast(error);
        }
        refreshStrategy();
        return;
      }
      if ("scenarioField" in el.dataset) {
        if (!el.validity.valid) {
          toast("Enter a non-negative whole number.");
          refreshStrategy();
        } else if (el.dataset.scenarioField === "other-party-xp") {
          const error = changeScenario(s.round, (next) => { next.fields["other-party-xp"] = el.value; });
          if (error) toast(error);
          deferStrategyRefresh();
        }
        return;
      }
      if ("scenarioTurns" in el.dataset) {
        const id = el.dataset.scenarioTurns;
        if (!scenarioHeroes(s.round).some((hero) => slugify(hero.name) === id) ||
          (el.value !== "" && (!Number.isInteger(Number(el.value)) || Number(el.value) < 0 || Number(el.value) > 6))) {
          toast("Enter between 0 and 6 full turns survived.");
        } else {
          const error = changeScenario(s.round, (next) => {
            if (el.value === "") delete next.survivalTurns[id];
            else next.survivalTurns[id] = Number(el.value);
          });
          if (error) toast(error);
          else if (el.value === "") StrategicFlow.setKnockedOutFromSurvival(s.round, id, undefined);
        }
        deferStrategyRefresh();
        return;
      }
      if ("scenarioResult" in el.dataset) {
        const previous = s.round.outcome;
        s.round.outcome = el.value;
        const error = changeScenario(s.round);
        if (error) {
          s.round.outcome = previous;
          toast(error);
        } else delete s.round.checks["scenario-0"];
        refreshStrategy();
        return;
      }
      if (el.dataset.strategyResource) {
        const value = el.value;
        if (value !== "" && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) {
          toast("Enter a non-negative whole number.");
        } else {
          s.resources[el.dataset.strategyResource] = value === "" ? null : Number(value);
        }
        refreshStrategy();
        return;
      }
      if (el.dataset.strategyField === "turn") {
        if (el.value === "" || !Number.isSafeInteger(Number(el.value)) || Number(el.value) < 0) {
          toast("Enter a non-negative whole number of turns.");
        } else {
          s.turn = Number(el.value);
        }
        refreshStrategy();
        return;
      }
      strategyError = "";
      if ("strategyCrisis" in el.dataset) {
        if (el.value !== "yes" && Object.values(s.round.assignments).includes("crisis")) {
          strategyError = "Remove crisis responders before changing the event.";
        } else {
          s.round.crisis = el.value;
          delete s.round.checks["event-1"];
        }
      } else if ("strategyLegacyCrisis" in el.dataset) {
        s.round.legacyCrisisXp = el.value;
      } else if ("strategyLegacyStates" in el.dataset) {
        s.round.legacyHeroStates = el.value;
      } else if (el.dataset.strategyCheck) {
        const key = el.dataset.strategyCheck;
        const error = key === "base-0" ? StrategicFlow.setBuildingEffects(s, el.checked, ScenarioFlow.recurringBonuses(s))
          : !el.checked ? ""
          : key === "base-2" ? StrategicFlow.constructionDecisionError(s)
            : key === "event-1" ? StrategicFlow.crisisError(s)
            : key === "prepare-0" && !s.round.scenario.trim() ? "Enter the scenario name first."
              : key === "prepare-1" ? StrategicFlow.partyError(s, heroes)
                : key === "scenario-0" ? StrategicFlow.resultError(s, heroes) : "";
        if (error) strategyError = error;
        else s.round.checks[key] = el.checked;
      } else if (el.dataset.strategyHeroState) {
        const hero = heroes.find((h) => slugify(h.name) === el.dataset.strategyHeroState);
        const role = s.round.assignments[el.dataset.strategyHeroState];
        const error = hero && ["scenario", "idle"].includes(role)
          ? StrategicFlow.assignmentError(s, heroes, hero, role, el.value) : "";
        if (error) strategyError = error;
        else {
          s.heroStates[el.dataset.strategyHeroState] = el.value;
          delete s.round.checks["prepare-1"];
        }
      } else if (el.dataset.strategyAssignment) {
        const id = el.dataset.strategyAssignment;
        const hero = heroes.find((h) => slugify(h.name) === id);
        const error = hero ? StrategicFlow.assignmentError(s, heroes, hero, el.value) : "Unknown hero.";
        if (error) strategyError = error;
        else {
          const previous = s.round.assignments[id];
          if (el.value) s.round.assignments[id] = el.value;
          else delete s.round.assignments[id];
          const xpError = scenarioFor(s.round) ? changeScenario(s.round) : "";
          if (xpError) {
            if (previous) s.round.assignments[id] = previous;
            else delete s.round.assignments[id];
            strategyError = xpError;
          } else {
            if (!scenarioHeroes(s.round).some((item) => slugify(item.name) === id)) {
              delete s.round.knockedOut[id];
            }
            delete s.round.checks["event-1"];
            delete s.round.checks["prepare-1"];
            delete s.round.checks["scenario-0"];
          }
        }
      } else if (el.dataset.strategyKnockedOut) {
        if (el.value) s.round.knockedOut[el.dataset.strategyKnockedOut] = el.value;
        else delete s.round.knockedOut[el.dataset.strategyKnockedOut];
        delete s.round.checks["scenario-0"];
      } else return;
      refreshStrategy();
      return;
    }
    const field = el.dataset.field;
    if (!field) return;
    if (field === "xp") {
      update((s, hero) => { setHeroXp(s, hero, Math.max(0, toInt(el.value))); });
    } else if (field === "feat") {
      update((s) => { s.feats[`level_${el.dataset.level}`] = el.value; });
    } else if (field === "boost") {
      const hero = currentHero();
      if (!hero) return;
      if (el.value && boostUsedElsewhere(hero, stateFor(hero), el.dataset.slot, el.value)) {
        toast("Each attribute can be boosted only once.");
        rerenderSheet();
        return;
      }
      update((s) => {
        if (el.value) s.boosts[el.dataset.slot] = el.value;
        else delete s.boosts[el.dataset.slot];
      });
    } else if (field === "upgrade") {
      update((s) => {
        const list = new Set(s.upgrades[el.dataset.slot] || []);
        if (el.checked) list.add(el.value);
        else list.delete(el.value);
        s.upgrades[el.dataset.slot] = [...list];
      });
    }
  });

  let levelUpTouch = null;
  app.addEventListener("touchstart", (e) => {
    if (parseRoute().strategyTab !== "levelups" || e.touches.length !== 1 ||
      !e.target.closest(".levelup-panel") || e.target.closest("input, select, textarea, button, a, label")) {
      levelUpTouch = null;
      return;
    }
    levelUpTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  app.addEventListener("touchend", (e) => {
    if (!levelUpTouch || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - levelUpTouch.x;
    const dy = e.changedTouches[0].clientY - levelUpTouch.y;
    levelUpTouch = null;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) moveLevelUpHero(dx < 0 ? 1 : -1);
  }, { passive: true });
  app.addEventListener("touchcancel", () => { levelUpTouch = null; }, { passive: true });

  app.addEventListener("focusout", (event) => {
    if (event.target === lastInputTarget) lastInputTarget = null;
  });

  app.addEventListener("input", (e) => {
    if (campaign && "campaignSearch" in e.target.dataset) {
      campaignSearch = e.target.value;
      const results = document.getElementById("campaign-search-results");
      if (results) results.innerHTML = renderCampaignSearch(strategicState());
      const historyList = document.getElementById("campaign-history-list");
      if (historyList) historyList.hidden = Boolean(campaignSearch.trim());
      return;
    }
    if (campaign && (parseRoute().strategy || parseRoute().scenario)) {
      const el = e.target;
      if (el.dataset.strategyRound) {
        const round = strategicState().round;
        const previous = round[el.dataset.strategyRound];
        round[el.dataset.strategyRound] = el.value;
        if (el.dataset.strategyRound === "outcome" && scenarioFor(round)) {
          const error = changeScenario(round);
          if (error) {
            round.outcome = previous;
            el.value = previous;
            toast(error);
            return;
          }
        }
        if (["scenario", "outcome"].includes(el.dataset.strategyRound)) {
          delete round.checks["scenario-0"];
          const checkbox = app.querySelector('[data-strategy-check="scenario-0"]');
          if (checkbox) checkbox.checked = false;
        }
      }
      else if ("scenarioField" in el.dataset && el.dataset.scenarioField !== "other-party-xp" && el.validity.valid) {
        const round = strategicState().round;
        const sheet = currentScenarioSheet(round);
        sheet.fields = sheet.fields || {};
        sheet.fields[el.dataset.scenarioField] = el.value;
      }
      else if ("scenarioText" in el.dataset) {
        const sheet = currentScenarioSheet(strategicState().round);
        sheet.fields = sheet.fields || {};
        sheet.fields[el.dataset.scenarioText] = el.value;
      }
      else if (el.dataset.strategyField === "boardNotes") strategicState().boardNotes = el.value;
      else return;
      save(el);
      return;
    }
    if (e.target.dataset.field !== "notes") return;
    const hero = currentHero();
    if (!hero) return;
    stateFor(hero).notes = e.target.value;
    save(e.target);
  });

  app.addEventListener("submit", (e) => {
    if (e.target.classList.contains("new-campaign")) {
      e.preventDefault();
      const c = newCampaign(e.target.elements.name.value);
      db.campaigns.push(c);
      if (!save()) {
        db.campaigns.pop();
        return;
      }
      location.hash = `#/c/${c.id}`;
      campaign = c;
      openSetup(c);
      return;
    }
    const form = e.target.closest(".custom-form");
    if (!form) return;
    e.preventDefault();
    const value = toInt(form.elements.value.value, NaN);
    if (!Number.isFinite(value) || value === 0) return;
    const label = form.elements.label.value.trim() || "Custom";
    update((s) => {
      s.custom[form.dataset.stat] = s.custom[form.dataset.stat] || [];
      s.custom[form.dataset.stat].push({ label, value });
    });
  });

  // ---------- campaigns & menu ----------

  function openSetup(c) {
    setupCampaignId = c.id;
    setupForm.reset();
    document.getElementById("setup-error").textContent = "";
    document.getElementById("setup-heroes").innerHTML = heroes.map((hero) =>
      `<label class="strategy-check"><input type="checkbox" name="party" value="${esc(slugify(hero.name))}"><span>${esc(hero.name)} <span class="muted small">${esc(hero.archetype)}</span></span></label>`).join("");
    setupDialog.showModal();
  }

  document.getElementById("setup-skip").addEventListener("click", () => setupDialog.close());
  setupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const opening = Number(setupForm.elements.opening.value);
    const board = newStrategicState();
    board.openingCompleted = opening;
    board.turn = opening;
    if (opening === 2) board.phase = "ready";
    else {
      const selected = scenarios.find((item) => item.plot === opening + 1);
      if (!selected) {
        document.getElementById("setup-error").textContent = "The opening scenario could not be found.";
        return;
      }
      board.round.scenarioId = selected.id;
      board.round.scenario = selected.title;
      if (opening === 1) board.scenarioAvailability = { overrides: { [selected.id]: "available" } };
    }
    for (const key of ["clock", "morale", "gold", "supplies"]) {
      const value = setupForm.elements[key].value;
      if (value !== "" && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) {
        document.getElementById("setup-error").textContent = "Enter non-negative whole numbers for resources.";
        return;
      }
      board.resources[key] = value === "" ? null : Number(value);
    }
    const selectedIds = [...document.getElementById("setup-heroes").querySelectorAll('input[name="party"]:checked')].map((input) => input.value);
    for (const id of selectedIds) {
      const hero = heroes.find((item) => slugify(item.name) === id);
      if (!hero) {
        document.getElementById("setup-error").textContent = "Choose valid heroes for the party.";
        return;
      }
      const error = StrategicFlow.assignmentError(board, heroes, hero, "scenario");
      if (error) {
        document.getElementById("setup-error").textContent = error;
        return;
      }
      board.round.assignments[id] = "scenario";
    }
    const target = findCampaign(setupCampaignId);
    if (!target) {
      document.getElementById("setup-error").textContent = "The campaign is no longer available.";
      return;
    }
    const previousCampaign = campaign;
    const previousBoard = target.strategic;
    const previousUndo = target.undo;
    campaign = target;
    target.strategic = board;
    if (!save()) {
      if (previousBoard === undefined) delete target.strategic;
      else target.strategic = previousBoard;
      if (previousUndo === undefined) delete target.undo;
      else target.undo = previousUndo;
      campaign = previousCampaign;
      document.getElementById("setup-error").textContent = "Could not save setup. Try again when storage is available.";
      return;
    }
    setupDialog.close();
    location.hash = `#/c/${campaign.id}/strategy/phase`;
  });

  function renameCampaign(c) {
    if (!c) return;
    askAction({ title: "Rename campaign", message: "Enter a new campaign name.", confirmLabel: "Save name", value: c.name }, (name) => {
      c.name = name.trim().slice(0, 60);
      save();
      route();
    });
  }

  function deleteCampaign(c) {
    if (!c) return;
    askAction({ title: `Delete "${c.name}"?`, message: "The campaign and all its progress will be permanently deleted. This cannot be undone.", confirmLabel: "Delete campaign" }, () => {
      db.campaigns = db.campaigns.filter((x) => x !== c);
      if (campaign === c) campaign = null;
      save();
      toast(`"${c.name}" deleted.`);
      if (location.hash === "#/" || !location.hash) route();
      else location.hash = "#/";
    });
  }

  function exportCampaign(c) {
    if (!c) return;
    const data = { app: "blood-throne-tracker", version: 2, name: c.name, heroes: c.heroes, strategic: c.strategic };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blood-throne-${slugify(c.name) || "campaign"}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderMenu() {
    const items = campaign
      ? [
        ["switch", "Switch campaign"],
        ...(campaign.undo ? [["undo-last", "Undo last campaign change"]] : []),
        ["export", "Export this campaign"],
        ["import", "Import campaign"],
        ["rename", "Rename campaign"],
        ["reset-all", "Reset all heroes", "danger"],
        ["delete", "Delete campaign", "danger"],
      ]
      : [["import", "Import campaign"]];
    items.push(["contrast", document.documentElement && document.documentElement.dataset.contrast === "high"
      ? "Use standard contrast" : "Use high contrast"]);
    menu.innerHTML = items.map(([action, label, cls]) =>
      `<button type="button" data-action="${action}" class="${cls || ""}">${label}</button>`).join("");
  }

  function closeMenu() {
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
  }

  function openFeedback(isBug) {
    closeMenu();
    feedbackType = isBug ? "Bug" : "Change request";
    const heading = document.getElementById("feedback-heading");
    heading.textContent = isBug ? "Report a bug" : "Request a change";
    feedbackDescription.placeholder = isBug
      ? "What happened? Include steps to reproduce and what you expected."
      : "What would you like to change, and why?";
    feedbackDialog.showModal();
    heading.focus();
  }

  document.getElementById("report-bug").addEventListener("click", () => openFeedback(true));
  document.getElementById("request-change").addEventListener("click", () => openFeedback(false));
  document.getElementById("feedback-cancel").addEventListener("click", () => feedbackDialog.close());
  document.getElementById("feedback-form").addEventListener("submit", (e) => {
    const title = feedbackTitle.value.trim();
    const description = feedbackDescription.value.trim();
    if (!title || !description) {
      e.preventDefault();
      const field = title ? feedbackDescription : feedbackTitle;
      field.setCustomValidity("Please enter more than whitespace.");
      field.reportValidity();
      field.setCustomValidity("");
      return;
    }
    document.getElementById("feedback-issue-title").value = `[${feedbackType}] ${title}`;
  });

  menuBtn.addEventListener("click", () => {
    menu.hidden = !menu.hidden;
    menuBtn.setAttribute("aria-expanded", String(!menu.hidden));
  });

  backBtn.addEventListener("click", () => {
    const current = parseRoute();
    location.hash = current.scenario ? `#/c/${campaign.id}/strategy`
      : current.heroSlug && scenarioReturn && scenarioReturn.campaignId === campaign.id &&
        scenarioReturn.heroSlug === current.heroSlug ? `#/c/${campaign.id}/scenario`
        : (currentHero() || current.strategy) ? `#/c/${campaign.id}` : "#/";
  });

  menu.addEventListener("click", (e) => {
    const action = e.target.dataset && e.target.dataset.action;
    if (!action) return;
    closeMenu();
    if (action === "switch") {
      location.hash = "#/";
    } else if (action === "undo-last") {
      undoLastChange();
    } else if (action === "contrast") {
      const high = document.documentElement.dataset.contrast !== "high";
      document.documentElement.dataset.contrast = high ? "high" : "standard";
      try {
        localStorage.setItem("bloodthrone-contrast", high ? "high" : "standard");
      } catch (error) {
        toast("Could not save contrast preference.");
      }
      renderMenu();
    } else if (action === "import") {
      importInput.click();
    } else if (action === "export") {
      exportCampaign(campaign);
    } else if (action === "rename") {
      renameCampaign(campaign);
    } else if (action === "delete") {
      deleteCampaign(campaign);
    } else if (action === "reset-all") {
      if (campaign.strategic && hasScenarioAwards(campaign.strategic.round)) {
        toast("Remove current scenario XP awards before resetting heroes.");
        return;
      }
      askAction({ title: "Reset all heroes?", message: `All hero progress in "${campaign.name}" will be reset.`, confirmLabel: "Reset heroes" }, () => {
        campaign.heroes = {};
        save();
        route();
        toast("All heroes reset.");
      });
    }
  });

  const importInput = document.getElementById("import-file");
  importInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !parsed.heroes || typeof parsed.heroes !== "object") throw new Error("bad file");
        const fallback = file.name.replace(/\.json$/i, "");
        const c = newCampaign(parsed.name || fallback, parsed.heroes);
        if (parsed.strategic) c.strategic = parsed.strategic;
        db.campaigns.push(c);
        save();
        toast(`Imported "${c.name}".`);
        location.hash = `#/c/${c.id}`;
      } catch (err) {
        toast("That file is not a valid campaign export.");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  window.addEventListener("hashchange", () => {
    const next = parseRoute();
    if (previousRoute && previousRoute.scenario && campaign && campaign.strategic) {
      rememberScenarioDetails(campaign.strategic.round);
      const view = scenarioView(campaign.strategic.round);
      view.scroll = window.scrollY;
      scenarioReturn = next.heroSlug && next.campaignId === campaign.id
        ? { campaignId: campaign.id, heroSlug: next.heroSlug, key: scenarioKey(campaign.strategic.round) } : null;
    } else if (next.heroSlug && (!previousRoute || previousRoute.heroSlug !== next.heroSlug)) {
      scenarioReturn = null;
    }
    const restore = next.scenario && previousRoute && previousRoute.heroSlug && scenarioReturn &&
      next.campaignId === scenarioReturn.campaignId && campaign && campaign.strategic &&
      scenarioKey(campaign.strategic.round) === scenarioReturn.key;
    route();
    window.scrollTo(0, restore ? scenarioView(campaign.strategic.round).scroll : 0);
    if (pendingTabFocus) {
      const arrow = app.querySelector(`[data-tab-direction="${pendingTabFocus}"]`);
      if (arrow) {
        arrow.focus({ preventScroll: true });
        pendingTabFocus = "";
      }
    }
    previousRoute = next;
  });

  // ---------- boot ----------

  Promise.all([
    fetch("heroes.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("sheet-data.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    fetch("scenarios.json?v=3").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
  ]).then(([heroData, extra, scenarioData]) => {
    heroes = heroData.heroes || [];
    leveling = heroData.leveling_guide || {};
    sheetData = extra || {};
    scenarios = scenarioData;
    load();
    rememberCampaigns();
    if (document.documentElement) {
      try {
        document.documentElement.dataset.contrast = localStorage.getItem("bloodthrone-contrast") === "high" ? "high" : "standard";
      } catch (error) {
        toast("Could not load contrast preference.");
      }
    }
    route();
    previousRoute = parseRoute();
  }).catch(() => {
    app.innerHTML = '<p class="error">Could not load the app data. If you opened the file directly, serve the folder over HTTP (e.g. <code>python -m http.server</code>).</p>';
  });
})();
