'use strict';

const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const race = require('./shared/race');

const PORT = Number(process.env.PORT) || 3080;
const app = express();
const server = http.createServer(app);
const io = new Server(server);

const publicDir = path.join(__dirname, 'public');
const sharedDir = path.join(__dirname, 'shared');
const threeDir = path.join(__dirname, 'node_modules', 'three', 'build');

app.use(express.static(publicDir));
app.use('/shared', express.static(sharedDir));
app.use('/vendor/three', express.static(threeDir));

const rooms = new Map();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function lanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      const v4 = n.family === 'IPv4' || n.family === 4;
      if (v4 && !n.internal) urls.push('http://' + n.address + ':' + port);
    }
  }
  return urls;
}

function lanScore(url) {
  if (url.includes('192.168.')) return 0;
  if (/^http:\/\/10\./.test(url)) return 1;
  if (/^http:\/\/172\.(1[6-9]|2\d|3[0-1])\./.test(url)) return 2;
  return 9;
}

const LAN = lanUrls(PORT).sort((a, b) => lanScore(a) - lanScore(b));

function rid() {
  return 'p' + crypto.randomBytes(4).toString('hex');
}

function token() {
  return crypto.randomBytes(9).toString('hex');
}

function makeCode() {
  for (let attempt = 0; attempt < 30; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += ALPHABET[(Math.random() * ALPHABET.length) | 0];
    if (!rooms.has(code)) return code;
  }
  return null;
}

function cleanCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function cleanName(name) {
  const s = String(name || '')
    .replace(/[^\p{L}\p{N} _.'\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return s || 'Driver';
}

function cleanPrompt(prompt) {
  return String(prompt || '').replace(/[\u0000-\u001F]/g, '').trim().slice(0, 240);
}

function cleanSalt(n) {
  const v = Math.floor(Number(n) || 0);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(999999, v));
}

function cleanStyle(style) {
  const o = {};
  if (!style || typeof style !== 'object') return o;
  if (typeof style.wing === 'boolean') o.wing = style.wing;
  if (typeof style.glow === 'boolean') o.glow = style.glow;
  if (style.wheels === 'alloy' || style.wheels === 'neon' || style.wheels === 'deep') o.wheels = style.wheels;
  return o;
}

function buildSpec(payload) {
  const spec = race.designFromPrompt(cleanPrompt(payload && payload.prompt), cleanSalt(payload && payload.salt));
  return race.applyStyle(spec, cleanStyle(payload && payload.style));
}

function lobbyPayload(room, you) {
  return {
    code: room.code,
    mode: room.mode,
    hostId: room.hostId,
    you: you.id,
    token: you.token,
    phase: room.phase,
    lanUrls: LAN,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      host: p.id === room.hostId,
      connected: p.connected !== false,
      spec: p.spec,
    })),
  };
}

function sendLobby(room) {
  for (const p of room.players) {
    if (!p.connected || !p.socketId) continue;
    io.to(p.socketId).emit('lobby', lobbyPayload(room, p));
  }
}

function beginPayload(room) {
  return {
    seed: room.seed,
    length: room.length,
    mode: room.mode,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      spec: p.spec,
      s: p.s,
      lateral: p.lateral,
    })),
  };
}

function problem(socket, message) {
  socket.emit('problem', { message });
}

function makePlayer(payload) {
  const spec = buildSpec(payload);
  return {
    id: rid(),
    token: token(),
    name: cleanName(payload && payload.name),
    spec,
    socketId: null,
    connected: true,
    disconnectedAt: 0,
    s: 0,
    lateral: 0,
    speed: 0,
    nitro: 1,
    nitroOn: false,
    damage: 0,
    drift: 0,
    finished: false,
    finishTime: null,
    wrecked: false,
    wreckedAt: 0,
    ghost: false,
    rank: 1,
    hitSeq: 0,
    draft: false,
    topRecord: 0,
    dnf: false,
    steerVisual: 0,
    scrape: 0,
    cooldowns: {},
    input: { steer: 0, brake: 0, nitro: false },
    len: spec.stats.len,
    wid: spec.stats.wid,
  };
}

function promote(room) {
  const next = room.players.find((p) => p.connected) || room.players[0];
  room.hostId = next ? next.id : null;
}

function removeFromRoom(room, playerId) {
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx < 0) return;
  const wasHost = room.hostId === playerId;
  room.players.splice(idx, 1);
  if (wasHost) promote(room);
  if (!room.players.length) rooms.delete(room.code);
  else if (room.phase === 'lobby' || room.phase === 'results') sendLobby(room);
}

function bind(socket, room, player) {
  player.socketId = socket.id;
  player.connected = true;
  player.disconnectedAt = 0;
  socket.playerId = player.id;
  socket.roomCode = room.code;
  socket.join(room.code);
}

function current(socket) {
  const room = socket.roomCode ? rooms.get(socket.roomCode) : null;
  if (!room) return {};
  const player = room.players.find((p) => p.id === socket.playerId);
  return { room, player };
}

function leaveIntentional(socket) {
  const { room, player } = current(socket);
  if (!room || !player) {
    socket.playerId = null;
    socket.roomCode = null;
    return;
  }
  socket.leave(room.code);
  socket.playerId = null;
  socket.roomCode = null;
  removeFromRoom(room, player.id);
}

io.on('connection', (socket) => {
  socket.on('create', (payload) => {
    leaveIntentional(socket);
    if (rooms.size >= 40) return problem(socket, 'The server is hosting too many rooms. Try again in a minute.');
    const code = makeCode();
    if (!code) return problem(socket, 'Could not open a room. Try again.');
    const player = makePlayer(payload);
    const room = {
      code,
      hostId: player.id,
      mode: 'street',
      phase: 'lobby',
      seed: 1,
      length: race.MODES.street.length,
      players: [player],
      traffic: [],
      goAt: 0,
      startedAt: 0,
      firstFinishAt: 0,
      difficulty: 0,
      emptyFor: 0,
    };
    rooms.set(code, room);
    bind(socket, room, player);
    sendLobby(room);
    console.log('room ' + code + ' created by ' + player.name);
  });

  socket.on('join', (payload) => {
    const code = cleanCode(payload && payload.code);
    const room = rooms.get(code);
    if (!room) return problem(socket, 'No room with that code. Check the four characters and try again.');
    if (socket.roomCode === code) return problem(socket, 'You are already in this room.');
    if (room.phase !== 'lobby') {
      return problem(socket, 'That room is already racing. Join again when the host starts a new round.');
    }
    if (room.players.length >= race.MAX_PLAYERS) return problem(socket, 'That room is full (8 drivers).');
    leaveIntentional(socket);
    const player = makePlayer(payload);
    room.players.push(player);
    bind(socket, room, player);
    sendLobby(room);
    console.log(player.name + ' joined ' + code);
  });

  socket.on('resume', (payload) => {
    const code = cleanCode(payload && payload.code);
    const room = rooms.get(code);
    if (!room) return problem(socket, 'That room has closed.');
    const secret = String((payload && payload.token) || '');
    const player = room.players.find((p) => p.token === secret);
    if (!player) return problem(socket, 'Could not rejoin. Enter the room code again.');
    bind(socket, room, player);
    if (room.phase === 'lobby') sendLobby(room);
    else {
      socket.emit('begin', beginPayload(room));
      socket.emit('state', race.snapshot(room, Date.now()));
      if (room.phase === 'results') socket.emit('results', race.results(room));
    }
  });

  socket.on('car', (payload) => {
    const { room, player } = current(socket);
    if (!room || !player) return;
    if (room.phase !== 'lobby') return problem(socket, 'You can rebuild the car between races.');
    player.name = cleanName((payload && payload.name) || player.name);
    player.spec = buildSpec(payload);
    player.len = player.spec.stats.len;
    player.wid = player.spec.stats.wid;
    sendLobby(room);
  });

  socket.on('mode', (mode) => {
    const { room, player } = current(socket);
    if (!room || !player) return;
    if (player.id !== room.hostId) return;
    if (room.phase !== 'lobby') return;
    if (!race.MODES[mode]) return;
    room.mode = mode;
    sendLobby(room);
  });

  socket.on('start', () => {
    const { room, player } = current(socket);
    if (!room || !player) return;
    if (player.id !== room.hostId) return problem(socket, 'Only the host can start the race.');
    if (room.phase !== 'lobby') return;
    const live = room.players.filter((p) => p.connected);
    if (!live.length) return;
    const mode = race.MODES[room.mode] || race.MODES.street;
    room.seed = crypto.randomBytes(4).readUInt32BE(0);
    room.length = mode.length;
    room.phase = 'countdown';
    room.goAt = Date.now() + 4000;
    room.startedAt = 0;
    room.firstFinishAt = 0;
    room.difficulty = 0;
    race.placeGrid(room.players);
    room.traffic = race.createTraffic(room);
    io.to(room.code).emit('begin', beginPayload(room));
    console.log('room ' + room.code + ' starting ' + room.mode + ' with ' + room.players.length);
  });

  socket.on('input', (raw) => {
    const { player } = current(socket);
    if (!player) return;
    player.input = race.cleanInput(raw);
    player.connected = true;
    player.disconnectedAt = 0;
  });

  socket.on('rematch', () => {
    const { room, player } = current(socket);
    if (!room || !player) return;
    if (player.id !== room.hostId) return problem(socket, 'Only the host can start the next round.');
    if (room.phase !== 'results' && room.phase !== 'lobby') return;
    room.phase = 'lobby';
    room.traffic = [];
    room.firstFinishAt = 0;
    for (const p of room.players) {
      p.finished = false;
      p.wrecked = false;
      p.ghost = false;
      p.dnf = false;
      p.damage = 0;
      p.speed = 0;
      p.drift = 0;
      p.nitro = 1;
    }
    sendLobby(room);
  });

  socket.on('leave', () => {
    leaveIntentional(socket);
    socket.emit('left');
  });

  socket.on('disconnect', () => {
    const code = socket.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room) return;
    const player = room.players.find((p) => p.id === socket.playerId);
    if (!player || player.socketId !== socket.id) return;
    if (room.phase === 'lobby' || room.phase === 'results') {
      removeFromRoom(room, player.id);
      return;
    }
    player.connected = false;
    player.disconnectedAt = Date.now();
    player.input = { steer: 0, brake: 1, nitro: false };
  });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;

  for (const room of rooms.values()) {
    if (!room.players.some((p) => p.connected)) {
      room.emptyFor = (room.emptyFor || 0) + dt;
      if (room.emptyFor > 25) rooms.delete(room.code);
      continue;
    }
    room.emptyFor = 0;

    for (const p of room.players) {
      if (!p.connected && p.disconnectedAt && now - p.disconnectedAt > 12000) {
        if (!p.finished && !p.wrecked && room.phase === 'racing') {
          p.wrecked = true;
          p.wreckedAt = now;
          p.dnf = true;
          p.speed = 0;
        }
      }
    }

    if (room.phase === 'countdown' && now >= room.goAt) {
      room.phase = 'racing';
      room.startedAt = now;
    }

    if (room.phase === 'racing') {
      race.stepRoom(room, dt, now);
      if (race.raceOver(room, now)) {
        room.phase = 'results';
        if (!(race.MODES[room.mode] && race.MODES[room.mode].survival)) {
          for (const p of room.players) {
            if (!p.finished) p.dnf = true;
          }
        }
        io.to(room.code).emit('state', race.snapshot(room, now));
        io.to(room.code).emit('results', race.results(room));
        console.log('room ' + room.code + ' finished');
        continue;
      }
    }

    if (room.phase === 'countdown' || room.phase === 'racing') {
      io.to(room.code).emit('state', race.snapshot(room, now));
    }
  }
}, 50);

server.listen(PORT, '0.0.0.0', () => {
  console.log('PromptRacers is live');
  console.log('  local   http://localhost:' + PORT);
  for (const url of LAN) console.log('  network ' + url);
  if (!LAN.length) console.log('  No LAN address found. Same-computer play still works on localhost.');
});
