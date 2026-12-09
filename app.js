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

  let heroes = [];
  let sheetData = {};
  let leveling = {};
  let db = { version: 2, campaigns: [] };
  let campaign = null;

  const app = document.getElementById("app");
  const titleEl = document.getElementById("title");
  const backBtn = document.getElementById("back");
  const menuBtn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu");
  const toastEl = document.getElementById("toast");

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

  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { toastEl.hidden = true; }, 2200);
  }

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

  function findCampaign(id) {
    return db.campaigns.find((c) => c.id === id) || null;
  }

  function save() {
    if (campaign) campaign.updated = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (err) {
      toast("Could not save – storage is unavailable.");
    }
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

    const list = [...db.campaigns].sort((a, b) => b.updated - a.updated).map((c) => `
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
      <section class="card start">
        <h2>New campaign</h2>
        <form class="new-campaign">
          <input name="name" type="text" maxlength="60" placeholder="Campaign name" aria-label="Campaign name">
          <button class="btn accent" type="submit">Start</button>
        </form>
        <p class="muted small">Every new campaign starts with all heroes fresh at level 1.</p>
      </section>
      <h2 class="section-title">${db.campaigns.length ? "Continue a campaign" : "No campaigns yet"}</h2>
      ${list ? `<ul class="hero-list">${list}</ul>` : ""}`;
  }

  // ---------- rendering: hero list ----------

  function renderList() {
    titleEl.textContent = campaign.name;
    backBtn.hidden = false;
    backBtn.setAttribute("aria-label", "Back to campaigns");
    document.title = `${campaign.name} – Blood Throne`;

    const cards = heroes.map((hero) => {
      const state = stateFor(hero);
      const c = compute(hero, state);
      const pct = Math.round((c.currentHp / c.maxHp) * 100);
      const pending = pendingChoices(hero, state);
      const ready = xpLevel(state.xp) > state.level;
      return `
        <li>
          <a class="hero-card" href="#/c/${esc(campaign.id)}/hero/${slugify(hero.name)}">
            <div class="hero-card-head">
              <span class="hero-name">${esc(hero.name)}</span>
              <span class="badge">Lv ${state.level}</span>
            </div>
            <div class="hero-meta">${esc(hero.class)} · ${esc(hero.heritage)} · ${esc(hero.archetype)}</div>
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

    app.innerHTML = `<ul class="hero-list">${cards}</ul>`;
  }

  // ---------- rendering: hero sheet ----------

  function renderSheet(hero) {
    const state = stateFor(hero);
    const c = compute(hero, state);
    const slug = slugify(hero.name);
    titleEl.textContent = hero.name;
    document.title = `${hero.name} – ${campaign.name}`;
    backBtn.hidden = false;
    backBtn.setAttribute("aria-label", `Back to ${campaign.name}`);

    app.innerHTML = `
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
        </div>
        ${notes}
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

  function renderAttributes(hero, state, c) {
    const tiles = ATTRIBUTES.map(([key, label]) => {
      const a = c.attributes[key];
      return `
        <div class="attr">
          <span class="attr-name">${label}</span>
          <span class="attr-val ${a.boost ? "changed" : ""}" ${a.boost ? `title="Boosted from ${a.base}"` : ""}>${a.total}</span>
        </div>`;
    }).join("");

    const slots = boostSlots(hero).map((slot) => {
      const locked = slot.level > state.level;
      const options = ATTRIBUTES.map(([key, label]) => {
        const linked = ATTRIBUTE_STATS[key].map((s) => STAT_LABEL[s]).join(", ");
        return `<option value="${key}" ${state.boosts[slot.key] === key ? "selected" : ""}>${label}${linked ? ` (${linked})` : ""}</option>`;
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
        <p class="muted small">A boost raises the attribute by 1, and every stat it feeds goes up with it. A higher HP Gained counts for every odd level already reached.</p>
        <div class="boosts">${slots}</div>
      </section>`;
  }

  function renderFeats(hero, state) {
    const level1 = hero.level_1_feats.map((f) => {
      const { name, detail } = splitFeat(f);
      return `<li class="feat chosen"><strong>${esc(name)}</strong>${detail ? `<span>${esc(detail)}</span>` : ""}</li>`;
    }).join("");

    const groups = [];
    for (let lvl = 2; lvl <= MAX_LEVEL; lvl += 1) {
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
        <div class="feat-group">
          <div class="legend">Level 1 – Pre-selected</div>
          <ul class="feat-options static">${level1}</ul>
        </div>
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
    const m = /^#\/c\/([a-z0-9]+)(?:\/hero\/([a-z0-9-]+))?/.exec(location.hash);
    return m ? { campaignId: m[1], heroSlug: m[2] || null } : { campaignId: null, heroSlug: null };
  }

  function currentHero() {
    const { heroSlug } = parseRoute();
    return campaign && heroSlug ? heroes.find((h) => slugify(h.name) === heroSlug) : null;
  }

  function route() {
    closeMenu();
    const { campaignId } = parseRoute();
    campaign = campaignId ? findCampaign(campaignId) : null;
    if (campaignId && !campaign) {
      location.replace("#/");
      return;
    }
    renderMenu();
    if (!campaign) return renderStart();
    const hero = currentHero();
    if (hero) renderSheet(hero);
    else renderList();
  }

  function rerenderSheet() {
    const hero = currentHero();
    if (!hero) return;
    const y = window.scrollY;
    const open = [...app.querySelectorAll("details[open] .custom-form")].map((f) => f.dataset.stat);
    renderSheet(hero);
    open.forEach((stat) => {
      const form = app.querySelector(`.custom-form[data-stat="${stat}"]`);
      if (form) form.closest("details").open = true;
    });
    window.scrollTo(0, y);
  }

  // ---------- events ----------

  function update(mutator) {
    const hero = currentHero();
    if (!hero) return;
    mutator(stateFor(hero), hero);
    save();
    rerenderSheet();
  }

  app.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    switch (action) {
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
        update((s) => { s.xp = Math.max(0, s.xp + toInt(btn.dataset.delta)); });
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
        if (hero && confirm(`Reset all progress for ${hero.name}?`)) {
          campaign.heroes[slugify(hero.name)] = defaultState(hero);
          save();
          rerenderSheet();
          toast(`${hero.name} reset.`);
        }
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
    const field = el.dataset.field;
    if (!field) return;
    if (field === "xp") {
      update((s) => { s.xp = Math.max(0, toInt(el.value)); });
    } else if (field === "feat") {
      update((s) => { s.feats[`level_${el.dataset.level}`] = el.value; });
    } else if (field === "boost") {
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

  app.addEventListener("input", (e) => {
    if (e.target.dataset.field !== "notes") return;
    const hero = currentHero();
    if (!hero) return;
    stateFor(hero).notes = e.target.value;
    save();
  });

  app.addEventListener("submit", (e) => {
    if (e.target.classList.contains("new-campaign")) {
      e.preventDefault();
      const c = newCampaign(e.target.elements.name.value);
      db.campaigns.push(c);
      save();
      location.hash = `#/c/${c.id}`;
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

  function renameCampaign(c) {
    if (!c) return;
    const name = prompt("Campaign name", c.name);
    if (name === null || !name.trim()) return;
    c.name = name.trim().slice(0, 60);
    save();
    route();
  }

  function deleteCampaign(c) {
    if (!c || !confirm(`Delete the campaign "${c.name}" and all its progress? This cannot be undone.`)) return;
    db.campaigns = db.campaigns.filter((x) => x !== c);
    save();
    toast(`"${c.name}" deleted.`);
    if (location.hash === "#/" || !location.hash) route();
    else location.hash = "#/";
  }

  function exportCampaign(c) {
    if (!c) return;
    const data = { app: "blood-throne-tracker", version: 2, name: c.name, heroes: c.heroes };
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
        ["export", "Export this campaign"],
        ["import", "Import campaign"],
        ["rename", "Rename campaign"],
        ["reset-all", "Reset all heroes", "danger"],
        ["delete", "Delete campaign", "danger"],
      ]
      : [["import", "Import campaign"]];
    menu.innerHTML = items.map(([action, label, cls]) =>
      `<button type="button" data-action="${action}" class="${cls || ""}">${label}</button>`).join("");
  }

  function closeMenu() {
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
  }

  menuBtn.addEventListener("click", () => {
    menu.hidden = !menu.hidden;
    menuBtn.setAttribute("aria-expanded", String(!menu.hidden));
  });

  backBtn.addEventListener("click", () => {
    location.hash = currentHero() ? `#/c/${campaign.id}` : "#/";
  });

  menu.addEventListener("click", (e) => {
    const action = e.target.dataset && e.target.dataset.action;
    if (!action) return;
    closeMenu();
    if (action === "switch") {
      location.hash = "#/";
    } else if (action === "import") {
      importInput.click();
    } else if (action === "export") {
      exportCampaign(campaign);
    } else if (action === "rename") {
      renameCampaign(campaign);
    } else if (action === "delete") {
      deleteCampaign(campaign);
    } else if (action === "reset-all") {
      if (confirm(`Reset ALL heroes in "${campaign.name}"? This cannot be undone.`)) {
        campaign.heroes = {};
        save();
        route();
        toast("All heroes reset.");
      }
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
    route();
    window.scrollTo(0, 0);
  });

  // ---------- boot ----------

  Promise.all([
    fetch("heroes.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("sheet-data.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]).then(([heroData, extra]) => {
    heroes = heroData.heroes || [];
    leveling = heroData.leveling_guide || {};
    sheetData = extra || {};
    load();
    route();
  }).catch(() => {
    app.innerHTML = '<p class="error">Could not load heroes.json. If you opened the file directly, serve the folder over HTTP (e.g. <code>python -m http.server</code>).</p>';
  });
})();
