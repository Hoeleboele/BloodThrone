"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { validHeroDetails } = require("../shared-session.js");

function joinApp(storage = new Map()) {
  const app = { innerHTML: "", listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  const status = { textContent: "" };
  let handlers;
  let connectionClosed = false;
  const context = {
    document: { getElementById(id) { return id === "join-app" ? app : status; } },
    sessionStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); },
      removeItem(key) { storage.delete(key); },
    },
    SharedSession: { validHeroDetails, async join(code, callbacks) {
      handlers = callbacks;
      return { select() {}, close() { connectionClosed = true; } };
    } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "join.js"), "utf8"), context);
  return {
    app, status, storage,
    async join() {
      await app.listeners.submit({ preventDefault() {}, target: { id: "join-form", elements: { code: { value: "1234" } } } });
      return handlers;
    },
    leave() { app.listeners.click({ target: { closest() { return {}; } } }); },
    get connectionClosed() { return connectionClosed; },
  };
}

const heroes = [
  { id: "hero", name: "Hero", level: 2, stats: [], abilities: [
    { kind: "feat", name: "Quick <step>", text: "Move & dodge.", label: "", details: [] },
    { kind: "feat", name: "Unknown", text: "", label: "", details: [] },
    { kind: "upgrade", name: "Shield", text: "", label: "Off Hand", details: [{ name: "Spikes", text: "Deal <1> damage." }] },
  ] },
  { id: "other", name: "Other", level: 1, stats: [], abilities: [] },
];

test("joined hero cards show escaped ability text, upgrade rules, and empty states", async () => {
  const ui = joinApp();
  const handlers = await ui.join();
  handlers.heroes(heroes);
  assert.match(ui.app.innerHTML, /<summary>Abilities and upgrades<\/summary>/);
  assert.match(ui.app.innerHTML, /Quick &lt;step&gt;<\/strong>: Move &amp; dodge\./);
  assert.match(ui.app.innerHTML, /rules text not available in tracker/);
  assert.match(ui.app.innerHTML, /Off Hand upgrade/);
  assert.match(ui.app.innerHTML, /Spikes: Deal &lt;1&gt; damage\./);
  assert.match(ui.app.innerHTML, /No additional abilities or upgrades to show/);
});

test("players keep their selected heroes after disconnection and reload until leaving", async () => {
  const ui = joinApp();
  const handlers = await ui.join();
  handlers.heroes(heroes);
  const cards = ui.app.innerHTML;
  handlers.ended("The host ended the session.");
  assert.equal(ui.app.innerHTML, cards);
  assert.match(ui.status.textContent, /remain available until you leave/);

  const restored = joinApp(ui.storage);
  assert.match(restored.app.innerHTML, /Quick &lt;step&gt;/);
  assert.match(restored.status.textContent, /not connected to the host/);
  restored.leave();
  assert.match(restored.app.innerHTML, /You left the session/);
  assert.equal(restored.storage.size, 0);
  assert.doesNotMatch(joinApp(ui.storage).app.innerHTML, /Quick &lt;step&gt;/);
});

test("leaving an active session clears the saved view and closes the connection", async () => {
  const ui = joinApp();
  const handlers = await ui.join();
  handlers.heroes(heroes);
  ui.leave();
  assert.equal(ui.connectionClosed, true);
  assert.equal(ui.storage.size, 0);
});

test("a session ending before hero selection still shows the ended screen", async () => {
  const ui = joinApp();
  const handlers = await ui.join();
  handlers.ended("The host ended the session.");
  assert.match(ui.app.innerHTML, /Session ended/);
  assert.equal(ui.storage.size, 0);
});

test("an invalid saved snapshot is reported instead of being displayed", () => {
  const ui = joinApp(new Map([["bloodthrone-player-snapshot-v1", JSON.stringify([{ name: "Invalid" }])]]));
  assert.match(ui.status.textContent, /Could not restore/);
  assert.doesNotMatch(ui.app.innerHTML, /Invalid/);
});

test("storage failure is reported while the selected cards remain available", async () => {
  const storage = { get() { return null; }, set() { throw new Error("Storage blocked"); } };
  const ui = joinApp(storage);
  const handlers = await ui.join();
  handlers.heroes(heroes);
  assert.match(ui.status.textContent, /cannot be restored/);
  handlers.ended("Connection lost.");
  assert.match(ui.app.innerHTML, /Quick &lt;step&gt;/);
  assert.match(ui.status.textContent, /cannot be restored/);
  ui.leave();
  assert.match(ui.app.innerHTML, /You left the session/);
});
