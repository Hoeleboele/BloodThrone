((root) => {
  "use strict";

  const LIBRARY = "https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js";
  const INTEGRITY = "sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu";
  const CONNECT_TIMEOUT = 25000;
  const HEARTBEAT = 5000;
  const LOST_TIMEOUT = 30000;
  let library;

  function loadPeer() {
    if (root.Peer) return Promise.resolve(root.Peer);
    if (!library) {
      library = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = LIBRARY;
        script.integrity = INTEGRITY;
        script.crossOrigin = "anonymous";
        script.onload = () => root.Peer ? resolve(root.Peer) : reject(new Error("PeerJS did not load."));
        script.onerror = () => reject(new Error("Could not load the connection library. Check your internet connection."));
        document.head.appendChild(script);
      }).catch((error) => { library = null; throw error; });
    }
    return library;
  }

  async function peerId(code) {
    const bytes = new TextEncoder().encode(`blood-throne-session-v1:${code}`);
    const digest = await root.crypto.subtle.digest("SHA-256", bytes);
    return `bloodthrone-v1-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  }

  function randomCode() {
    const values = new Uint16Array(1);
    do { root.crypto.getRandomValues(values); } while (values[0] >= 60000);
    return String(values[0] % 10000).padStart(4, "0");
  }

  function validHeroDetails(heroes) {
    return Array.isArray(heroes) && heroes.length >= 1 && heroes.length <= 4 &&
      heroes.every((hero) => hero && typeof hero.id === "string" && hero.id.length <= 80 &&
        typeof hero.name === "string" && hero.name.length <= 100 && Number.isInteger(hero.level) &&
        Array.isArray(hero.stats) && hero.stats.length <= 30 &&
        hero.stats.every((stat) => stat && typeof stat.label === "string" && stat.label.length <= 100 &&
          typeof stat.value === "string" && stat.value.length <= 30 && typeof stat.changed === "boolean" &&
          typeof stat.description === "string" && stat.description.length <= 100) &&
        Array.isArray(hero.abilities) && hero.abilities.length <= 80 &&
        hero.abilities.every((ability) => ability && ["feat", "upgrade"].includes(ability.kind) &&
          typeof ability.name === "string" && ability.name.length <= 500 &&
          typeof ability.text === "string" && ability.text.length <= 4000 &&
          typeof ability.label === "string" && ability.label.length <= 100 &&
          Array.isArray(ability.details) && ability.details.length <= 10 &&
          ability.details.every((detail) => detail && typeof detail.name === "string" && detail.name.length <= 100 &&
            typeof detail.text === "string" && detail.text.length <= 4000))) &&
      new Set(heroes.map((hero) => hero.id)).size === heroes.length;
  }

  function openPeer(PeerClass, id) {
    return new Promise((resolve, reject) => {
      const peer = id ? new PeerClass(id, { secure: true }) : new PeerClass({ secure: true });
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        peer.destroy();
        reject(new Error("Connection service timed out."));
      }, CONNECT_TIMEOUT);
      peer.on("open", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(peer);
      });
      peer.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        peer.destroy();
        reject(error);
      });
    });
  }

  async function host(snapshot, onFailure, options = {}) {
    const PeerClass = options.PeerClass || await loadPeer();
    let peer;
    let code;
    for (let attempt = 0; attempt < 20; attempt++) {
      code = randomCode();
      try {
        peer = await openPeer(PeerClass, await peerId(code));
        break;
      } catch (error) {
        if (error.type !== "unavailable-id") throw error;
      }
    }
    if (!peer) throw new Error("Could not find an available session code. Try again.");
    const heroes = JSON.parse(JSON.stringify(snapshot.heroes));
    const players = new Map();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(monitor);
      for (const connection of players.keys()) connection.close();
      players.clear();
      peer.destroy();
    };
    const fail = (message) => {
      if (closed) return;
      close();
      onFailure(message);
    };
    const monitor = setInterval(() => {
      for (const [connection, player] of players) {
        if (Date.now() - player.seen > LOST_TIMEOUT) {
          players.delete(connection);
          connection.close();
        }
      }
    }, HEARTBEAT);
    peer.on("disconnected", () => fail("Connection to the public session service was lost."));
    peer.on("error", (error) => fail(`Session connection failed: ${error.message}`));
    peer.on("close", () => fail("The hosted session connection closed."));
    peer.on("connection", (connection) => {
      if (closed) return connection.close();
      if (players.size >= 2) {
        connection.on("open", () => {
          connection.send({ type: "full" });
          setTimeout(() => connection.close(), 250);
        });
        connection.on("error", () => connection.close());
        return;
      }
      const player = { seen: Date.now(), selected: false };
      players.set(connection, player);
      const pending = setTimeout(() => { players.delete(connection); connection.close(); }, CONNECT_TIMEOUT);
      const remove = () => { clearTimeout(pending); players.delete(connection); };
      connection.on("close", remove);
      connection.on("error", () => { remove(); connection.close(); });
      connection.on("open", () => {
        clearTimeout(pending);
        player.seen = Date.now();
        connection.send({ type: "roster", heroes: heroes.map(({ id, name, level }) => ({ id, name, level })) });
      });
      connection.on("data", (message) => {
        if (!message || typeof message !== "object") return;
        player.seen = Date.now();
        if (message.type === "ping") return connection.send({ type: "pong" });
        if (message.type !== "select" || player.selected) return;
        const selected = message.heroes;
        if (!Array.isArray(selected) || selected.length < 1 || selected.length > 4 ||
            new Set(selected).size !== selected.length ||
            !selected.every((id) => typeof id === "string" && heroes.some((hero) => hero.id === id))) {
          return connection.send({ type: "error", message: "Choose between one and four different participating heroes." });
        }
        player.selected = true;
        connection.send({ type: "heroes", heroes: heroes.filter((hero) => selected.includes(hero.id)) });
      });
    });
    return { code, close };
  }

  async function join(code, handlers, options = {}) {
    if (!/^\d{4}$/.test(code)) throw new Error("Enter a four-digit code.");
    const PeerClass = options.PeerClass || await loadPeer();
    const peer = await openPeer(PeerClass);
    let closed = false;
    let connection;
    let monitor;
    let timeout;
    let lastSeen = Date.now();
    let stage = "waiting";
    let roster = [];
    let selected = [];
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timeout);
      clearInterval(monitor);
      if (connection) connection.close();
      peer.destroy();
    };
    const fail = (message) => {
      if (closed) return;
      close();
      handlers.ended(message);
    };
    peer.on("error", (error) => fail(error.type === "peer-unavailable"
      ? "Session not found or closed." : `Connection failed: ${error.message}`));
    peer.on("disconnected", () => fail("Connection to the public session service was lost."));
    connection = peer.connect(await peerId(code), { serialization: "json", reliable: true });
    timeout = setTimeout(() => fail("Connection timed out. The host may be offline or your network may block peer connections."), CONNECT_TIMEOUT);
    connection.on("error", (error) => fail(`Connection failed: ${error.message}`));
    connection.on("close", () => fail("The host ended the session or the connection was lost."));
    connection.on("open", () => {
      monitor = setInterval(() => {
        if (Date.now() - lastSeen > LOST_TIMEOUT) return fail("The host connection timed out.");
        connection.send({ type: "ping" });
      }, HEARTBEAT);
    });
    connection.on("data", (message) => {
      if (!message || typeof message !== "object") return;
      lastSeen = Date.now();
      if (message.type === "roster" && stage === "waiting") {
        if (!Array.isArray(message.heroes) || message.heroes.length < 1 || message.heroes.length > 12 ||
            !message.heroes.every((hero) => hero && typeof hero.id === "string" && hero.id.length <= 80 &&
              typeof hero.name === "string" && hero.name.length <= 100 && Number.isInteger(hero.level)) ||
            new Set(message.heroes.map((hero) => hero.id)).size !== message.heroes.length) {
          return fail("The host sent an invalid hero list.");
        }
        clearTimeout(timeout);
        roster = message.heroes;
        stage = "lobby";
        handlers.roster(roster);
      } else if (message.type === "heroes" && stage === "starting") {
        if (!validHeroDetails(message.heroes) || message.heroes.length !== selected.length ||
            !message.heroes.every((hero) => selected.includes(hero.id))) {
          return fail("The host sent invalid hero details. Make sure both players have refreshed the app.");
        }
        stage = "playing";
        handlers.heroes(message.heroes);
      }
      else if (message.type === "full") fail("This session already has two players.");
      else if (message.type === "error" && stage === "starting") {
        stage = "lobby";
        handlers.error(typeof message.message === "string" ? message.message : "The host rejected the selection.");
      }
    });
    return {
      select: (heroes) => {
        if (stage !== "lobby" || !Array.isArray(heroes) || heroes.length < 1 || heroes.length > 4 ||
            new Set(heroes).size !== heroes.length || !heroes.every((id) => roster.some((hero) => hero.id === id))) {
          throw new Error("Choose between one and four different participating heroes.");
        }
        selected = [...heroes];
        stage = "starting";
        connection.send({ type: "select", heroes: selected });
      },
      close,
    };
  }

  root.SharedSession = { host, join, validHeroDetails };
  if (typeof module !== "undefined" && module.exports) module.exports = root.SharedSession;
})(typeof window !== "undefined" ? window : globalThis);
