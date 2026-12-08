"use strict";

const { randomInt, randomUUID } = require("node:crypto");
const { createServer } = require("node:http");
const { WebSocketServer, WebSocket } = require("ws");

const MAX_PLAYERS = 3;
const MAX_ROOMS = 250;
const ARENA = { width: 960, height: 540 };
const WEAPONS = {
  Whip: { damage: 24, range: 145, cooldown: 500 },
  Sword: { damage: 34, range: 86, cooldown: 520 },
  "Bow and Arrow": { damage: 23, range: 300, cooldown: 700 },
  Kunai: { damage: 27, range: 225, cooldown: 580 },
  Fistes: { damage: 46, range: 105, cooldown: 650 },
  "Godlike Combat": { damage: 62, range: 128, cooldown: 700 },
  "Hellish Trident": { damage: 70, range: 175, cooldown: 760 }
};
const BOSSES = {
  "Bunny Boss": { health: 220, damage: 24, speed: 54, radius: 40, attackRadius: 112, attackStyle: "quake" },
  "Lightning Queen": { health: 340, damage: 32, speed: 62, radius: 42, attackRadius: 122, attackStyle: "storm" },
  "Gorilla Emperor": { health: 460, damage: 38, speed: 48, radius: 52, attackRadius: 142, attackStyle: "quake" },
  "Heavenly Hero": { health: 380, damage: 34, speed: 62, radius: 45, attackRadius: 115, attackStyle: "radiant" },
  "Dojo Master": { health: 420, damage: 38, speed: 58, radius: 44, attackRadius: 102, attackStyle: "quake" },
  "Storm King": { health: 600, damage: 44, speed: 58, radius: 48, attackRadius: 132, attackStyle: "storm" },
  "Ice King": { health: 560, damage: 42, speed: 50, radius: 46, attackRadius: 136, attackStyle: "frost" },
  "Whale Shark": { health: 420, damage: 36, speed: 52, radius: 50, attackRadius: 135, attackStyle: "tide" },
  "Vampire Squid": { health: 460, damage: 40, speed: 60, radius: 44, attackRadius: 125, attackStyle: "tide" },
  "Black Seadevil": { health: 500, damage: 42, speed: 64, radius: 42, attackRadius: 118, attackStyle: "abyss" },
  "Dumbo Octopus": { health: 540, damage: 44, speed: 48, radius: 46, attackRadius: 138, attackStyle: "tide" },
  "Mariana Snailfish": { health: 620, damage: 48, speed: 44, radius: 48, attackRadius: 145, attackStyle: "abyss" },
  "Ocean King": { health: 760, damage: 50, speed: 54, radius: 52, attackRadius: 150, attackStyle: "tide" },
  "Hollow Swordsman": { health: 800, damage: 54, speed: 72, radius: 46, attackRadius: 112, attackStyle: "abyss" },
  "Forest Warden": { health: 900, damage: 58, speed: 56, radius: 52, attackRadius: 140, attackStyle: "thorn" },
  "Prison Guard": { health: 940, damage: 60, speed: 55, radius: 50, attackRadius: 128, attackStyle: "quake" },
  "Headmaster Julie": { health: 1050, damage: 64, speed: 70, radius: 48, attackRadius: 125, attackStyle: "thorn" },
  "Head of Heaven": { health: 1150, damage: 68, speed: 66, radius: 50, attackRadius: 138, attackStyle: "radiant" },
  "Head of Hell": { health: 1300, damage: 72, speed: 74, radius: 50, attackRadius: 145, attackStyle: "abyss" }
};
const RANDOM_WEAPONS = Object.keys(WEAPONS);
const CODE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function cleanName(value) {
  return typeof value === "string"
    ? value.replace(/[^\p{L}\p{N} _'-]/gu, "").trim().slice(0, 16) || "Adventurer"
    : "Adventurer";
}

function cleanConfig(mode, value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) value = {};
  const weapons = Array.isArray(value.weapons)
    ? [...new Set(value.weapons.filter((name) => Object.hasOwn(WEAPONS, name)))].slice(0, 8)
    : [];
  return {
    battleType: mode === "normal" ? "duel" : value.battleType === "boss" ? "boss" : "duel",
    playerHealth: mode === "normal" ? 100 : Math.max(50, Math.min(500, Math.round(Number(value.playerHealth) || 100))),
    weapons: weapons.length ? weapons : [RANDOM_WEAPONS[0]],
    boss: Object.hasOwn(BOSSES, value.boss) ? value.boss : "Bunny Boss",
    rounds: mode === "normal" ? 3 : 1
  };
}

function createGameServer({ allowedOrigins } = {}) {
  const rooms = new Map();
  const clients = new Map();
  const originAllowlist = allowedOrigins || [
    "localhost",
    "127.0.0.1",
    ".github.io",
    ".itch.io",
    ".itch.zone"
  ];
  const server = createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    response.writeHead(404);
    response.end("Not found");
  });
  const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  function isAllowedOrigin(origin) {
    if (!origin || origin === "null") return true;
    let hostname;
    try {
      hostname = new URL(origin).hostname;
    } catch {
      return false;
    }
    return originAllowlist.some((entry) =>
      entry.startsWith(".") ? hostname.endsWith(entry) : hostname === entry);
  }

  server.on("upgrade", (request, socket, head) => {
    let pathname;
    try {
      pathname = new URL(request.url, "http://localhost").pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== "/pvp" || !isAllowedOrigin(request.headers.origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      webSocketServer.emit("connection", webSocket, request);
    });
  });

  function send(webSocket, message) {
    if (webSocket.readyState === WebSocket.OPEN) webSocket.send(JSON.stringify(message));
  }

  function sendError(webSocket, message) {
    send(webSocket, { type: "error", message });
  }

  function generateCode() {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = "";
      for (let index = 0; index < 6; index++) {
        code += CODE_CHARACTERS[randomInt(CODE_CHARACTERS.length)];
      }
      if (!rooms.has(code)) return code;
    }
    throw new Error("Could not allocate a unique lobby code.");
  }

  function snapshot(room) {
    return {
      code: room.code,
      mode: room.mode,
      status: room.status,
      hostId: room.hostId,
      settings: room.settings,
      round: room.round,
      roundResult: room.roundResult,
      winner: room.winner,
      players: [...room.players.values()].map((player) => ({
        id: player.id,
        name: player.name,
        x: player.x,
        y: player.y,
        facingX: player.facingX,
        facingY: player.facingY,
        health: player.health,
        maxHealth: player.maxHealth,
        alive: player.alive,
        weapon: player.weapon,
        score: player.score,
        swingUntil: player.swingUntil
      })),
      boss: room.boss ? {
        name: room.boss.name,
        x: room.boss.x,
        y: room.boss.y,
        health: room.boss.health,
        maxHealth: room.boss.maxHealth,
        radius: room.boss.radius,
        damage: room.boss.damage,
        attackRadius: room.boss.attackRadius,
        attackStyle: room.boss.attackStyle,
        attackX: room.boss.attackX,
        attackY: room.boss.attackY,
        telegraph: room.boss.telegraph,
        enraged: room.boss.enraged
      } : null
    };
  }

  function broadcast(room) {
    const state = snapshot(room);
    for (const player of room.players.values()) {
      send(player.socket, { type: "room", room: state, playerId: player.id });
    }
  }

  function addPlayer(room, webSocket, name, id) {
    const spawn = [...room.players.values()].length;
    room.players.set(id, {
      id,
      name: cleanName(name),
      socket: webSocket,
      x: 220 + spawn * 260,
      y: 425,
      facingX: spawn === 0 ? 1 : -1,
      facingY: 0,
      inputX: 0,
      inputY: 0,
      health: room.settings.playerHealth,
      maxHealth: room.settings.playerHealth,
      alive: true,
      score: 0,
      weapon: room.settings.weapons[0],
      lastAttack: 0,
      lastAbility: 0,
      swingUntil: 0
    });
    clients.get(webSocket).roomCode = room.code;
  }

  function finishMatch(room, winner) {
    room.status = "finished";
    room.winner = winner ? { id: winner.id, name: winner.name } : null;
    room.nextRoundAt = 0;
  }

  function finishRound(room, winner) {
    if (room.status !== "playing") return;
    if (winner) winner.score++;
    room.roundResult = winner ? { id: winner.id, name: winner.name } : { id: null, name: "Draw" };
    if (room.mode === "normal" && room.round < 3) {
      room.status = "roundOver";
      room.nextRoundAt = Date.now() + 2600;
      return;
    }
    if (room.mode === "normal") {
      const players = [...room.players.values()];
      const topScore = Math.max(...players.map((player) => player.score));
      const leaders = players.filter((player) => player.score === topScore);
      finishMatch(room, leaders.length === 1 ? leaders[0] : null);
      return;
    }
    finishMatch(room, winner);
  }

  function startRound(room) {
    room.status = "playing";
    room.roundResult = null;
    room.nextRoundAt = 0;
    for (const [index, player] of [...room.players.values()].entries()) {
      player.x = 220 + index * 260;
      player.y = 425;
      player.health = room.settings.playerHealth;
      player.maxHealth = room.settings.playerHealth;
      player.alive = true;
      player.inputX = 0;
      player.inputY = 0;
      player.weapon = room.mode === "normal"
        ? RANDOM_WEAPONS[randomInt(RANDOM_WEAPONS.length)]
        : room.settings.weapons[randomInt(room.settings.weapons.length)];
      player.lastAttack = 0;
      player.lastAbility = 0;
    }
    if (room.settings.battleType === "boss") {
      const base = BOSSES[room.settings.boss];
      const multiplier = room.mode === "custom" ? 20 : 1;
      room.boss = {
        name: room.settings.boss,
        x: ARENA.width / 2,
        y: 210,
        health: base.health * multiplier,
        maxHealth: base.health * multiplier,
        damage: base.damage * (room.mode === "custom" ? 2 : 1),
        speed: base.speed * (room.mode === "custom" ? 1.35 : 1),
        radius: base.radius + (room.mode === "custom" ? 12 : 0),
        attackRadius: base.attackRadius,
        attackStyle: base.attackStyle,
        attackTimer: 2,
        telegraph: 0,
        attackX: ARENA.width / 2,
        attackY: 425,
        enraged: false
      };
    } else {
      room.boss = null;
    }
  }

  function makeRoom(code, mode, host) {
    return {
      code,
      mode,
      status: "waiting",
      hostId: host.id,
      settings: cleanConfig(mode, host.config),
      players: new Map(),
      round: mode === "normal" ? 1 : 0,
      roundResult: null,
      winner: null,
      boss: null,
      nextRoundAt: 0
    };
  }

  function leaveRoom(webSocket) {
    const meta = clients.get(webSocket);
    if (!meta?.roomCode) return;
    const room = rooms.get(meta.roomCode);
    meta.roomCode = null;
    if (!room) return;
    const leavingPlayer = room.players.get(meta.id);
    room.players.delete(meta.id);
    if (!room.players.size) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === meta.id) room.hostId = room.players.keys().next().value;
    if (room.status === "playing") {
      const alive = [...room.players.values()].filter((player) => player.alive);
      if (room.settings.battleType === "duel" && alive.length <= 1) {
        if (room.mode === "normal") finishMatch(room, alive[0] || null);
        else finishRound(room, alive[0] || null);
      } else if (room.settings.battleType === "boss" && !alive.length) {
        finishMatch(room, null);
      }
    }
    broadcast(room);
    if (leavingPlayer && room.status === "waiting" && room.mode === "normal") room.round = 1;
  }

  function startLobby(room, clientId, webSocket) {
    if (room.hostId !== clientId) {
      sendError(webSocket, "Only the lobby host can start the match.");
      return;
    }
    if (room.status !== "waiting") {
      sendError(webSocket, "This match has already started.");
      return;
    }
    const minimumPlayers = room.settings.battleType === "boss" ? 1 : 2;
    if (room.players.size < minimumPlayers) {
      sendError(webSocket, "A duel needs at least two players.");
      return;
    }
    room.round = 1;
    for (const player of room.players.values()) player.score = 0;
    startRound(room);
    broadcast(room);
  }

  function handleAttack(room, player, message, ability = false) {
    if (room.status !== "playing" || !player.alive) return false;
    const weapon = WEAPONS[player.weapon];
    if (!weapon) return false;
    const now = Date.now();
    const lastAction = ability ? player.lastAbility : player.lastAttack;
    const cooldown = ability ? 1700 : weapon.cooldown;
    if (now - lastAction < cooldown) return false;
    if (ability) player.lastAbility = now;
    else player.lastAttack = now;
    player.swingUntil = now + 190;
    const damage = weapon.damage * (ability ? 2 : 1);
    const range = weapon.range * (ability ? 1.18 : 1);
    const aimX = Number.isFinite(message.x) ? Math.max(-1, Math.min(1, message.x)) : player.facingX;
    const aimY = Number.isFinite(message.y) ? Math.max(-1, Math.min(1, message.y)) : player.facingY;
    const aimLength = Math.hypot(aimX, aimY) || 1;
    player.facingX = aimX / aimLength;
    player.facingY = aimY / aimLength;

    if (room.boss) {
      const dx = room.boss.x - player.x;
      const dy = room.boss.y - player.y;
      if (Math.hypot(dx, dy) <= range + room.boss.radius &&
          (dx * player.facingX + dy * player.facingY) / (Math.hypot(dx, dy) || 1) > -0.15) {
        room.boss.health = Math.max(0, room.boss.health - damage);
        if (room.boss.health <= 0) {
          const winners = [...room.players.values()].filter((candidate) => candidate.alive);
          finishMatch(room, winners.length === 1 ? winners[0] : winners.length ? { id: "team", name: "Team Victory" } : null);
        }
      }
      return true;
    }

    const targets = [...room.players.values()]
      .filter((target) => target.id !== player.id && target.alive)
      .map((target) => ({ target, dx: target.x - player.x, dy: target.y - player.y }))
      .filter(({ dx, dy }) => Math.hypot(dx, dy) <= range &&
        (dx * player.facingX + dy * player.facingY) / (Math.hypot(dx, dy) || 1) > 0.15)
      .sort((first, second) =>
        Math.hypot(first.dx, first.dy) - Math.hypot(second.dx, second.dy));
    if (!targets.length) return true;
    const target = targets[0].target;
    target.health = Math.max(0, target.health - damage);
    if (target.health === 0) target.alive = false;
    const alive = [...room.players.values()].filter((candidate) => candidate.alive);
    if (alive.length <= 1) finishRound(room, alive[0] || null);
    return true;
  }

  function tickRoom(room, delta, now) {
    if (room.status === "roundOver" && now >= room.nextRoundAt) {
      room.round++;
      startRound(room);
      broadcast(room);
      return;
    }
    if (room.status !== "playing") return;

    for (const player of room.players.values()) {
      if (!player.alive) continue;
      const inputLength = Math.hypot(player.inputX, player.inputY) || 1;
      const speed = 220;
      player.x = Math.max(32, Math.min(ARENA.width - 32, player.x + player.inputX / inputLength * speed * delta));
      player.y = Math.max(300, Math.min(ARENA.height - 44, player.y + player.inputY / inputLength * speed * delta));
    }

    if (room.boss) {
      const boss = room.boss;
      const targets = [...room.players.values()].filter((player) => player.alive);
      if (targets.length) {
        const target = targets.reduce((nearest, player) =>
          Math.hypot(player.x - boss.x, player.y - boss.y) <
            Math.hypot(nearest.x - boss.x, nearest.y - boss.y) ? player : nearest);
        if (boss.telegraph > 0) {
          boss.telegraph = Math.max(0, boss.telegraph - delta);
          if (boss.telegraph === 0) {
            for (const player of targets) {
              if (Math.hypot(player.x - boss.attackX, player.y - boss.attackY) < boss.attackRadius) {
                player.health = Math.max(0, player.health - boss.damage);
                if (!player.health) player.alive = false;
              }
            }
            boss.attackTimer = boss.enraged ? 1.45 : 2.2;
          }
        } else {
          const dx = target.x - boss.x;
          const dy = target.y - boss.y;
          const distance = Math.hypot(dx, dy) || 1;
          boss.x += dx / distance * boss.speed * delta;
          boss.y = Math.max(155, boss.y + dy / distance * boss.speed * delta);
          boss.attackTimer -= delta;
          if (boss.attackTimer <= 0) {
            boss.attackX = target.x;
            boss.attackY = target.y;
            boss.telegraph = 0.9;
          }
        }
        if (!boss.enraged && boss.health <= boss.maxHealth / 2) {
          boss.enraged = true;
          boss.speed *= 1.45;
          boss.damage *= 1.35;
        }
        if (![...room.players.values()].some((player) => player.alive)) finishMatch(room, null);
      }
    } else {
      const alive = [...room.players.values()].filter((player) => player.alive);
      if (alive.length <= 1) finishRound(room, alive[0] || null);
    }
    broadcast(room);
  }

  webSocketServer.on("connection", (webSocket) => {
    const meta = { id: randomUUID(), roomCode: null, alive: true, lastMoveAt: 0 };
    clients.set(webSocket, meta);
    webSocket.on("pong", () => { meta.alive = true; });
    send(webSocket, { type: "hello", playerId: meta.id });
    webSocket.on("message", (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        sendError(webSocket, "That lobby message was not valid JSON.");
        return;
      }
      if (!message || typeof message !== "object" || typeof message.type !== "string") {
        sendError(webSocket, "That lobby message was not recognized.");
        return;
      }
      const now = Date.now();
      if (message.type === "move") {
        if (now - meta.lastMoveAt < 25) return;
        meta.lastMoveAt = now;
      }

      if (message.type === "create") {
        if (!["custom", "normal"].includes(message.mode)) {
          sendError(webSocket, "Choose a custom or normal round.");
          return;
        }
        if (rooms.size >= MAX_ROOMS) {
          sendError(webSocket, "The lobby server is full. Try again shortly.");
          return;
        }
        leaveRoom(webSocket);
        const room = makeRoom(generateCode(), message.mode, {
          id: meta.id,
          config: message.config
        });
        rooms.set(room.code, room);
        addPlayer(room, webSocket, message.name, meta.id);
        broadcast(room);
        return;
      }

      if (message.type === "join") {
        const code = typeof message.code === "string" ? message.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
        const room = rooms.get(code);
        if (!room || room.status !== "waiting") {
          sendError(webSocket, "That lobby code is invalid or the match has already started.");
          return;
        }
        if (meta.roomCode === room.code && room.players.has(meta.id)) {
          broadcast(room);
          return;
        }
        if (room.players.size >= MAX_PLAYERS) {
          sendError(webSocket, "This lobby already has three players.");
          return;
        }
        leaveRoom(webSocket);
        addPlayer(room, webSocket, message.name, meta.id);
        broadcast(room);
        return;
      }

      const room = rooms.get(meta.roomCode);
      if (message.type === "leave") {
        leaveRoom(webSocket);
        return;
      }
      if (!room) {
        sendError(webSocket, "Join or create a lobby first.");
        return;
      }
      const player = room.players.get(meta.id);
      if (!player) {
        sendError(webSocket, "Your lobby session has expired. Rejoin with the code.");
        return;
      }
      if (message.type === "start") {
        startLobby(room, meta.id, webSocket);
      } else if (message.type === "move") {
        if (room.status !== "playing" || !player.alive) return;
        player.inputX = Number.isFinite(message.x) ? Math.max(-1, Math.min(1, message.x)) : 0;
        player.inputY = Number.isFinite(message.y) ? Math.max(-1, Math.min(1, message.y)) : 0;
        if (player.inputX || player.inputY) {
          const length = Math.hypot(player.inputX, player.inputY);
          player.facingX = player.inputX / length;
          player.facingY = player.inputY / length;
        }
      } else if (message.type === "attack" || message.type === "ability") {
        if (handleAttack(room, player, message, message.type === "ability")) broadcast(room);
      } else {
        sendError(webSocket, "That lobby action is not supported.");
      }
    });
    webSocket.on("close", () => {
      leaveRoom(webSocket);
      clients.delete(webSocket);
    });
    webSocket.on("error", () => {
      leaveRoom(webSocket);
      clients.delete(webSocket);
    });
  });

  const gameTimer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) tickRoom(room, 0.05, now);
  }, 50);
  const heartbeat = setInterval(() => {
    for (const webSocket of webSocketServer.clients) {
      const meta = clients.get(webSocket);
      if (!meta) continue;
      if (webSocket.readyState !== WebSocket.OPEN) {
        webSocket.terminate();
        continue;
      }
      if (!meta.alive) {
        webSocket.terminate();
        continue;
      }
      meta.alive = false;
      webSocket.ping();
    }
  }, 25_000);
  gameTimer.unref();
  heartbeat.unref();

  return {
    server,
    rooms,
    listen(port = Number(process.env.PORT) || 10000, host = "0.0.0.0") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          resolve(server.address());
        });
      });
    },
    close() {
      clearInterval(gameTimer);
      clearInterval(heartbeat);
      for (const webSocket of webSocketServer.clients) webSocket.terminate();
      return new Promise((resolve, reject) => {
        webSocketServer.close();
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  };
}

if (require.main === module) {
  const app = createGameServer({
    allowedOrigins: process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim())
      : undefined
  });
  app.listen().then(({ port }) => {
    console.log(`PvP server listening on port ${port}`);
  }).catch((error) => {
    console.error("Could not start the PvP server.", error);
    process.exitCode = 1;
  });
}

module.exports = { createGameServer, WEAPONS, BOSSES };
