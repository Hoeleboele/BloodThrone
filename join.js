(() => {
  "use strict";
  const app = document.getElementById("join-app");
  const status = document.getElementById("join-status");
  const snapshotKey = "bloodthrone-player-snapshot-v1";
  let session = null;
  let connecting = false;
  let starting = false;
  let selectedHeroes = null;
  let snapshotSaved = false;
  let storageWarning = "";
  const esc = (value) => String(value).replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

  function renderSelection(heroes) {
    connecting = false;
    status.textContent = "";
    app.innerHTML = `<section class="card">
      <h2>Choose your heroes</h2>
      <p>Choose one to four heroes, then start. Your choices are fixed for this session.</p>
      <form id="select-form">
        <div class="session-choices">${heroes.map((hero) => `<label>
          <input type="checkbox" name="hero" value="${esc(hero.id)}">
          ${esc(hero.name)} <span class="muted">Level ${esc(hero.level)}</span>
        </label>`).join("")}</div>
        <button class="btn accent" type="submit">Start</button>
      </form>
      <button class="link danger" type="button" data-leave>Leave session</button>
    </section>`;
  }

  function renderHeroes(heroes, restored = false) {
    selectedHeroes = heroes;
    starting = false;
    if (!restored) {
      try {
        sessionStorage.setItem(snapshotKey, JSON.stringify(heroes));
        snapshotSaved = true;
        storageWarning = "";
      } catch (error) {
        storageWarning = "This view cannot be restored after a reload; keep this tab open.";
      }
    }
    status.textContent = restored ? "Saved view restored. It is not connected to the host." : storageWarning;
    app.innerHTML = `<section class="card">
      <h2>Your heroes</h2>
      <p class="muted small">Stats and abilities are a snapshot from when the host started the session. ★ Differs from the level-1 sheet or is an additional bonus.</p>
      <div class="table-party">${heroes.map((hero) => `<article class="table-hero">
        <h3>${esc(hero.name)}</h3><p class="muted small">Level ${esc(hero.level)}</p>
        <dl class="scenario-stat-grid">${hero.stats.map((stat) => `<div><dt>${esc(stat.label)}</dt><dd${stat.changed ? ' class="changed"' : ""}>${esc(stat.value)}${stat.changed
          ? `<span aria-hidden="true"> ★</span><span class="sr-only"> (${esc(stat.description)})</span>` : ""}</dd></div>`).join("")}</dl>
        <details data-scenario-detail="abilities">
          <summary>Abilities and upgrades</summary>
          ${hero.abilities.length ? `<ul>${hero.abilities.map((ability) => `<li><strong>${esc(ability.name)}</strong>${ability.kind === "upgrade"
            ? ` <span class="muted">(${esc(ability.label)} upgrade)</span>${ability.details.map((entry) => `<div>${esc(entry.name)}: ${esc(entry.text)}</div>`).join("")}`
            : ability.text ? `: ${esc(ability.text)}` : ' <span class="muted">(rules text not available in tracker)</span>'}</li>`).join("")}</ul>`
            : '<p class="muted small">No additional abilities or upgrades to show.</p>'}
        </details>
      </article>`).join("")}</div>
      <button class="link danger" type="button" data-leave>Leave session</button>
    </section>`;
  }

  function closed(message) {
    session = null;
    connecting = false;
    starting = false;
    status.textContent = "";
    app.innerHTML = `<section class="card"><h2>Session ended</h2>
      <p>${esc(message)}</p><a class="btn" href="join.html">Join another session</a></section>`;
  }

  function sessionEnded(message) {
    if (!selectedHeroes) return closed(message);
    session = null;
    connecting = false;
    starting = false;
    status.textContent = `${message} Your selected heroes remain available until you leave.${storageWarning ? ` ${storageWarning}` : ""}`;
  }

  app.addEventListener("change", (event) => {
    if (event.target.name !== "hero") return;
    if (app.querySelectorAll('input[name="hero"]:checked').length > 4) {
      event.target.checked = false;
      status.textContent = "Choose no more than four heroes.";
    } else status.textContent = "";
  });

  app.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (event.target.id === "join-form") {
      if (connecting || session) return;
      const code = event.target.elements.code.value.trim();
      if (!/^\d{4}$/.test(code)) {
        status.textContent = "Enter a four-digit code.";
        return;
      }
      connecting = true;
      status.textContent = "Connecting to the host…";
      try {
        session = await SharedSession.join(code, {
          roster: renderSelection,
          heroes: renderHeroes,
          error: (message) => { starting = false; status.textContent = message; },
          ended: sessionEnded,
        });
      } catch (error) {
        connecting = false;
        status.textContent = `Could not connect: ${error.message}`;
      }
    } else if (event.target.id === "select-form" && session && !starting) {
      const heroes = [...app.querySelectorAll('input[name="hero"]:checked')].map((input) => input.value);
      if (heroes.length < 1 || heroes.length > 4) {
        status.textContent = "Choose between one and four heroes.";
        return;
      }
      try {
        session.select(heroes);
        starting = true;
        status.textContent = "Starting…";
      } catch (error) {
        status.textContent = error.message;
      }
    }
  });

  app.addEventListener("click", (event) => {
    if (!event.target.closest("[data-leave]") || (!session && !selectedHeroes)) return;
    if (snapshotSaved) {
      try {
        sessionStorage.removeItem(snapshotKey);
      } catch (error) {
        status.textContent = "Could not remove the saved hero view. Try leaving again.";
        return;
      }
    }
    if (session) session.close();
    selectedHeroes = null;
    snapshotSaved = false;
    storageWarning = "";
    closed("You left the session.");
  });

  try {
    const saved = sessionStorage.getItem(snapshotKey);
    if (saved) {
      const heroes = JSON.parse(saved);
      if (!SharedSession.validHeroDetails(heroes)) throw new Error("Invalid saved hero view.");
      snapshotSaved = true;
      renderHeroes(heroes, true);
    }
  } catch (error) {
    status.textContent = "Could not restore a saved hero view in this browser.";
  }
})();
