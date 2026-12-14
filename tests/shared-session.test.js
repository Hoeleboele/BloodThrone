"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
if (!globalThis.crypto) globalThis.crypto = require("node:crypto").webcrypto;
const sessions = require("../shared-session.js");

const peers = new Map();
let nextId = 0;
class Connection extends EventEmitter {
  constructor() { super(); this.closed = false; }
  send(message) {
    if (!this.closed) setImmediate(() => { if (!this.remote.closed) this.remote.emit("data", message); });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
    if (!this.remote.closed) {
      this.remote.closed = true;
      this.remote.emit("close");
    }
  }
}
class FakePeer extends EventEmitter {
  constructor(id) {
    super();
    this.id = typeof id === "string" ? id : `player-${++nextId}`;
    this.connections = [];
    setImmediate(() => {
      if (peers.has(this.id)) return this.emit("error", Object.assign(new Error("ID taken"), { type: "unavailable-id" }));
      peers.set(this.id, this);
      this.emit("open", this.id);
    });
  }
  connect(id) {
    const local = new Connection();
    const remote = new Connection();
    local.remote = remote;
    remote.remote = local;
    this.connections.push(local);
    setImmediate(() => {
      const host = peers.get(id);
      if (!host) return this.emit("error", Object.assign(new Error("Missing host"), { type: "peer-unavailable" }));
      host.connections.push(remote);
      host.emit("connection", remote);
      remote.emit("open");
      local.emit("open");
    });
    return local;
  }
  destroy() {
    if (peers.get(this.id) === this) peers.delete(this.id);
    for (const connection of this.connections) connection.close();
    this.emit("close");
  }
}

function playerEvents() {
  let roster, heroes, ended;
  const result = {
    roster: new Promise((resolve) => { roster = resolve; }),
    heroes: new Promise((resolve) => { heroes = resolve; }),
    ended: new Promise((resolve) => { ended = resolve; }),
  };
  result.handlers = { roster, heroes, ended, error: (message) => { throw new Error(message); } };
  return result;
}

test("peer session limits players and selections, shares a snapshot, and closes", async () => {
  const snapshot = { heroes: Array.from({ length: 5 }, (_, i) => ({
    id: `hero-${i}`, name: `Hero ${i}`, level: 1,
    stats: [{ label: "Accuracy", value: String(i), changed: false, description: "" }],
    abilities: [{ kind: "feat", name: "Quick", text: "Move quickly.", label: "", details: [] }],
  })) };
  const host = await sessions.host(snapshot, (message) => { throw new Error(message); }, { PeerClass: FakePeer });
  assert.match(host.code, /^\d{4}$/);
  snapshot.heroes[0].stats[0].value = "99";
  snapshot.heroes[0].abilities[0].text = "Changed.";
  const events1 = playerEvents();
  const first = await sessions.join(host.code, events1.handlers, { PeerClass: FakePeer });
  const roster = await events1.roster;
  assert.equal(roster.length, 5);
  assert.equal(roster[0].stats, undefined);
  const hostPeer = [...peers.values()].find((peer) => peer.id.startsWith("bloodthrone-v1-"));
  const rawPlayer = hostPeer.connections[0].remote;
  const rejected = new Promise((resolve) => rawPlayer.once("data", resolve));
  rawPlayer.send({ type: "select", heroes: roster.map((hero) => hero.id) });
  assert.equal((await rejected).type, "error");
  assert.throws(() => first.select(roster.map((hero) => hero.id)), /one and four/);
  assert.throws(() => first.select(["hero-0", "hero-0"]), /one and four/);
  first.select(["hero-0", "hero-1", "hero-2", "hero-3"]);
  const chosen = await events1.heroes;
  assert.equal(chosen.length, 4);
  assert.equal(chosen[0].stats[0].value, "0");
  assert.equal(chosen[0].abilities[0].text, "Move quickly.");
  const events2 = playerEvents();
  const second = await sessions.join(host.code, events2.handlers, { PeerClass: FakePeer });
  await events2.roster;
  const events3 = playerEvents();
  await sessions.join(host.code, events3.handlers, { PeerClass: FakePeer });
  assert.match(await events3.ended, /two players/);
  second.close();
  const events4 = playerEvents();
  const replacement = await sessions.join(host.code, events4.handlers, { PeerClass: FakePeer });
  await events4.roster;
  host.close();
  assert.match(await events1.ended, /ended|lost/);
  assert.match(await events4.ended, /ended|lost/);
  first.close();
  replacement.close();
});

test("joining a missing session reports the error and releases the peer", async () => {
  const events = playerEvents();
  await sessions.join("0000", events.handlers, { PeerClass: FakePeer });
  assert.match(await events.ended, /not found or closed/);
  assert.equal(peers.size, 0);
});

test("joining rejects a host snapshot without valid ability details", async () => {
  const host = await sessions.host({ heroes: [{
    id: "hero", name: "Hero", level: 1, stats: [], abilities: [{ kind: "feat", name: "Bad" }],
  }] }, (message) => { throw new Error(message); }, { PeerClass: FakePeer });
  const events = playerEvents();
  const player = await sessions.join(host.code, events.handlers, { PeerClass: FakePeer });
  await events.roster;
  player.select(["hero"]);
  assert.match(await events.ended, /invalid hero details/);
  host.close();
});
