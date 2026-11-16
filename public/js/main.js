'use strict';

const EXAMPLES = [
  'A black Lamborghini-style supercar with a V12 engine and lime underglow',
  'Futuristic electric motorcycle with glowing cyan wheels',
  '1990s Japanese drift car, turbo inline-4, sunset orange, big wing',
  'Matte midnight monster truck with a diesel engine and huge wheels',
  'Chrome hypercar with cyan neon and carbon stripes',
  'Classic cream coupe with a V8 and chrome bumpers',
];

const DEFAULT_PROMPT = EXAMPLES[0];
const $ = (id) => document.getElementById(id);

const keys = { left: false, right: false, brake: false, nitro: false };
let touchOn = false;
let lastSnap = null;
let goShownAt = 0;
let coachTimer = 0;
let toastTimer = 0;
let editing = false;
let lastCount = null;
let muted = false;
let hitFlash = 0;

const audio = {
  ctx: null,
  osc: null,
  filter: null,
  gain: null,
  ensure() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx || muted) return;
    if (!this.ctx) {
      this.ctx = new Ctx();
      this.osc = this.ctx.createOscillator();
      this.osc.type = 'sawtooth';
      this.osc.frequency.value = 50;
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 220;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.osc.connect(this.filter);
      this.filter.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.osc.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  engine(speed, nitro, active) {
    if (!this.ctx) return;
    if (muted || !active) {
      this.gain.gain.value = 0;
      return;
    }
    const kmh = Math.max(0, speed * 3.6);
    this.osc.frequency.setTargetAtTime(42 + kmh * 0.62, this.ctx.currentTime, 0.05);
    this.filter.frequency.setTargetAtTime(200 + kmh * 3.2 + (nitro ? 500 : 0), this.ctx.currentTime, 0.05);
    this.gain.gain.setTargetAtTime(Math.min(0.07, 0.012 + kmh / 7000), this.ctx.currentTime, 0.05);
  },
  tone(freq, dur, vol) {
    if (!this.ctx || muted) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = freq;
    o.type = 'square';
    g.gain.value = vol;
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    o.stop(this.ctx.currentTime + dur);
  },
  hit() {
    if (!this.ctx || muted) return;
    const dur = 0.12;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.value = 0.22;
    src.connect(g);
    g.connect(this.ctx.destination);
    src.start();
  },
};

const session = {
  salt: Number(localStorage.getItem('pr-salt') || 0) || 0,
  spec: null,
};

const socket = io();

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2800);
}

function cssColor(n) {
  return '#' + (Number(n) >>> 0).toString(16).padStart(6, '0');
}

function persist() {
  localStorage.setItem('pr-name', $('name').value);
  localStorage.setItem('pr-prompt', $('prompt').value);
  localStorage.setItem('pr-salt', String(session.salt));
  const style = readStyle();
  localStorage.setItem('pr-wing', style.wing ? '1' : '0');
  localStorage.setItem('pr-glow', style.glow ? '1' : '0');
  localStorage.setItem('pr-wheels', style.wheels);
}

function readStyle() {
  return {
    wing: $('wing').checked,
    glow: $('glow').checked,
    wheels: $('wheels').value,
  };
}

function setToggles(spec) {
  $('wing').checked = !!spec.wing;
  $('glow').checked = !!spec.glow;
  $('wheels').value = spec.wheels || 'alloy';
}

function show(screen) {
  document.body.dataset.screen = screen;
  $('garage').hidden = screen !== 'garage';
  $('lobby').hidden = screen !== 'lobby';
  $('results').hidden = screen !== 'results';
  $('hud').hidden = screen !== 'race';
  syncTouch();
}

function wantTouch() {
  return touchOn || window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
}

function syncTouch() {
  const on = document.body.dataset.screen === 'race' && wantTouch();
  $('touch').classList.toggle('on', on);
}

function carPayload() {
  return {
    name: $('name').value,
    prompt: $('prompt').value,
    salt: session.salt,
    style: readStyle(),
  };
}

function drawPlate(spec) {
  const c = $('plate');
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  const sky = g.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, '#12182a');
  sky.addColorStop(1, '#07090f');
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(62,231,255,0.15)';
  for (let x = 0; x < c.width; x += 24) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  g.fillStyle = 'rgba(214,255,60,0.9)';
  g.font = '600 22px Teko, Bahnschrift, sans-serif';
  g.fillText('PROMPT BUILD', 20, 32);
  g.fillStyle = '#9aa6b2';
  g.font = '14px Barlow, Segoe UI, sans-serif';
  g.fillText(spec.engine, 20, 52);
  const paint = cssColor(spec.paint);
  const accent = cssColor(spec.accent);
  g.save();
  g.translate(330, 118);
  if (spec.type === 'motorcycle') drawBike(g, paint, accent);
  else if (spec.type === 'truck') drawTruck(g, paint, accent, spec);
  else drawCoupe(g, paint, accent, spec);
  g.restore();
}

function drawCoupe(g, paint, accent, spec) {
  g.fillStyle = paint;
  const h = spec.type === 'hypercar' ? 28 : spec.type === 'van' || spec.type === 'suv' ? 48 : 36;
  g.fillRect(-150, -h, 250, h);
  g.fillStyle = '#0e141c';
  g.fillRect(-40, -h - 22, 90, 24);
  if (spec.wing) {
    g.fillStyle = accent;
    g.fillRect(-150, -h - 16, 36, 6);
  }
  if (spec.glow) {
    g.fillStyle = accent;
    g.fillRect(-130, -4, 200, 4);
  }
  wheel(g, -100, 0);
  wheel(g, 70, 0);
}

function drawTruck(g, paint, accent) {
  g.fillStyle = paint;
  g.fillRect(-40, -70, 110, 58);
  g.fillStyle = '#1a1e28';
  g.fillRect(-160, -48, 120, 40);
  g.fillStyle = accent;
  g.fillRect(60, -28, 16, 10);
  wheel(g, -120, 0, 18);
  wheel(g, -70, 0, 18);
  wheel(g, 30, 0, 18);
}

function drawBike(g, paint, accent) {
  g.strokeStyle = paint;
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(-70, -10);
  g.lineTo(50, -28);
  g.stroke();
  g.fillStyle = paint;
  g.fillRect(-10, -48, 46, 18);
  g.fillStyle = accent;
  g.beginPath();
  g.arc(10, -62, 12, 0, Math.PI * 2);
  g.fill();
  wheel(g, -70, 0, 22);
  wheel(g, 60, 0, 22);
}

function wheel(g, x, y, r) {
  g.beginPath();
  g.fillStyle = '#111';
  g.arc(x, y, r || 16, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.fillStyle = '#d6ff3c';
  g.arc(x, y, 5, 0, Math.PI * 2);
  g.fill();
}

function renderSpec(spec) {
  $('spec').hidden = false;
  $('spec-name').textContent = spec.name;
  $('spec-blurb').textContent = spec.typeLabel + ' · ' + spec.engine + ' · built from your description.';
  $('spec-type').textContent = spec.typeLabel;
  $('spec-engine').textContent = spec.engine;
  $('spec-hp').textContent = spec.display.hp + ' hp';
  $('spec-top').textContent = spec.display.topKmh + ' km/h';
  $('spec-accel').textContent = spec.display.accelScore + ' / 10';
  $('spec-handle').textContent = spec.display.handlingScore + ' / 10';
  $('spec-weight').textContent = spec.display.weight + ' kg';
  $('spec-armor').textContent = spec.armor;
  drawPlate(spec);
}

function rebuild(fromPrompt) {
  const prompt = $('prompt').value || DEFAULT_PROMPT;
  let spec = PromptRace.designFromPrompt(prompt, session.salt);
  if (fromPrompt) setToggles(spec);
  spec = PromptRace.applyStyle(spec, readStyle());
  session.spec = spec;
  renderSpec(spec);
  const screen = document.body.dataset.screen;
  if (screen !== 'race' && screen !== 'results') World.setPreview(spec);
  persist();
}

function currentInput() {
  let steer = 0;
  if (keys.left) steer += 1;
  if (keys.right) steer -= 1;
  let brake = keys.brake;
  let nitro = keys.nitro;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const pad of pads) {
    if (!pad) continue;
    const axis = pad.axes[0] || 0;
    if (Math.abs(axis) > 0.18) steer = -axis;
    const left = pad.buttons[14] && pad.buttons[14].pressed;
    const right = pad.buttons[15] && pad.buttons[15].pressed;
    if (left) steer += 1;
    if (right) steer -= 1;
    if ((pad.buttons[1] && pad.buttons[1].pressed) || (pad.buttons[6] && pad.buttons[6].pressed) || (pad.buttons[4] && pad.buttons[4].pressed)) brake = true;
    if ((pad.buttons[0] && pad.buttons[0].pressed) || (pad.buttons[7] && pad.buttons[7].pressed) || (pad.buttons[5] && pad.buttons[5].pressed)) nitro = true;
  }
  return {
    steer: Math.max(-1, Math.min(1, steer)),
    brake: brake ? 1 : 0,
    nitro: !!nitro,
  };
}

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m + ':' + String(s % 60).padStart(2, '0');
}

function paintHud() {
  if ($('hud').hidden || !lastSnap) return;
  const snap = lastSnap;
  const me = World.readLocal();
  const mine = (snap.players || []).find((p) => p.id === session.myId) || {};
  const body = me || mine;
  const mode = PromptRace.MODES[snap.mode] || PromptRace.MODES.street;
  const n = (snap.players || []).length || 1;
  const rank = body.rank || mine.rank || 1;
  $('place').textContent = 'P' + rank + ' / ' + n;
  if (mode.survival) {
    const left = Math.max(0, mode.timeLimit * 1000 - (snap.elapsed || 0));
    const pct = Math.max(0, Math.min(100, (1 - left / (mode.timeLimit * 1000)) * 100));
    $('progress-label').textContent = Math.round(body.s || 0) + ' m survived';
    $('progress-fill').style.width = pct + '%';
    $('timer').textContent = clock(left);
  } else {
    const pct = Math.max(0, Math.min(100, ((body.s || 0) / snap.length) * 100));
    $('progress-label').textContent = Math.round(pct) + '% progress';
    $('progress-fill').style.width = pct + '%';
    $('timer').textContent = clock(snap.elapsed || 0);
  }
  $('slip').textContent = body.draft ? 'SLIPSTREAM' : '';
  const vig = $('vignette');
  const base = body.wrecked ? 0.85 : Math.min(0.7, (body.damage || 0) * 0.75);
  vig.style.opacity = String(Math.max(base, hitFlash));
  hitFlash *= 0.86;
  drawBoard(snap);
  drawRadar(body, snap);
  const topKmh = (session.spec && session.spec.display && session.spec.display.topKmh) || 280;
  drawSpeedo(body.speed || 0, topKmh, body.nitro || 0, body.nitroOn);
  const call = $('callout');
  if (snap.phase === 'countdown') {
    call.innerHTML = (snap.count || '') + '<small>GET SET</small>';
  } else if (performance.now() - goShownAt < 700) {
    call.innerHTML = 'GO<small>DRIVE</small>';
  } else if (body.wrecked) {
    call.innerHTML = 'WRECKED<small>YOU ARE OUT</small>';
  } else if (body.finished) {
    call.innerHTML = 'P' + rank + '<small>FINISHED</small>';
  } else {
    call.textContent = '';
  }
}

function drawBoard(snap) {
  const board = $('board');
  const players = (snap.players || []).slice().sort((a, b) => a.rank - b.rank);
  while (board.children.length < players.length) {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><span></span><span></span>';
    board.appendChild(li);
  }
  while (board.children.length > players.length) board.removeChild(board.lastChild);
  const leader = players[0];
  players.forEach((p, i) => {
    const li = board.children[i];
    li.classList.toggle('me', p.id === session.myId);
    const gap = leader ? Math.max(0, leader.s - p.s) : 0;
    li.children[0].textContent = p.rank;
    li.children[1].textContent = p.name || 'Driver';
    li.children[2].textContent = p.finished ? clock(p.finishTime || 0) : p.wrecked ? 'OUT' : (gap < 1 ? 'LEAD' : '-' + Math.round(gap) + 'm');
  });
}

function drawRadar(me, snap) {
  const c = $('radar');
  const g = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 0, w, h);
  const roadL = 28;
  const roadR = w - 28;
  g.fillStyle = '#1c2430';
  g.fillRect(roadL, 8, roadR - roadL, h - 16);
  const myS = me.s || 0;
  const ahead = 150;
  const behind = 40;
  function yOf(s) {
    const rel = (s - myS + behind) / (ahead + behind);
    return h - 16 - rel * (h - 28);
  }
  function xOf(lateral) {
    const t = (lateral + 7.2) / 14.4;
    return roadL + Math.max(0, Math.min(1, t)) * (roadR - roadL);
  }
  (snap.traffic || []).forEach((t) => {
    const y = yOf(t.s);
    if (y < 6 || y > h - 6) return;
    g.fillStyle = t.kind === 'truck' ? '#d0d4dc' : '#8e98a6';
    g.fillRect(xOf(t.lateral) - 4, y - 6, t.kind === 'truck' ? 10 : 8, 12);
  });
  (snap.players || []).forEach((p) => {
    const s = p.id === session.myId ? myS : p.s;
    const lat = p.id === session.myId ? (me.lateral || 0) : p.lateral;
    const y = yOf(s);
    g.fillStyle = p.id === session.myId ? '#d6ff3c' : '#ff3bd0';
    g.beginPath();
    g.arc(xOf(lat), y, 5, 0, Math.PI * 2);
    g.fill();
  });
}

function drawSpeedo(speed, topKmh, nitro, nitroOn) {
  const c = $('speedo');
  const g = c.getContext('2d');
  const w = c.width;
  const cx = w / 2;
  const cy = w / 2 + 10;
  const r = 120;
  g.clearRect(0, 0, w, w);
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25);
  g.stroke();
  const kmh = speed * 3.6;
  const max = Math.max(360, topKmh * 1.2);
  const t = Math.max(0, Math.min(1, kmh / max));
  g.strokeStyle = nitroOn ? '#d6ff3c' : '#3ee7ff';
  g.beginPath();
  g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 0.75 + t * Math.PI * 1.5);
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '600 64px Teko, Bahnschrift, sans-serif';
  g.textAlign = 'center';
  g.fillText(String(Math.round(kmh)), cx, cy + 8);
  g.font = '600 16px Barlow, Segoe UI, sans-serif';
  g.fillStyle = '#93a0ad';
  g.fillText('KM/H', cx, cy + 28);
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.fillRect(cx - 70, cy + 48, 140, 8);
  g.fillStyle = nitro > 0.2 ? '#ff3bd0' : '#6a314f';
  g.fillRect(cx - 70, cy + 48, 140 * Math.max(0, Math.min(1, nitro)), 8);
}

function coachText(mode) {
  if (mode === 'survival') {
    return '<p><b>Stay in one piece for 75 seconds.</b> The farthest survivor wins. A wreck ranks below everyone still driving.</p><p>Steer between traffic. Brake to make a gap. Nitro to burst through, then let it recharge.</p>';
  }
  return '<p><b>The car drives itself.</b> Steer into an open lane. Brake to fit a gap. Nitro to pass.</p><p>First across the finish line wins. Hitting traffic costs speed and integrity. Drift points break a tie.</p>';
}

function shareBases(lanUrls) {
  const host = location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return [location.origin];
  const ranked = (lanUrls || []).slice().sort((a, b) => {
    const score = (url) => {
      if (url.includes('192.168.')) return 0;
      if (/^http:\/\/10\./.test(url)) return 1;
      if (/^http:\/\/172\.(1[6-9]|2\d|3[0-1])\./.test(url)) return 2;
      return 9;
    };
    return score(a) - score(b);
  });
  return ranked.length ? ranked : [location.origin];
}

function renderLobby(data) {
  session.myId = data.you;
  session.hostId = data.hostId;
  session.token = data.token;
  session.code = data.code;
  sessionStorage.setItem('pr-token', data.token);
  sessionStorage.setItem('pr-code', data.code);
  sessionStorage.setItem('pr-id', data.you);
  $('room-code').textContent = data.code;
  const me = (data.players || []).find((p) => p.id === data.you);
  const host = data.hostId === data.you;
  $('host-line').textContent = host
    ? 'You are the host. Pick a mode, share the code, then start. One driver can practice alone.'
    : 'Waiting for the host to start. Your car is already in the room.';
  $('start').hidden = !host;
  $('rematch').hidden = !host;
  const box = $('modes');
  box.innerHTML = '';
  Object.keys(PromptRace.MODES).forEach((id) => {
    const mode = PromptRace.MODES[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.disabled = !host;
    btn.className = data.mode === id ? 'on' : '';
    const strong = document.createElement('strong');
    strong.textContent = mode.label;
    const p = document.createElement('p');
    p.textContent = mode.blurb;
    btn.appendChild(strong);
    btn.appendChild(p);
    btn.addEventListener('click', () => socket.emit('mode', id));
    box.appendChild(btn);
  });
  const list = $('players');
  list.innerHTML = '';
  (data.players || []).forEach((p) => {
    const li = document.createElement('li');
    const left = document.createElement('span');
    const sw = document.createElement('i');
    sw.className = 'swatch';
    sw.style.background = cssColor(p.spec.paint);
    left.appendChild(sw);
    left.appendChild(document.createTextNode(p.name + ' · ' + p.spec.name));
    const right = document.createElement('span');
    right.className = 'host-tag';
    right.textContent = p.host ? 'HOST' : '';
    li.appendChild(left);
    li.appendChild(right);
    list.appendChild(li);
  });
  const links = $('links');
  links.innerHTML = '';
  const bases = shareBases(data.lanUrls);
  bases.forEach((base) => {
    const url = base + '/?room=' + data.code;
    const a = document.createElement('a');
    a.className = 'share-link';
    a.href = url;
    a.textContent = url;
    links.appendChild(a);
  });
  session.joinUrl = bases[0] + '/?room=' + data.code;
  if ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && (!data.lanUrls || !data.lanUrls.length)) {
    const p = document.createElement('p');
    p.textContent = 'This page is on localhost. Friends on another device need this computer’s network address, or a public host.';
    links.appendChild(p);
  }
  if (me && me.spec) {
    session.spec = me.spec;
    setToggles(me.spec);
    renderSpec(me.spec);
    World.setPreview(me.spec);
  }
  editing = false;
  $('save-row').hidden = true;
  $('create').hidden = false;
  $('join').hidden = false;
  show('lobby');
}

function renderResults(data) {
  const me = (data.players || []).find((p) => p.id === session.myId);
  const title = $('result-title');
  if (me && me.rank === 1 && (data.survival ? !me.wrecked : me.finished)) title.textContent = 'You won';
  else if (me && me.wrecked) title.textContent = 'Wrecked';
  else if (me) title.textContent = 'You finished P' + me.rank;
  else title.textContent = 'Race over';
  const mode = PromptRace.MODES[data.mode];
  $('result-sub').textContent = mode ? mode.label : 'Race';
  $('rematch').hidden = data.hostId !== session.myId;
  const list = $('result-list');
  list.innerHTML = '';
  (data.players || []).forEach((p) => {
    const li = document.createElement('li');
    const rank = document.createElement('div');
    rank.className = 'rank';
    rank.textContent = String(p.rank);
    const mid = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = p.name;
    const small = document.createElement('small');
    small.textContent = p.car + ' · ' + p.type;
    mid.appendChild(name);
    mid.appendChild(small);
    const right = document.createElement('div');
    if (data.survival) right.textContent = p.wrecked ? 'Wrecked' : Math.round(p.distance) + ' m';
    else if (p.finished && p.finishTime != null) right.textContent = (p.finishTime / 1000).toFixed(2) + 's';
    else if (p.wrecked) right.textContent = 'Wrecked';
    else right.textContent = 'DNF';
    li.appendChild(rank);
    li.appendChild(mid);
    li.appendChild(right);
    list.appendChild(li);
  });
  show('results');
}

function bindHold(id, flag) {
  const el = $(id);
  const on = (e) => {
    e.preventDefault();
    keys[flag] = true;
  };
  const off = (e) => {
    e.preventDefault();
    keys[flag] = false;
  };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}

function setupInput() {
  const mapDown = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'brake',
    ArrowDown: 'brake',
    KeyS: 'brake',
    ShiftLeft: 'nitro',
    ShiftRight: 'nitro',
    ArrowUp: 'nitro',
    KeyW: 'nitro',
    KeyN: 'nitro',
  };
  window.addEventListener('keydown', (e) => {
    const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT');
    if (typing) return;
    if (mapDown[e.code]) {
      e.preventDefault();
      keys[mapDown[e.code]] = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (mapDown[e.code]) keys[mapDown[e.code]] = false;
  });
  window.addEventListener('blur', () => {
    keys.left = keys.right = keys.brake = keys.nitro = false;
  });
  bindHold('btn-left', 'left');
  bindHold('btn-right', 'right');
  bindHold('btn-brake', 'brake');
  bindHold('btn-nitro', 'nitro');
}

function setupNet() {
  socket.on('connect', () => {
    const code = sessionStorage.getItem('pr-code');
    const token = sessionStorage.getItem('pr-token');
    if (code && token) socket.emit('resume', { code: code, token: token });
  });
  socket.on('disconnect', () => {
    if (document.body.dataset.screen === 'race') toast('Connection lost. Trying to rejoin…');
  });
  socket.on('problem', (e) => {
    toast(e.message || 'Something went wrong');
    if (/rejoin|closed/i.test(e.message || '')) {
      sessionStorage.removeItem('pr-token');
      sessionStorage.removeItem('pr-code');
    }
  });
  socket.on('lobby', (data) => {
    lastSnap = null;
    renderLobby(data);
  });
  socket.on('begin', (data) => {
    editing = false;
    World.startRace(data, session.myId);
    lastCount = null;
    goShownAt = 0;
    $('coach').classList.remove('hidden');
    $('coach').innerHTML = coachText(data.mode);
    clearTimeout(coachTimer);
    coachTimer = setTimeout(() => $('coach').classList.add('hidden'), 14000);
    show('race');
  });
  socket.on('state', (snap) => {
    lastSnap = snap;
    World.pushState(snap);
    if (snap.phase === 'countdown' && snap.count !== lastCount) {
      lastCount = snap.count;
      audio.ensure();
      if (snap.count > 0) audio.tone(440 + (3 - snap.count) * 80, 0.12, 0.05);
    }
    if (snap.phase === 'racing' && goShownAt === 0) {
      goShownAt = performance.now();
      audio.tone(660, 0.2, 0.06);
    }
  });
  socket.on('results', (data) => renderResults(data));
  socket.on('left', () => {
    sessionStorage.removeItem('pr-token');
    sessionStorage.removeItem('pr-code');
    editing = false;
    $('save-row').hidden = true;
    $('create').hidden = false;
    $('join').hidden = false;
    show('garage');
    if (session.spec) World.setPreview(session.spec);
  });
}

function setupUi() {
  $('name').value = localStorage.getItem('pr-name') || '';
  $('prompt').value = localStorage.getItem('pr-prompt') || DEFAULT_PROMPT;
  const params = new URLSearchParams(location.search);
  const invited = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (invited) {
    $('code').value = invited;
    $('invite').hidden = false;
    $('invite').textContent = 'You are joining room ' + invited + '. Build a car, enter your name, then press Join room.';
  }
  const chips = $('chips');
  EXAMPLES.forEach((text) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text.split(' ').slice(0, 3).join(' ');
    b.title = text;
    b.addEventListener('click', () => {
      $('prompt').value = text;
      session.salt = 0;
      rebuild(true);
    });
    chips.appendChild(b);
  });

  $('build').addEventListener('click', () => rebuild(true));
  $('reroll').addEventListener('click', () => {
    session.salt += 1;
    rebuild(true);
  });
  ['wing', 'glow', 'wheels'].forEach((id) => {
    $(id).addEventListener('change', () => rebuild(false));
  });
  $('prompt').addEventListener('input', () => {
    clearTimeout(setupUi.debounce);
    setupUi.debounce = setTimeout(() => rebuild(true), 280);
  });
  $('create').addEventListener('click', () => {
    audio.ensure();
    if (!$('name').value.trim()) $('name').value = 'Driver';
    persist();
    socket.emit('create', carPayload());
  });
  $('join').addEventListener('click', () => {
    audio.ensure();
    if (!$('name').value.trim()) $('name').value = 'Driver';
    const code = $('code').value.trim();
    if (code.length < 4) return toast('Enter the 4-character room code.');
    persist();
    socket.emit('join', Object.assign(carPayload(), { code: code }));
  });
  $('code').addEventListener('input', () => {
    $('code').value = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });
  $('save-car').addEventListener('click', () => {
    persist();
    socket.emit('car', carPayload());
  });
  $('start').addEventListener('click', () => socket.emit('start'));
  $('leave').addEventListener('click', () => socket.emit('leave'));
  $('leave-2').addEventListener('click', () => socket.emit('leave'));
  $('edit').addEventListener('click', () => {
    editing = true;
    $('save-row').hidden = false;
    $('create').hidden = true;
    $('join').hidden = true;
    show('garage');
    if (session.spec) World.setPreview(session.spec);
  });
  $('rematch').addEventListener('click', () => socket.emit('rematch'));
  $('copy-code').addEventListener('click', () => copyText(session.code || ''));
  $('copy-link').addEventListener('click', () => copyText(session.joinUrl || ''));
  $('mute').addEventListener('click', () => {
    muted = !muted;
    $('mute').textContent = muted ? 'Sound off' : 'Sound on';
    if (!muted) audio.ensure();
    else if (audio.gain) audio.gain.gain.value = 0;
  });
  $('touch-toggle').addEventListener('click', () => {
    touchOn = !touchOn;
    syncTouch();
  });
  $('coach').addEventListener('click', () => $('coach').classList.add('hidden'));
  document.addEventListener('pointerdown', () => audio.ensure(), { passive: true });
}

function copyText(text) {
  if (!text) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('Copied')).catch(() => toast(text));
  } else toast(text);
}

function loop(now) {
  const dt = Math.min(0.05, (now - (loop.last || now)) / 1000);
  loop.last = now;
  World.frame(dt);
  paintHud();
  const screen = document.body.dataset.screen;
  const me = World.readLocal();
  audio.engine(me ? me.speed : 0, me && me.nitroOn, screen === 'race' && me && !me.wrecked && !me.finished);
  requestAnimationFrame(loop);
}

function boot() {
  try {
    if (!window.THREE || !window.PromptRace || typeof World === 'undefined') throw new Error('missing');
    World.init($('view'));
    World.setInput(currentInput);
    World.onHit = () => {
      audio.hit();
      hitFlash = 1;
    };
    $('boot').hidden = true;
  } catch (err) {
    console.error(err);
    $('boot').textContent = 'This browser could not start the 3D garage. ' + (err && err.message ? err.message : '');
    return;
  }
  session.myId = sessionStorage.getItem('pr-id') || '';
  setupUi();
  setupInput();
  setupNet();
  rebuild(true);
  show('garage');
  setInterval(() => {
    const screen = document.body.dataset.screen;
    if (screen === 'race') socket.volatile.emit('input', currentInput());
  }, 50);
  requestAnimationFrame(loop);
}

boot();
