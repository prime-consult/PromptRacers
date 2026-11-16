(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PromptRace = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANES = [-5.4, -1.8, 1.8, 5.4];
  const ROAD_LIMIT = 7.15;
  const MAX_PLAYERS = 8;

  const MODES = {
    street: {
      id: 'street',
      label: 'Street Race',
      blurb: '2.6 km through city traffic. First car across the line wins.',
      length: 2600,
      traffic: 18,
      survival: false,
      timeLimit: 0,
    },
    rush: {
      id: 'rush',
      label: 'Traffic Rush',
      blurb: 'Shorter highway, thicker traffic, same rule: finish first.',
      length: 2200,
      traffic: 30,
      survival: false,
      timeLimit: 0,
    },
    survival: {
      id: 'survival',
      label: 'Survival',
      blurb: '75 seconds. Farthest survivor wins. A wreck ranks last.',
      length: 9000,
      traffic: 26,
      survival: true,
      timeLimit: 75,
    },
  };

  const TRAFFIC_DIMS = {
    sedan: { len: 4.5, wid: 1.85 },
    sport: { len: 4.45, wid: 1.9 },
    van: { len: 5.3, wid: 2.08 },
    truck: { len: 8.0, wid: 2.45 },
  };

  const TYPE_LABEL = {
    supercar: 'Supercar',
    hypercar: 'Hypercar',
    drift: 'Drift car',
    classic: 'Classic',
    motorcycle: 'Motorcycle',
    truck: 'Monster truck',
    suv: 'SUV',
    van: 'Van',
  };

  const BASE = {
    supercar: { accel: 24, top: 84, handling: 0.74, mass: 1450, fragility: 1, len: 4.55, wid: 1.95 },
    hypercar: { accel: 28, top: 92, handling: 0.7, mass: 1390, fragility: 1.05, len: 4.7, wid: 2.02 },
    drift: { accel: 23, top: 78, handling: 0.9, mass: 1310, fragility: 0.96, len: 4.4, wid: 1.88 },
    classic: { accel: 18, top: 74, handling: 0.64, mass: 1580, fragility: 0.9, len: 4.8, wid: 1.9 },
    motorcycle: { accel: 27, top: 83, handling: 0.95, mass: 230, fragility: 1.38, len: 2.25, wid: 0.78 },
    truck: { accel: 15, top: 68, handling: 0.46, mass: 2800, fragility: 0.66, len: 5.8, wid: 2.25 },
    suv: { accel: 17, top: 73, handling: 0.56, mass: 2140, fragility: 0.78, len: 4.9, wid: 2.05 },
    van: { accel: 14, top: 66, handling: 0.5, mass: 2400, fragility: 0.74, len: 5.3, wid: 2.05 },
  };

  const ENGINE_MOD = {
    'V12 Twin Turbo': { accel: 2, top: 4, hp: 70 },
    'V10': { accel: 1.5, top: 2, hp: 40 },
    'V8 Twin Turbo': { accel: 1, top: 1, hp: 20 },
    'V6 Turbo': { accel: 0, top: 0, hp: 0 },
    'Turbo Inline-4': { accel: -1, top: -3, hp: -20 },
    'Twin Rotor': { accel: 1, top: 0, hp: 10 },
    'Dual Motor Electric': { accel: 5, top: 2, hp: 30 },
    'Hybrid V8': { accel: 2, top: 1, hp: 15 },
    'Twin Turbo Diesel': { accel: -1, top: -4, hp: -40 },
  };

  const COLOR_WORDS = [
    ['midnight', 0x0b1020],
    ['burgundy', 0x6e1430],
    ['turquoise', 0x1ad1c6],
    ['magenta', 0xff2bd6],
    ['crimson', 0xdc143c],
    ['ivory', 0xf4ead8],
    ['silver', 0xc5ccd6],
    ['orange', 0xff6a00],
    ['yellow', 0xffc400],
    ['purple', 0x7a3cff],
    ['violet', 0x8a4dff],
    ['black', 0x121212],
    ['white', 0xf2f2f2],
    ['green', 0x1db954],
    ['lime', 0xc6ff3a],
    ['gold', 0xd4a017],
    ['blue', 0x1d4dff],
    ['cyan', 0x19e0ff],
    ['pink', 0xff4f93],
    ['red', 0xd0122d],
    ['grey', 0x8d95a3],
    ['gray', 0x8d95a3],
    ['navy', 0x172a6e],
    ['teal', 0x128f8a],
    ['copper', 0xb87333],
    ['bronze', 0x8a5a32],
    ['chrome', 0xe6ebf2],
    ['brown', 0x7a4b2b],
    ['sort', 0x121212],
    ['hvid', 0xf2f2f2],
    ['grøn', 0x1db954],
    ['lilla', 0x7a3cff],
    ['blå', 0x1d4dff],
    ['gul', 0xffc400],
    ['rød', 0xd0122d],
  ];

  const ADJ = ['Night', 'Apex', 'Velvet', 'Ion', 'Chrome', 'Ghost', 'Royal', 'Nova', 'Shadow', 'Pulse', 'Metro', 'Rapid', 'Silent', 'Atomic', 'Lunar', 'Neon', 'Obsidian', 'Solar', 'Turbo', 'Zero'];
  const NOUN = ['Phantom', 'Vector', 'Comet', 'Reaper', 'Kaiser', 'Monarch', 'Wraith', 'Spark', 'Lance', 'Drift', 'Hollow', 'Cinder', 'Orbit', 'Raptor', 'Mirage', 'Sable', 'Forge', 'Viper', 'Halo', 'Axiom'];
  const SUFFIX = ['', ' X', ' R', ' GT', ' S', ' Z'];

  function clamp(v, a, b) {
    if (!Number.isFinite(v)) v = 0;
    return Math.max(a, Math.min(b, v));
  }

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function round(v, n) {
    const p = Math.pow(10, n || 0);
    return Math.round(v * p) / p;
  }

  function findColors(q) {
    const found = [];
    for (const [name, hex] of COLOR_WORDS) {
      const re = new RegExp('(?:^|[^a-z0-9æøå])' + name + '(?:[^a-z0-9æøå]|$)', 'i');
      const m = q.match(re);
      if (m) found.push({ i: m.index, name, hex });
    }
    found.sort((a, b) => a.i - b.i || b.name.length - a.name.length);
    const unique = [];
    for (const c of found) {
      if (unique.some((u) => u.hex === c.hex)) continue;
      unique.push(c);
    }
    return unique;
  }

  function complement(hex) {
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    const max = Math.max(r, g, b);
    if (max < 50) return 0xc6ff3a;
    if (b >= r && b >= g) return 0xff2bd6;
    if (r >= g && r >= b) return 0x19e0ff;
    return 0xff2bd6;
  }

  function detectType(q) {
    if (/motor\s*cycle|\bbike\b|motorbike|motorcykel/.test(q)) return 'motorcycle';
    if (/monster|pickup|semi|lorry|\btruck\b|lastbil/.test(q)) return 'truck';
    if (/\bvan\b|minivan|varevogn/.test(q)) return 'van';
    if (/\bsuv\b|crossover|\bwagon\b/.test(q)) return 'suv';
    if (/hyper|proto|formula|bugatti|koenig/.test(q)) return 'hypercar';
    if (/drift|jdm|silvia|180sx|rx-?7|ae86|chaser|supra|skyline|240sx|\bbrz\b|miata/.test(q)) return 'drift';
    if (/classic|vintage|196\d|197\d|mustang|beetle|impala|cadillac/.test(q)) return 'classic';
    return 'supercar';
  }

  function detectEngine(q, type) {
    if (/electric|tesla|\bev\b|battery|dual motor|elektrisk/.test(q)) return 'Dual Motor Electric';
    if (/diesel/.test(q)) return 'Twin Turbo Diesel';
    if (/rotary|wankel|rx-?7|rx-?8/.test(q)) return 'Twin Rotor';
    if (/hybrid/.test(q)) return 'Hybrid V8';
    if (/v12|v-12/.test(q)) return 'V12 Twin Turbo';
    if (/v10|v-10/.test(q)) return 'V10';
    if (/v6|v-6/.test(q)) return 'V6 Turbo';
    if (/inline-?4|\bi4\b|four cylinder|4 cylinder|4-cylinder/.test(q)) return 'Turbo Inline-4';
    if (/v8|v-8/.test(q)) return 'V8 Twin Turbo';
    if (type === 'motorcycle') return 'Turbo Inline-4';
    if (type === 'truck' || type === 'van') return 'Twin Turbo Diesel';
    if (type === 'drift') return 'Turbo Inline-4';
    return 'V8 Twin Turbo';
  }

  function designFromPrompt(prompt, salt) {
    const raw = String(prompt || '').replace(/[\u0000-\u001F]/g, '').trim().slice(0, 240);
    const text = raw || 'A black supercar with a V8 engine and lime underglow';
    const q = text.toLowerCase();
    const tune = Number.isFinite(Number(salt)) ? Math.max(0, Math.floor(Number(salt))) : 0;
    const nameHash = hashStr(q);
    const tuneHash = hashStr(q + '|' + tune);
    const type = detectType(q);
    const engine = detectEngine(q, type);
    const colors = findColors(q);
    let paint = colors.length ? colors[0].hex : [0x121212, 0xe8e8ee, 0xc1121f, 0xf5c400, 0x1636c4, 0xb6ff2e][nameHash % 6];
    let accent = colors.length > 1 ? colors[1].hex : complement(paint);
    const wheelPhrase = q.match(/(midnight|burgundy|turquoise|magenta|crimson|ivory|silver|orange|yellow|purple|violet|black|white|green|lime|gold|blue|cyan|pink|red|grey|gray|navy|teal|copper|bronze|chrome|brown|sort|hvid|grøn|lilla)\s+(wheels|rims|underglow|neon|glow)/);
    if (wheelPhrase) {
      const hit = COLOR_WORDS.find((c) => c[0] === wheelPhrase[1]);
      if (hit) accent = hit[1];
    }

    let finish = 'gloss';
    if (/matte|satin|flat black/.test(q)) finish = 'matte';
    if (/carbon/.test(q)) finish = 'carbon';
    if (/\bchrome\b|\bpolish/.test(q) && !/wheels|rims/.test(q)) finish = 'chrome';

    const finishLook = {
      gloss: { metalness: 0.84, roughness: 0.22 },
      matte: { metalness: 0.12, roughness: 0.74 },
      chrome: { metalness: 1, roughness: 0.07 },
      carbon: { metalness: 0.62, roughness: 0.35 },
    }[finish];

    if (finish === 'carbon') {
      paint = mixHex(paint, 0x161616, 0.72);
    }

    const glow = /glow|underglow|neon|cyber|futur|tron/.test(q);
    let wheels = 'alloy';
    if (/deep dish|deepdish/.test(q)) wheels = 'deep';
    else if (glow || /neon/.test(q)) wheels = 'neon';
    const wing = /spoiler|\bwing\b|\bgt\b/.test(q) || type === 'supercar' || type === 'hypercar' || type === 'drift';
    const stripe = /stripe|livery|decal|racing/.test(q) || type === 'drift' || finish === 'carbon';

    const base = BASE[type];
    const mod = ENGINE_MOD[engine];
    const j = ((tuneHash % 1000) / 1000) - 0.5;
    const accel = clamp(base.accel + mod.accel + j * 1.1, 12, 40);
    const top = clamp(base.top + mod.top + j * 1.2, 58, 102);
    const handling = clamp(base.handling + j * 0.03, 0.38, 1);
    let hp = Math.round(180 + accel * 18 + mod.hp);
    hp = clamp(hp, 160, 1100);

    const quoted = text.match(/"([^"]{2,28})"|'([^']{2,28})'|called\s+([A-Za-z0-9\u00C0-\u024F][\w\u00C0-\u024F \-]{1,26})/);
    const codename = quoted
      ? String(quoted[1] || quoted[2] || quoted[3]).trim()
      : ADJ[nameHash % ADJ.length] + ' ' + NOUN[(nameHash >>> 8) % NOUN.length] + SUFFIX[(nameHash >>> 16) % SUFFIX.length];

    const fragility = base.fragility;
    const armor = fragility < 0.85 ? 'Armored' : fragility > 1.15 ? 'Fragile' : 'Balanced';

    return {
      name: codename,
      type,
      typeLabel: TYPE_LABEL[type],
      engine,
      paint,
      accent,
      finish,
      metalness: finishLook.metalness,
      roughness: finishLook.roughness,
      glow,
      wing,
      wheels,
      stripe,
      livery: (nameHash % 98) + 1,
      armor,
      prompt: text,
      stats: {
        accel,
        top,
        handling,
        fragility,
        len: base.len,
        wid: base.wid,
        mass: base.mass,
      },
      display: {
        hp,
        topKmh: Math.round(top * 3.6),
        accelScore: (clamp((accel - 12) / 2.4, 1, 10)).toFixed(1),
        handlingScore: (handling * 10).toFixed(1),
        weight: base.mass,
      },
    };
  }

  function mixHex(a, b, t) {
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bl = Math.round(ab + (bb - ab) * t);
    return (r << 16) | (g << 8) | bl;
  }

  function applyStyle(spec, style) {
    if (!spec) return spec;
    if (!style || typeof style !== 'object') return spec;
    if (typeof style.wing === 'boolean') spec.wing = style.wing;
    if (typeof style.glow === 'boolean') spec.glow = style.glow;
    if (style.wheels === 'alloy' || style.wheels === 'neon' || style.wheels === 'deep') spec.wheels = style.wheels;
    return spec;
  }

  function smooth01(t) {
    t = clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function bendCurvature(u, dir) {
    const bends = [
      [0.18, 0.36, 0.00205],
      [0.50, 0.68, -0.00225],
      [0.78, 0.92, 0.00185],
    ];
    let k = 0;
    for (let i = 0; i < bends.length; i++) {
      const a = bends[i][0];
      const b = bends[i][1];
      const mag = bends[i][2] * dir;
      const fade = 0.045;
      const enter = smooth01((u - (a - fade)) / (fade * 2));
      const exit = 1 - smooth01((u - (b - fade)) / (fade * 2));
      k += mag * enter * exit;
    }
    return k;
  }

  function createTrack(seed, length) {
    const rand = mulberry32(seed >>> 0);
    const dir = rand() < 0.5 ? -1 : 1;
    const count = Math.max(48, Math.round(length / 4));
    const step = length / count;
    const pts = [];
    let x = 0;
    let z = 0;
    let h = 0;
    for (let i = 0; i <= count; i++) {
      const s = i * step;
      const u = length > 0 ? s / length : 0;
      if (i > 0) {
        h += bendCurvature(u, dir) * step;
        x += Math.sin(h) * step;
        z += Math.cos(h) * step;
      }
      const y = Math.sin(Math.min(1, u) * Math.PI) * 2.2;
      pts.push({ x, y, z, h });
    }
    return { seed: seed >>> 0, length, step, pts };
  }

  function poseAt(track, s, lateral) {
    const count = track.pts.length - 1;
    const maxS = track.length;
    if (s >= maxS) {
      const last = track.pts[count];
      const ds = s - maxS;
      return {
        x: last.x + Math.sin(last.h) * ds + Math.cos(last.h) * lateral,
        y: last.y,
        z: last.z + Math.cos(last.h) * ds - Math.sin(last.h) * lateral,
        h: last.h,
        fx: Math.sin(last.h),
        fz: Math.cos(last.h),
      };
    }
    const f = Math.max(0, Math.min(count, s / track.step));
    const i = Math.min(count - 1, Math.floor(f));
    const t = Math.min(1, f - i);
    const a = track.pts[i];
    const b = track.pts[i + 1];
    const h = a.h + (b.h - a.h) * t;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    return {
      x: x + Math.cos(h) * lateral,
      y,
      z: z - Math.sin(h) * lateral,
      h,
      fx: Math.sin(h),
      fz: Math.cos(h),
    };
  }

  function gridSlot(index) {
    const row = Math.floor(index / 4);
    const col = index % 4;
    return { s: 22 - row * 11, lateral: LANES[col] };
  }

  function cleanInput(raw) {
    return {
      steer: clamp(Number(raw && raw.steer) || 0, -1, 1),
      brake: clamp(Number(raw && raw.brake) || 0, 0, 1),
      nitro: !!(raw && raw.nitro),
    };
  }

  function placeGrid(players) {
    players.forEach((p, i) => {
      const g = gridSlot(i);
      p.s = g.s;
      p.lateral = g.lateral;
      p.speed = 0;
      p.nitro = 1;
      p.nitroOn = false;
      p.damage = 0;
      p.drift = 0;
      p.finished = false;
      p.finishTime = null;
      p.wrecked = false;
      p.wreckedAt = 0;
      p.ghost = false;
      p.rank = i + 1;
      p.hitSeq = 0;
      p.draft = false;
      p.topRecord = 0;
      p.dnf = false;
      p.steerVisual = 0;
      p.scrape = 0;
      p.cooldowns = {};
      p.input = { steer: 0, brake: 0, nitro: false };
      p.len = p.spec.stats.len;
      p.wid = p.spec.stats.wid;
    });
  }

  function rollSpeed(kind) {
    if (kind === 'sport') return 34 + Math.random() * 14;
    if (kind === 'truck') return 16 + Math.random() * 8;
    if (kind === 'van') return 20 + Math.random() * 8;
    return 24 + Math.random() * 12;
  }

  function createTraffic(room) {
    const mode = MODES[room.mode] || MODES.street;
    const list = [];
    const kinds = ['sedan', 'sedan', 'sport', 'sedan', 'van', 'sport', 'truck'];
    const count = mode.traffic;
    const s0 = 280;
    const span = mode.survival ? 1700 : Math.max(400, room.length - s0 - 180);
    for (let i = 0; i < count; i++) {
      const kind = kinds[i % kinds.length];
      const dims = TRAFFIC_DIMS[kind];
      list.push({
        id: 't' + i,
        kind,
        s: s0 + (count <= 1 ? 0 : (i / (count - 1)) * span),
        lateral: LANES[i % 4],
        speed: rollSpeed(kind),
        len: dims.len,
        wid: dims.wid,
        seed: (room.seed + i * 131) >>> 0,
        parked: false,
      });
    }
    for (let i = 4; i + 3 < list.length; i += 7) {
      if (!mode.survival && list[i].s > room.length - 240) break;
      const open = Math.abs(i + (room.seed % 4)) % 4;
      const s = list[i].s;
      const wallSpeed = 22 + (i % 4) * 2;
      for (let k = 0; k < 4; k++) {
        const car = list[i + k];
        if (!car) break;
        if (k === open) {
          car.s = s + 20;
          car.lateral = LANES[open];
          continue;
        }
        car.s = s;
        car.lateral = LANES[k];
        car.speed = wallSpeed;
      }
    }
    return list;
  }

  function decayCooldowns(p, dt) {
    const c = p.cooldowns;
    if (!c) return;
    for (const k of Object.keys(c)) {
      c[k] -= dt;
      if (c[k] <= 0) delete c[k];
    }
  }

  function sideOf(aLat, bLat, key) {
    const d = aLat - bLat;
    if (Math.abs(d) > 0.001) return Math.sign(d);
    return (hashStr(key) & 1) ? 1 : -1;
  }

  function overlap(a, b) {
    const len = ((a.len || 4.4) + (b.len || 4.4)) * 0.42;
    const wid = ((a.wid || 1.85) + (b.wid || 1.85)) * 0.48;
    return Math.abs(a.s - b.s) < len && Math.abs(a.lateral - b.lateral) < wid;
  }

  function integrateMotion(p, dt, predict) {
    const st = p.spec.stats;
    const input = p.input || { steer: 0, brake: 0, nitro: false };
    const brake = clamp(input.brake, 0, 1);
    const steer = clamp(input.steer, -1, 1);
    const damageMul = 1 - clamp(p.damage, 0, 1) * 0.42;

    let nitroOn = false;
    if (input.nitro && p.nitro > 0.02 && brake < 0.2 && p.speed > 8) {
      nitroOn = true;
      p.nitro = Math.max(0, p.nitro - dt * 0.34);
    } else {
      p.nitro = Math.min(1, p.nitro + dt * 0.085);
    }
    p.nitroOn = nitroOn;
    p.steerVisual = steer;

    let top = st.top * (nitroOn ? 1.14 : 1) * damageMul;
    if (p.draft) top *= 1.05;
    top = Math.min(top, 120);

    if (brake > 0.12) {
      p.speed -= (20 + brake * 30) * dt;
    } else if (p.speed < top) {
      const accel = st.accel * damageMul * (nitroOn ? 1.35 : 1);
      const rate = accel * (1 - (p.speed / Math.max(top, 1)) * 0.35);
      p.speed += rate * dt;
      if (p.speed > top) p.speed = top;
    } else {
      p.speed -= (p.speed - top) * Math.min(1, dt * 1.6);
    }
    p.speed -= p.speed * p.speed * 0.00008 * dt;
    if (p.speed < 0) p.speed = 0;

    const speedFactor = Math.min(1, p.speed / 16);
    const steerRate = (5.2 + st.handling * 7.2) * speedFactor * (1 + brake * 0.3);
    p.lateral += steer * steerRate * dt;

    const limit = ROAD_LIMIT;
    if (p.lateral > limit || p.lateral < -limit) {
      p.lateral = clamp(p.lateral, -limit, limit);
      p.speed -= p.speed * Math.min(0.45, dt * 2.4);
      p.scrape = (p.scrape || 0) + dt;
    } else if (Math.abs(p.lateral) > limit - 0.65) {
      p.speed -= dt * 8;
      p.scrape = Math.max(0, (p.scrape || 0) - dt);
    } else {
      p.scrape = Math.max(0, (p.scrape || 0) - dt);
    }
    if (p.scrape > 0.45) {
      p.speed *= 0.92;
      if (!predict) {
        p.damage = Math.min(1, p.damage + 0.07);
        p.hitSeq = (p.hitSeq || 0) + 1;
      }
      p.scrape = 0;
    }

    p.s += p.speed * dt;
    if (p.s < 0) {
      p.s = 0;
      p.speed = 0;
    }

    if (!predict && Math.abs(steer) > 0.55 && p.speed > 24 && brake < 0.55) {
      p.drift += Math.abs(steer) * p.speed * dt * 0.045 * (0.65 + st.handling);
    }
    if (p.speed > (p.topRecord || 0)) p.topRecord = p.speed;
  }

  function resolveTraffic(p, traffic, predict) {
    if (!p || p.ghost || p.finished || p.wrecked) return;
    if (!p.cooldowns) p.cooldowns = {};
    for (const t of traffic) {
      if (!t || t.parked || t.speed <= 0) continue;
      if ((p.cooldowns[t.id] || 0) > 0) continue;
      if (!overlap(p, t)) continue;
      const heavy = t.kind === 'truck' || t.kind === 'van';
      p.speed *= heavy ? 0.48 : 0.6;
      const side = sideOf(p.lateral, t.lateral, p.id + ':' + t.id);
      p.lateral = clamp(p.lateral + side * (heavy ? 1.45 : 1.05), -ROAD_LIMIT, ROAD_LIMIT);
      if (!predict) {
        const frag = (p.spec && p.spec.stats && p.spec.stats.fragility) || 1;
        p.damage = Math.min(1, p.damage + (heavy ? 0.26 : 0.2) * frag);
        p.hitSeq = (p.hitSeq || 0) + 1;
        t.lateral = clamp(t.lateral - side * 0.3, -ROAD_LIMIT, ROAD_LIMIT);
        t.speed *= 0.94;
      }
      p.cooldowns[t.id] = 0.9;
    }
  }

  function separatePlayers(players) {
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i];
        const b = players[j];
        if (a.ghost || b.ghost || a.finished || b.finished || a.wrecked || b.wrecked) continue;
        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        if ((a.cooldowns[key] || 0) > 0) continue;
        if (!overlap(a, b)) continue;
        const side = sideOf(a.lateral, b.lateral, key);
        a.lateral = clamp(a.lateral + side * 0.75, -ROAD_LIMIT, ROAD_LIMIT);
        b.lateral = clamp(b.lateral - side * 0.75, -ROAD_LIMIT, ROAD_LIMIT);
        a.speed *= 0.93;
        b.speed *= 0.93;
        a.cooldowns[key] = 0.35;
        b.cooldowns[key] = 0.35;
      }
    }
  }

  function updateDraft(room) {
    for (const p of room.players) {
      p.draft = false;
      if (p.finished || p.wrecked || p.ghost) continue;
      for (const o of room.players) {
        if (o === p || o.ghost) continue;
        const ahead = o.s - p.s;
        if (ahead > 1.5 && ahead < 15 && Math.abs(o.lateral - p.lateral) < 1.65) {
          p.draft = true;
          break;
        }
      }
    }
  }

  function assignRanks(room) {
    const survival = !!(MODES[room.mode] && MODES[room.mode].survival);
    const arr = room.players.slice();
    arr.sort((a, b) => {
      if (survival) {
        if (!!a.wrecked !== !!b.wrecked) return a.wrecked ? 1 : -1;
        if (b.s !== a.s) return b.s - a.s;
        return (b.drift || 0) - (a.drift || 0);
      }
      if (!!a.finished !== !!b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
      if (!!a.wrecked !== !!b.wrecked) return a.wrecked ? 1 : -1;
      if (b.s !== a.s) return b.s - a.s;
      return (b.drift || 0) - (a.drift || 0);
    });
    arr.forEach((p, i) => {
      p.rank = i + 1;
    });
  }

  function recycleTraffic(room) {
    const mode = MODES[room.mode] || MODES.street;
    let minS = Infinity;
    let maxS = 0;
    for (const p of room.players) {
      if (p.s < minS) minS = p.s;
      if (p.s > maxS) maxS = p.s;
    }
    if (!Number.isFinite(minS)) return;
    const gap = Math.max(34, (mode.survival ? 115 : room.mode === 'rush' ? 72 : 100) - (room.difficulty || 0) * 55);
    for (const t of room.traffic) {
      if (t.parked) continue;
      if (t.s >= minS - 120 && t.s <= room.length + 40) continue;
      let ns = maxS + 60 + Math.random() * gap;
      if (!mode.survival && ns > room.length - 40) {
        t.parked = true;
        t.speed = 0;
        t.s = -900;
        continue;
      }
      t.s = ns;
      t.lateral = pickLane(room.traffic, ns, t.id);
      t.speed = rollSpeed(t.kind);
    }
  }

  function pickLane(traffic, s, selfId) {
    const options = LANES.slice();
    for (let i = options.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = options[i];
      options[i] = options[j];
      options[j] = tmp;
    }
    for (const lane of options) {
      const blocked = traffic.some((t) => t.id !== selfId && !t.parked && Math.abs(t.s - s) < 16 && Math.abs(t.lateral - lane) < 2.2);
      if (!blocked) return lane;
    }
    return options[0];
  }

  function stepRoom(room, dt, now) {
    if (!room || room.phase !== 'racing') return;
    const mode = MODES[room.mode] || MODES.street;
    const elapsed = Math.max(0, (now - room.startedAt) / 1000);
    room.difficulty = mode.survival ? clamp(elapsed / mode.timeLimit, 0, 1) : (room.mode === 'rush' ? 0.85 : 0.35);
    updateDraft(room);

    const sub = 2;
    const h = dt / sub;
    for (let n = 0; n < sub; n++) {
      for (const t of room.traffic) {
        if (!t.parked) t.s += t.speed * h;
      }
      for (const p of room.players) {
        decayCooldowns(p, h);
        if (p.finished || p.wrecked) {
          p.speed = 0;
          p.nitroOn = false;
          continue;
        }
        integrateMotion(p, h, false);
        resolveTraffic(p, room.traffic, false);
        if (!mode.survival && p.s >= room.length) {
          p.s = room.length;
          p.speed = 0;
          p.finished = true;
          p.finishTime = now - room.startedAt;
          p.nitroOn = false;
          if (!room.firstFinishAt) room.firstFinishAt = now;
        }
        if (p.damage >= 1 && !p.wrecked) {
          p.damage = 1;
          p.wrecked = true;
          p.wreckedAt = now;
          p.speed = 0;
          p.hitSeq = (p.hitSeq || 0) + 1;
          if (!mode.survival) p.dnf = true;
        }
      }
      separatePlayers(room.players);
    }

    for (const p of room.players) {
      if (p.wrecked && !p.ghost && p.wreckedAt && now - p.wreckedAt > 3500) p.ghost = true;
    }
    recycleTraffic(room);
    assignRanks(room);
  }

  function raceOver(room, now) {
    if (!room || room.phase !== 'racing') return false;
    const mode = MODES[room.mode] || MODES.street;
    if (mode.survival) {
      if (now - room.startedAt >= mode.timeLimit * 1000) return true;
      if (room.players.length && room.players.every((p) => p.wrecked)) return true;
      return false;
    }
    if (room.players.length && room.players.every((p) => p.finished || p.wrecked)) return true;
    if (room.firstFinishAt && now - room.firstFinishAt > 30000) return true;
    if (now - room.startedAt > 240000) return true;
    return false;
  }

  function snapshot(room, now) {
    return {
      phase: room.phase,
      mode: room.mode,
      length: room.length,
      seed: room.seed,
      t: now,
      elapsed: room.phase === 'racing' ? Math.max(0, now - room.startedAt) : 0,
      count: room.phase === 'countdown' ? Math.max(0, Math.ceil((room.goAt - now) / 1000)) : 0,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        s: round(p.s, 2),
        lateral: round(p.lateral, 3),
        speed: round(p.speed, 2),
        nitro: round(p.nitro, 3),
        nitroOn: !!p.nitroOn,
        damage: round(p.damage, 3),
        drift: Math.round(p.drift || 0),
        finished: !!p.finished,
        finishTime: p.finishTime,
        wrecked: !!p.wrecked,
        ghost: !!p.ghost,
        rank: p.rank || 1,
        hitSeq: p.hitSeq || 0,
        steer: round(p.steerVisual || 0, 2),
        draft: !!p.draft,
        dnf: !!p.dnf,
        top: round(p.topRecord || 0, 2),
        connected: p.connected !== false,
      })),
      traffic: room.traffic
        .filter((t) => !t.parked && t.s > -100 && t.s < room.length + 80)
        .map((t) => ({
          id: t.id,
          s: round(t.s, 1),
          lateral: round(t.lateral, 2),
          kind: t.kind,
          seed: t.seed,
          speed: round(t.speed, 1),
        })),
    };
  }

  function results(room) {
    assignRanks(room);
    const survival = !!(MODES[room.mode] && MODES[room.mode].survival);
    return {
      mode: room.mode,
      hostId: room.hostId,
      survival,
      players: room.players
        .map((p) => ({
          id: p.id,
          name: p.name,
          car: p.spec.name,
          type: p.spec.typeLabel,
          paint: p.spec.paint,
          rank: p.rank,
          finished: !!p.finished,
          finishTime: p.finishTime,
          wrecked: !!p.wrecked,
          dnf: survival ? false : !p.finished,
          distance: Math.round(p.s),
          top: p.topRecord || 0,
          drift: Math.round(p.drift || 0),
        }))
        .sort((a, b) => a.rank - b.rank),
    };
  }

  return {
    LANES,
    ROAD_LIMIT,
    MAX_PLAYERS,
    MODES,
    TRAFFIC_DIMS,
    clamp,
    hashStr,
    mulberry32,
    designFromPrompt,
    applyStyle,
    createTrack,
    poseAt,
    gridSlot,
    cleanInput,
    placeGrid,
    createTraffic,
    integrateMotion,
    resolveTraffic,
    stepRoom,
    raceOver,
    snapshot,
    results,
    assignRanks,
  };
});
