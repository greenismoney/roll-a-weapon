"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { after, before, test } = require("node:test");
const WebSocket = require("ws");
const { BOSSES, createGameServer, WEAPONS } = require("../server/server");

let app;
let address;

before(async () => {
  app = createGameServer();
  address = await app.listen(0, "127.0.0.1");
});

after(async () => {
  await app.close();
});

class TestClient {
  constructor(socket) {
    this.socket = socket;
    this.messages = [];
    this.waiters = [];
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      const waiterIndex = this.waiters.findIndex((waiter) => waiter.predicate(message));
      if (waiterIndex >= 0) {
        const [waiter] = this.waiters.splice(waiterIndex, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        this.messages.push(message);
      }
    });
  }

  static async connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/pvp`);
    const client = new TestClient(socket);
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const hello = await client.waitFor((message) => message.type === "hello");
    client.id = hello.playerId;
    return client;
  }

  send(message) {
    this.socket.send(JSON.stringify(message));
  }

  waitFor(predicate) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((candidate) => candidate !== waiter);
          reject(new Error(`Timed out waiting for a PvP server message. Received: ${JSON.stringify(this.messages)}`));
        }, 2000)
      };
      this.waiters.push(waiter);
    });
  }

  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return;
    await new Promise((resolve) => {
      this.socket.once("close", resolve);
      this.socket.close();
    });
  }
}

test("normal lobbies enforce three players and start a three-round match", async (t) => {
  const clients = await Promise.all(Array.from({ length: 4 }, () => TestClient.connect()));
  t.after(() => Promise.all(clients.map((client) => client.close())));
  const [host, second, third, fourth] = clients;

  host.send({ type: "create", mode: "normal", name: "Host" });
  const created = await host.waitFor((message) => message.type === "room");
  assert.equal(created.room.status, "waiting");
  assert.equal(created.room.players.length, 1);
  assert.match(created.room.code, /^\d{5}$/);

  second.send({ type: "join", code: created.room.code, name: "Second" });
  await host.waitFor((message) => message.type === "room" && message.room.players.length === 2);
  third.send({ type: "join", code: created.room.code, name: "Third" });
  await host.waitFor((message) => message.type === "room" && message.room.players.length === 3);

  fourth.send({ type: "join", code: created.room.code, name: "Fourth" });
  const fullError = await fourth.waitFor((message) => message.type === "error");
  assert.match(fullError.message, /three players/);

  host.send({ type: "start" });
  const started = await host.waitFor((message) => message.type === "room" && message.room.status === "playing");
  assert.equal(started.room.round, 1);
  assert.equal(started.room.settings.rounds, 3);
  assert.equal(started.room.players.length, 3);
  assert.ok(started.room.players.every((player) => player.weapon));

  host.send({ type: "start" });
  const restartError = await host.waitFor((message) => message.type === "error");
  assert.match(restartError.message, /already started/);
});

test("lobbies reject party codes that are not five digits", async (t) => {
  const [host, guest] = await Promise.all([TestClient.connect(), TestClient.connect()]);
  t.after(() => Promise.all([host.close(), guest.close()]));

  host.send({ type: "create", mode: "normal", name: "Host" });
  await host.waitFor((message) => message.type === "room");
  guest.send({ type: "join", code: "12A45", name: "Guest" });
  const error = await guest.waitFor((message) => message.type === "error");
  assert.match(error.message, /five-digit lobby code/);
});

test("custom lobbies safely default malformed configuration", async (t) => {
  const host = await TestClient.connect();
  t.after(() => host.close());

  host.send({ type: "create", mode: "custom", name: "Champion", config: null });
  const created = await host.waitFor((message) => message.type === "room");
  assert.equal(created.room.settings.playerHealth, 100);
  assert.equal(created.room.settings.battleType, "duel");
  assert.deepEqual(created.room.settings.weapons, ["Whip"]);
});

test("custom boss lobbies honor health, weapon pool, and empowered boss setup", async (t) => {
  const host = await TestClient.connect();
  t.after(() => host.close());

  host.send({
    type: "create",
    mode: "custom",
    name: "Champion",
    config: {
      battleType: "boss",
      boss: "Ice King",
      playerHealth: 150,
      weapons: ["Sword"]
    }
  });
  const created = await host.waitFor((message) => message.type === "room");
  host.send({ type: "start" });
  const started = await host.waitFor((message) => message.type === "room" && message.room.status === "playing");

  assert.equal(created.room.settings.playerHealth, 150);
  assert.equal(started.room.players[0].health, 150);
  assert.equal(started.room.players[0].weapon, "Sword");
  assert.equal(started.room.boss.name, "Ice King");
  assert.equal(started.room.boss.maxHealth, 560 * 20);
});

test("custom duel attacks award the match to the surviving player", async (t) => {
  const [host, rival] = await Promise.all([TestClient.connect(), TestClient.connect()]);
  t.after(() => Promise.all([host.close(), rival.close()]));

  host.send({
    type: "create",
    mode: "custom",
    name: "Duelist",
    config: { battleType: "duel", playerHealth: 50, weapons: ["Hellish Trident"] }
  });
  const created = await host.waitFor((message) => message.type === "room");
  rival.send({ type: "join", code: created.room.code, name: "Rival" });
  await host.waitFor((message) => message.type === "room" && message.room.players.length === 2);
  host.send({ type: "start" });
  await host.waitFor((message) => message.type === "room" && message.room.status === "playing");

  host.send({ type: "move", x: 1, y: 0 });
  await new Promise((resolve) => setTimeout(resolve, 1050));
  host.send({ type: "attack", x: 1, y: 0 });
  const finished = await host.waitFor((message) => message.type === "room" && message.room.status === "finished");

  assert.equal(finished.room.winner.id, host.id);
  assert.equal(finished.room.players.find((player) => player.id === rival.id).health, 0);
});

test("health endpoint reports server readiness", async () => {
  const response = await fetch(`http://127.0.0.1:${address.port}/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test("custom boss picker includes every supported campaign boss", () => {
  const page = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const picker = page.match(/<select id="pvpBossChoice">([\s\S]*?)<\/select>/);
  assert.ok(picker, "custom boss picker exists");
  const options = [...picker[1].matchAll(/<option>([^<]+)<\/option>/g)]
    .map((match) => match[1].trim());
  assert.deepEqual(options, Object.keys(BOSSES));
});

test("custom weapon pool offers only the server-supported weapons", () => {
  const page = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const choices = page.match(/<div class="pvp-weapon-choices" id="pvpWeaponChoices">([\s\S]*?)<\/div>/);
  assert.ok(choices, "custom weapon choices exist");
  const options = [...choices[1].matchAll(/name="pvpWeapon" value="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(options, Object.keys(WEAPONS));
});

test("join lobby UI accepts exactly five numeric digits", () => {
  const page = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(page, /id="pvpJoinCode"[^>]*inputmode="numeric"[^>]*pattern="\[0-9\]\{5\}"[^>]*maxlength="5"/);
  assert.match(page, /replace\(\/\\D\/g, ""\)\.slice\(0, 5\)/);
});
