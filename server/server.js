// HTTP static server + WebSocket endpoint (/ws) for online matches. No dependencies.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { upgrade } from "./ws.js";
import { CODE_LEN, newCode, Room } from "./rooms.js";

const PORT = Number(process.env.PORT) || 5000;
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS) || 300;
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 500;
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const ROOM_IDLE_MS = 15 * 60 * 1000; // drop rooms nobody is connected to
const ROOM_MAX_MS = 6 * 60 * 60 * 1000;
const MSG_PER_SEC = 30;
// Bot pacing (ms); tests set these to 0.
const PACE = {
  botDelay: Number(process.env.BOT_DELAY ?? 750),
  trickDelay: Number(process.env.TRICK_DELAY ?? 1400),
  offlineGrace: Number(process.env.OFFLINE_GRACE ?? 15000),
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

const server = http.createServer(async (req, res) => {
  const base = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400, base).end();
    return;
  }
  if (pathname === "/healthz") {
    res.writeHead(200, { ...base, "Content-Type": "text/plain" }).end("ok");
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...base, Allow: "GET, HEAD" }).end();
    return;
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = path.join(PUBLIC, path.normalize(pathname));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403, base).end();
    return;
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, {
      ...base,
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      // Revalidate so new deployments are picked up immediately.
      "Cache-Control": "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    res.writeHead(404, { ...base, "Content-Type": "text/plain" }).end("not found");
  }
});

// ── Rooms ──

const rooms = new Map(); // code → Room
const clients = new Set();
let waiting = null; // quick-match table still filling up

const cleanName = (n) =>
  String(n ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim()
    .slice(0, 16) || "Player";

const send = (client, msg) => client.ws.send(JSON.stringify(msg));

function broadcast(room) {
  room.touched = Date.now();
  room.seats.forEach((s, i) => {
    if (s?.conn) send(s.conn, room.stateFor(i));
  });
}

function dropRoom(room) {
  room.dispose();
  rooms.delete(room.code);
  if (waiting === room) waiting = null;
}

function detach(client) {
  const { room, seat } = client;
  if (!room) return;
  client.room = null;
  const s = room.seats[seat];
  if (s?.conn === client) {
    s.conn = null;
    room.connChanged(seat);
  }
  broadcast(room);
}

function seatClient(client, room, seat) {
  detach(client);
  const s = room.seats[seat];
  if (s.conn && s.conn !== client) {
    // Same player opened the table again elsewhere: the newest connection wins.
    send(s.conn, { t: "error", msg: "This game was opened in another tab.", fatal: true });
    s.conn.room = null;
  }
  s.conn = client;
  client.room = room;
  client.seat = seat;
  room.connChanged(seat);
  send(client, { t: "room", code: room.code, token: s.token });
  broadcast(room);
}

function createRoom(opts = {}) {
  if (rooms.size >= MAX_ROOMS) return null;
  const room = new Room(newCode(rooms), { ...opts, ...PACE, onUpdate: broadcast });
  rooms.set(room.code, room);
  return room;
}

function handle(client, m) {
  const room = client.room;
  switch (m.t) {
    case "create": {
      const r = createRoom({ length: m.length, level: m.level });
      if (!r) return send(client, { t: "error", msg: "Server is full, try again later." });
      seatClient(client, r, r.addPlayer(cleanName(m.name)));
      return;
    }
    case "quick": {
      if (waiting && (waiting.phase !== "wait" || !waiting.open || !waiting.seats.some((s) => s?.conn && s.conn !== client))) waiting = null;
      let r = waiting;
      if (!r) {
        r = createRoom({ quick: true });
        if (!r) return send(client, { t: "error", msg: "Server is full, try again later." });
        waiting = r;
      }
      seatClient(client, r, r.addPlayer(cleanName(m.name)));
      if (r.phase !== "wait") waiting = null;
      return;
    }
    case "join": {
      const code = String(m.code ?? "").toUpperCase();
      const r = code.length === CODE_LEN ? rooms.get(code) : null;
      if (!r || r.closed) return send(client, { t: "error", msg: "Room not found.", gone: true });
      // A known seat token reclaims that seat (reload, dropped connection).
      const seat = typeof m.token === "string" ? r.seatOf(m.token) : -1;
      if (seat >= 0) return seatClient(client, r, seat);
      const added = r.addPlayer(cleanName(m.name));
      if (added < 0) return send(client, { t: "error", msg: "This table is full.", gone: true });
      seatClient(client, r, added);
      return;
    }
    case "leave": {
      if (!room) return;
      const seat = client.seat;
      client.room = null;
      room.leave(seat);
      if (room.closed) dropRoom(room);
      else broadcast(room);
      return;
    }
  }
  if (!room) return;
  const i = client.seat;
  if (m.t === "move") {
    if (!room.move(i, m.m)) return;
  } else if (m.t === "rematch") {
    room.rematch(i);
  } else if (m.t === "start") {
    if (!room.start(i)) return;
    if (waiting === room) waiting = null;
  } else if (m.t === "config") {
    if (!room.configure(i, m)) return;
  } else if (m.t === "seat") {
    const to = room.moveSeat(i, m.to);
    if (to < 0) return;
    client.seat = to;
  } else {
    return;
  }
  broadcast(room);
}

server.on("upgrade", (req, sock, head) => {
  if (!req.url.startsWith("/ws") || clients.size >= MAX_CLIENTS) {
    sock.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    return;
  }
  const ws = upgrade(req, sock, head);
  if (!ws) return;

  const client = { ws, room: null, seat: -1, msgs: 0 };
  clients.add(client);

  ws.on("message", (raw) => {
    if (++client.msgs > MSG_PER_SEC) return ws.destroy(); // per-second budget, reset below
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m && typeof m === "object") handle(client, m);
  });

  ws.on("close", () => {
    clients.delete(client);
    detach(client);
  });
});

setInterval(() => {
  for (const c of clients) c.msgs = 0;
}, 1000);

setInterval(() => {
  for (const c of clients) {
    if (!c.ws.alive) {
      c.ws.destroy();
      continue;
    }
    c.ws.alive = false;
    c.ws.ping();
  }
  const now = Date.now();
  for (const r of rooms.values()) {
    const idle = r.seats.every((s) => !s?.conn) && now - r.touched > ROOM_IDLE_MS;
    if (idle || now - r.touched > ROOM_MAX_MS) dropRoom(r);
  }
}, 25000);

server.listen(PORT, () => console.log(`schieber listening on :${PORT}`));

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
