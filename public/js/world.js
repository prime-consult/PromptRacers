'use strict';

const World = (() => {
  const geoCache = Object.create(null);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  let scene;
  let camera;
  let hemi;
  let sun;
  let mode = 'boot';
  let track = null;
  let myId = null;
  let local = null;
  let snap = null;
  let snapAt = 0;
  let shake = 0;
  let previewRoot = null;
  let raceRoot = null;
  let previewKey = '';
  let previewAngle = 0.8;
  let camPos = null;
  let camLook = null;
  let camReady = false;
  let inputFn = function () { return { steer: 0, brake: 0, nitro: false }; };
  let cars = new Map();
  let trafficMeshes = new Map();
  let remote = new Map();
  let stars = null;
  let beamMat = null;

  function geoBox(w, h, d) {
    const k = 'b' + w + '|' + h + '|' + d;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.BoxGeometry(w, h, d);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function geoCyl(r, h, n) {
    const k = 'c' + r + '|' + h + '|' + n;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.CylinderGeometry(r, r, h, n);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function geoCone(r, h) {
    const k = 'k' + r + '|' + h;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.ConeGeometry(r, h, 10);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function geoSphere(r) {
    const k = 's' + r;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.SphereGeometry(r, 16, 12);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function geoPlane(w, h) {
    const k = 'p' + w + '|' + h;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.PlaneGeometry(w, h);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function geoCircle(r) {
    const k = 'o' + r;
    if (!geoCache[k]) {
      geoCache[k] = new THREE.CircleGeometry(r, 48);
      geoCache[k].userData.keep = true;
    }
    return geoCache[k];
  }

  function disposeNode(obj) {
    const mats = new Set();
    const geos = new Set();
    obj.traverse((o) => {
      if (o.geometry && !o.geometry.userData.keep) geos.add(o.geometry);
      const list = o.material ? [].concat(o.material) : [];
      list.forEach((m) => {
        if (m && !m.userData.keep) mats.add(m);
      });
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => {
      if (m.map && !m.map.userData.keep) m.map.dispose();
      m.dispose();
    });
  }

  function css(hex) {
    return '#' + (hex >>> 0).toString(16).padStart(6, '0');
  }

  function matPaint(spec) {
    const chrome = spec.finish === 'chrome';
    const color = new THREE.Color(spec.paint);
    const emissive = color.clone().lerp(new THREE.Color(0xd5dde8), chrome ? 0.04 : 0.28);
    return new THREE.MeshPhysicalMaterial({
      color: color,
      emissive: emissive,
      emissiveIntensity: chrome ? 0.06 : 0.42,
      metalness: chrome ? 1 : 0.42,
      roughness: chrome ? 0.1 : 0.36,
      clearcoat: chrome ? 1 : 0.55,
      clearcoatRoughness: 0.22,
    });
  }

  function matGlass() {
    return new THREE.MeshStandardMaterial({
      color: 0xd5e6f2,
      metalness: 0.7,
      roughness: 0.08,
      transparent: true,
      opacity: 0.62,
      envMapIntensity: 1.1,
    });
  }

  function matDark() {
    return new THREE.MeshStandardMaterial({ color: 0x171a22, metalness: 0.35, roughness: 0.55 });
  }

  function matAccent(spec) {
    return new THREE.MeshStandardMaterial({
      color: spec.accent,
      emissive: spec.accent,
      emissiveIntensity: spec.glow ? 0.85 : 0.12,
      metalness: 0.45,
      roughness: 0.32,
    });
  }

  function matLamp() {
    return new THREE.MeshStandardMaterial({ color: 0xfff4d2, emissive: 0xfff1c4, emissiveIntensity: 2.2 });
  }

  function matTail() {
    return new THREE.MeshBasicMaterial({ color: 0xff2a3a });
  }

  function addWheel(group, wheels, x, y, z, radius, width, rim, neon, front) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(
      geoCyl(radius, width, 16),
      new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.72, metalness: 0.08 })
    );
    tire.rotation.z = Math.PI / 2;
    const rimMesh = new THREE.Mesh(
      geoCyl(radius * 0.58, width * 1.08, 12),
      new THREE.MeshStandardMaterial({
        color: rim,
        emissive: neon ? rim : 0x000000,
        emissiveIntensity: neon ? 0.9 : 0,
        metalness: 0.95,
        roughness: 0.22,
      })
    );
    rimMesh.rotation.z = Math.PI / 2;
    spin.add(tire, rimMesh);
    pivot.add(spin);
    group.add(pivot);
    wheels.push({ spin: spin, steerPivot: front ? pivot : null });
  }

  function makeDecals(num, accent, width, y) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(6, 8, 116, 48);
    g.fillStyle = css(accent);
    g.font = '700 34px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(num), 64, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
    const left = new THREE.Mesh(geoPlane(0.72, 0.32), mat);
    left.rotation.y = -Math.PI / 2;
    left.position.set(-width * 0.51, y, 0.1);
    const right = new THREE.Mesh(geoPlane(0.72, 0.32), mat);
    right.rotation.y = Math.PI / 2;
    right.position.set(width * 0.51, y, 0.1);
    return [left, right];
  }

  function sec(z, bottom, fender, shoulder, top) {
    const belt = [(fender[0] + shoulder[0]) * 0.5, Math.min(fender[1], shoulder[1]) * 0.92];
    return { z: z, pts: [bottom, fender, belt, shoulder, top] };
  }

  function hullGeometry(stations) {
    const count = stations[0].pts.length;
    const stride = count * 2 - 1;
    const positions = [];
    const indices = [];
    stations.forEach((station) => {
      const pts = station.pts;
      for (let i = 0; i < count; i++) positions.push(pts[i][1], pts[i][0], station.z);
      for (let i = count - 2; i >= 0; i--) positions.push(-pts[i][1], pts[i][0], station.z);
    });
    const rings = stations.length;
    for (let i = 0; i < rings - 1; i++) {
      for (let k = 0; k < stride; k++) {
        const k2 = (k + 1) % stride;
        const a = i * stride + k;
        const b = i * stride + k2;
        const d = (i + 1) * stride + k;
        const c = (i + 1) * stride + k2;
        indices.push(a, d, b, b, d, c);
      }
    }
    function cap(stationIndex, outward) {
      const base = stationIndex * stride;
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < stride; k++) {
        cx += positions[(base + k) * 3];
        cy += positions[(base + k) * 3 + 1];
      }
      const center = positions.length / 3;
      positions.push(cx / stride, cy / stride, stations[stationIndex].z);
      for (let k = 0; k < stride; k++) {
        const k2 = (k + 1) % stride;
        if (outward > 0) indices.push(center, base + k, base + k2);
        else indices.push(center, base + k2, base + k);
      }
    }
    cap(0, 1);
    cap(rings - 1, -1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function carProfiles() {
    const low = (z, bx, fx, sx, tx, by, fy, sy, ty) => sec(z, [by, bx], [fy, fx], [sy, sx], [ty, tx]);
    return {
      supercar: {
        wheelR: 0.34, wheelX: 0.92, wheelZF: 1.38, wheelZR: -1.48, wheelW: 0.28,
        door: [0.98, 0.62, -0.15],
        stations: [
          low(2.2, 0.16, 0.28, 0.22, 0.08, 0.32, 0.42, 0.46, 0.5),
          low(1.72, 0.7, 0.94, 0.86, 0.42, 0.2, 0.48, 0.58, 0.64),
          low(1.32, 0.78, 0.99, 0.9, 0.5, 0.18, 0.56, 0.68, 0.74),
          low(0.72, 0.82, 0.97, 0.9, 0.58, 0.16, 0.46, 0.62, 0.7),
          low(0.22, 0.84, 0.98, 0.86, 0.62, 0.16, 0.5, 0.72, 0.92),
          low(-0.18, 0.8, 0.94, 0.8, 0.52, 0.16, 0.48, 0.82, 1.08),
          low(-0.58, 0.78, 0.93, 0.76, 0.48, 0.16, 0.46, 0.84, 1.1),
          low(-1.02, 0.82, 0.97, 0.88, 0.58, 0.16, 0.52, 0.78, 0.96),
          low(-1.46, 0.8, 1.01, 0.94, 0.46, 0.18, 0.58, 0.74, 0.8),
          low(-1.92, 0.72, 0.94, 0.84, 0.34, 0.2, 0.46, 0.6, 0.66),
          low(-2.28, 0.42, 0.58, 0.46, 0.18, 0.28, 0.4, 0.48, 0.52),
        ],
        glass: [
          sec(0.12, [0.78, 0.7], [0.9, 0.58], [1.0, 0.42], [1.02, 0.28]),
          sec(-0.22, [0.8, 0.66], [0.98, 0.52], [1.12, 0.4], [1.14, 0.26]),
          sec(-0.62, [0.78, 0.64], [0.96, 0.5], [1.08, 0.36], [1.1, 0.22]),
          sec(-0.98, [0.74, 0.66], [0.88, 0.5], [0.96, 0.32], [0.98, 0.16]),
        ],
      },
      hypercar: {
        wheelR: 0.33, wheelX: 0.88, wheelZF: 1.55, wheelZR: -1.62, wheelW: 0.3,
        door: [1.0, 0.55, 0.05],
        stations: [
          low(2.4, 0.12, 0.22, 0.16, 0.06, 0.28, 0.36, 0.4, 0.42),
          low(1.9, 0.72, 0.96, 0.88, 0.36, 0.16, 0.4, 0.5, 0.54),
          low(1.4, 0.8, 1.02, 0.92, 0.4, 0.14, 0.48, 0.58, 0.62),
          low(0.7, 0.84, 1.0, 0.9, 0.48, 0.14, 0.4, 0.52, 0.58),
          low(0.15, 0.82, 0.98, 0.82, 0.5, 0.14, 0.42, 0.62, 0.78),
          low(-0.35, 0.78, 0.94, 0.74, 0.42, 0.14, 0.4, 0.7, 0.96),
          low(-0.85, 0.8, 0.96, 0.82, 0.46, 0.14, 0.44, 0.66, 0.82),
          low(-1.4, 0.82, 1.04, 0.94, 0.4, 0.16, 0.5, 0.62, 0.68),
          low(-1.95, 0.7, 0.96, 0.82, 0.28, 0.16, 0.4, 0.52, 0.56),
          low(-2.35, 0.36, 0.52, 0.4, 0.14, 0.24, 0.34, 0.4, 0.44),
        ],
        glass: [
          sec(0.05, [0.66, 0.62], [0.78, 0.48], [0.88, 0.32], [0.9, 0.18]),
          sec(-0.4, [0.68, 0.58], [0.86, 0.42], [0.98, 0.28], [1.0, 0.16]),
          sec(-0.8, [0.64, 0.6], [0.78, 0.4], [0.86, 0.24], [0.88, 0.12]),
        ],
      },
      drift: {
        wheelR: 0.34, wheelX: 0.82, wheelZF: 1.28, wheelZR: -1.38, wheelW: 0.3,
        door: [0.94, 0.72, -0.2],
        stations: [
          low(2.05, 0.28, 0.46, 0.4, 0.16, 0.36, 0.5, 0.56, 0.6),
          low(1.45, 0.72, 0.92, 0.84, 0.5, 0.24, 0.55, 0.68, 0.78),
          low(0.85, 0.78, 0.94, 0.86, 0.62, 0.22, 0.52, 0.78, 0.96),
          low(0.25, 0.8, 0.95, 0.84, 0.66, 0.22, 0.55, 0.9, 1.16),
          low(-0.3, 0.78, 0.93, 0.8, 0.58, 0.22, 0.52, 0.96, 1.24),
          low(-0.85, 0.8, 0.96, 0.86, 0.6, 0.22, 0.58, 0.88, 1.05),
          low(-1.4, 0.76, 0.98, 0.9, 0.48, 0.24, 0.6, 0.78, 0.86),
          low(-1.9, 0.55, 0.78, 0.66, 0.28, 0.28, 0.48, 0.58, 0.64),
        ],
        glass: [
          sec(0.15, [0.9, 0.7], [1.05, 0.58], [1.16, 0.42], [1.2, 0.28]),
          sec(-0.35, [0.92, 0.66], [1.12, 0.52], [1.26, 0.4], [1.28, 0.24]),
          sec(-0.8, [0.84, 0.68], [0.98, 0.5], [1.06, 0.32], [1.08, 0.16]),
        ],
      },
      classic: {
        wheelR: 0.36, wheelX: 0.8, wheelZF: 1.4, wheelZR: -1.5, wheelW: 0.26,
        door: [0.92, 0.85, -0.1],
        stations: [
          low(2.2, 0.4, 0.62, 0.55, 0.3, 0.42, 0.58, 0.66, 0.72),
          low(1.55, 0.74, 0.9, 0.84, 0.62, 0.32, 0.62, 0.82, 0.98),
          low(0.7, 0.78, 0.92, 0.86, 0.7, 0.3, 0.6, 0.95, 1.22),
          low(0.0, 0.76, 0.9, 0.82, 0.66, 0.3, 0.58, 1.05, 1.36),
          low(-0.7, 0.78, 0.92, 0.84, 0.68, 0.3, 0.6, 1.02, 1.3),
          low(-1.4, 0.74, 0.9, 0.82, 0.55, 0.32, 0.64, 0.86, 1.02),
          low(-2.05, 0.48, 0.68, 0.58, 0.28, 0.38, 0.52, 0.62, 0.68),
        ],
        glass: [
          sec(0.45, [0.95, 0.72], [1.12, 0.6], [1.24, 0.46], [1.28, 0.3]),
          sec(-0.15, [0.98, 0.7], [1.18, 0.56], [1.34, 0.42], [1.38, 0.28]),
          sec(-0.75, [0.9, 0.68], [1.05, 0.5], [1.16, 0.34], [1.18, 0.18]),
        ],
      },
      suv: {
        wheelR: 0.42, wheelX: 0.86, wheelZF: 1.4, wheelZR: -1.5, wheelW: 0.32,
        door: [1.02, 1.0, -0.05],
        stations: [
          low(2.15, 0.55, 0.78, 0.72, 0.4, 0.55, 0.78, 0.92, 1.02),
          low(1.4, 0.86, 1.02, 0.96, 0.7, 0.48, 0.85, 1.15, 1.4),
          low(0.45, 0.9, 1.04, 0.98, 0.78, 0.46, 0.9, 1.35, 1.7),
          low(-0.45, 0.88, 1.02, 0.96, 0.76, 0.46, 0.88, 1.38, 1.74),
          low(-1.3, 0.86, 1.0, 0.94, 0.62, 0.48, 0.9, 1.2, 1.42),
          low(-2.05, 0.6, 0.82, 0.7, 0.36, 0.5, 0.7, 0.86, 0.96),
        ],
        glass: [
          sec(0.35, [1.2, 0.84], [1.45, 0.7], [1.65, 0.52], [1.72, 0.34]),
          sec(-0.5, [1.22, 0.82], [1.5, 0.66], [1.7, 0.48], [1.76, 0.3]),
          sec(-1.15, [1.05, 0.78], [1.22, 0.55], [1.35, 0.34], [1.38, 0.16]),
        ],
      },
      van: {
        wheelR: 0.4, wheelX: 0.88, wheelZF: 1.65, wheelZR: -1.7, wheelW: 0.3,
        door: [1.05, 1.15, -0.2],
        stations: [
          low(2.35, 0.55, 0.8, 0.74, 0.45, 0.52, 0.75, 0.95, 1.1),
          low(1.5, 0.9, 1.04, 1.0, 0.82, 0.46, 0.9, 1.4, 1.75),
          low(0.4, 0.92, 1.05, 1.02, 0.9, 0.44, 0.95, 1.6, 2.0),
          low(-0.7, 0.92, 1.05, 1.02, 0.9, 0.44, 0.95, 1.62, 2.02),
          low(-1.7, 0.9, 1.04, 1.0, 0.78, 0.46, 0.95, 1.5, 1.85),
          low(-2.4, 0.62, 0.86, 0.74, 0.4, 0.5, 0.75, 0.95, 1.1),
        ],
        glass: [
          sec(1.15, [1.15, 0.82], [1.4, 0.68], [1.6, 0.5], [1.68, 0.32]),
          sec(0.2, [1.35, 0.86], [1.65, 0.72], [1.9, 0.55], [1.98, 0.36]),
          sec(-1.2, [1.3, 0.84], [1.55, 0.66], [1.75, 0.42], [1.8, 0.22]),
        ],
      },
      truck: {
        wheelR: 0.48, wheelX: 0.96, wheelZF: 1.85, wheelZR: -1.75, wheelW: 0.36,
        door: [1.12, 1.25, 0.85],
        stations: [
          low(2.55, 0.7, 0.95, 0.88, 0.5, 0.62, 0.9, 1.15, 1.3),
          low(1.7, 1.0, 1.15, 1.08, 0.85, 0.55, 1.05, 1.55, 1.95),
          low(0.7, 1.02, 1.16, 1.1, 0.9, 0.52, 1.1, 1.7, 2.15),
          low(-0.15, 0.95, 1.12, 1.02, 0.7, 0.55, 0.95, 1.25, 1.45),
          low(-1.15, 0.9, 1.08, 0.98, 0.55, 0.58, 0.9, 1.05, 1.15),
          low(-2.15, 0.72, 0.95, 0.82, 0.4, 0.58, 0.78, 0.9, 0.98),
        ],
        glass: [
          sec(1.45, [1.4, 0.9], [1.7, 0.75], [1.95, 0.55], [2.05, 0.35]),
          sec(0.55, [1.5, 0.92], [1.85, 0.74], [2.12, 0.52], [2.2, 0.32]),
          sec(-0.05, [1.15, 0.8], [1.35, 0.55], [1.45, 0.32], [1.48, 0.16]),
        ],
      },
    };
  }

  function buildAuto(spec) {
    const profiles = carProfiles();
    const type = profiles[spec.type] ? spec.type : 'supercar';
    const P = profiles[type];
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const paint = matPaint(spec);
    const glass = matGlass();
    const dark = matDark();
    const accent = matAccent(spec);
    const lamp = matLamp();
    const tail = matTail();
    const wheels = [];
    const shell = new THREE.Mesh(hullGeometry(P.stations), paint);
    const cabin = new THREE.Mesh(hullGeometry(P.glass), glass);
    group.add(shell, cabin);

    const nose = P.stations[1];
    const tailSt = P.stations[P.stations.length - 2];
    const hlL = new THREE.Mesh(geoBox(0.32, 0.09, 0.06), lamp);
    const hlR = new THREE.Mesh(geoBox(0.32, 0.09, 0.06), lamp);
    hlL.position.set(-0.46, nose.pts[0][0] + 0.16, nose.z + 0.04);
    hlR.position.set(0.46, nose.pts[0][0] + 0.16, nose.z + 0.04);
    const run = new THREE.Mesh(geoBox(0.72, 0.03, 0.04), lamp);
    run.position.set(0, nose.pts[0][0] + 0.08, nose.z + 0.05);
    const tlL = new THREE.Mesh(geoBox(0.38, 0.09, 0.05), tail);
    const tlR = new THREE.Mesh(geoBox(0.38, 0.09, 0.05), tail);
    tlL.position.set(-0.48, tailSt.pts[1][0], tailSt.z - 0.02);
    tlR.position.set(0.48, tailSt.pts[1][0], tailSt.z - 0.02);
    const bar = new THREE.Mesh(geoBox(1.2, 0.04, 0.035), tail);
    bar.position.set(0, tailSt.pts[1][0] + 0.06, tailSt.z - 0.01);
    const grille = new THREE.Mesh(geoBox(0.62, 0.12, 0.04), dark);
    grille.position.set(0, nose.pts[0][0] + 0.02, nose.z + 0.06);
    group.add(hlL, hlR, run, tlL, tlR, bar, grille);

    if (spec.stripe) {
      const stripe = new THREE.Mesh(geoBox(0.1, 0.025, Math.abs(nose.z - tailSt.z) * 0.86), accent);
      stripe.position.set(0, P.stations[4] ? P.stations[4].pts[3][0] + 0.02 : 0.9, 0);
      group.add(stripe);
    }
    if (spec.wing) {
      const deck = P.stations[P.stations.length - 3];
      const y = deck.pts[3][0] + 0.22;
      const z = deck.z;
      const sL = new THREE.Mesh(geoBox(0.05, 0.22, 0.05), dark);
      const sR = new THREE.Mesh(geoBox(0.05, 0.22, 0.05), dark);
      sL.position.set(-0.42, y - 0.08, z);
      sR.position.set(0.42, y - 0.08, z);
      const wing = new THREE.Mesh(geoBox(1.15, 0.045, 0.28), accent);
      wing.position.set(0, y, z);
      group.add(sL, sR, wing);
    }
    if (type === 'truck') {
      const bed = new THREE.Mesh(geoBox(1.9, 0.55, 1.7), dark);
      bed.position.set(0, 1.15, -1.35);
      group.add(bed);
    }
    if (spec.glow) {
      const glow = new THREE.Mesh(
        geoBox(1.15, 0.04, 2.4),
        new THREE.MeshBasicMaterial({ color: spec.accent, transparent: true, opacity: 0.7 })
      );
      glow.position.y = 0.08;
      group.add(glow);
    }

    const neon = spec.wheels === 'neon';
    const rim = neon ? spec.accent : 0xd7dbe3;
    const wide = spec.wheels === 'deep' ? P.wheelW + 0.08 : P.wheelW;
    [[-1, P.wheelZF], [1, P.wheelZF], [-1, P.wheelZR], [1, P.wheelZR]].forEach(([sx, sz]) => {
      addWheel(group, wheels, sx * P.wheelX, P.wheelR, sz, P.wheelR, wide, rim, neon, sz > 0);
    });
    makeDecals(spec.livery || 1, spec.accent, P.door[0] / 0.51, P.door[1]).forEach((d) => {
      d.position.z = P.door[2];
      group.add(d);
    });

    const flame = new THREE.Mesh(geoCone(0.14, 0.7), new THREE.MeshBasicMaterial({ color: spec.accent }));
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0, tailSt.pts[0][0], tailSt.z - 0.35);
    flame.visible = false;
    const shadow = new THREE.Mesh(
      geoCircle(1.15),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    group.add(flame, shadow);
    group.userData.wheels = wheels;
    group.userData.flame = flame;
    group.userData.tails = [tlL, tlR, bar];
    group.userData.kind = 'auto';
    return group;
  }

  function buildBike(spec) {
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const paint = matPaint(spec);
    const dark = matDark();
    const accent = matAccent(spec);
    const lamp = matLamp();
    const tail = matTail();
    const wheels = [];
    const stations = [
      sec(1.15, [0.58, 0.06], [0.72, 0.18], [0.82, 0.16], [0.88, 0.05]),
      sec(0.62, [0.52, 0.08], [0.78, 0.24], [0.92, 0.2], [0.98, 0.08]),
      sec(0.05, [0.5, 0.08], [0.74, 0.2], [1.02, 0.16], [1.18, 0.07]),
      sec(-0.5, [0.52, 0.08], [0.8, 0.22], [0.95, 0.16], [1.02, 0.05]),
      sec(-1.05, [0.58, 0.05], [0.74, 0.16], [0.82, 0.12], [0.86, 0.04]),
    ];
    group.add(new THREE.Mesh(hullGeometry(stations), paint));
    const seat = new THREE.Mesh(geoBox(0.22, 0.06, 0.42), dark);
    seat.position.set(0, 0.84, -0.28);
    const rider = new THREE.Mesh(geoBox(0.34, 0.4, 0.28), dark);
    rider.position.set(0, 1.12, -0.08);
    const helmet = new THREE.Mesh(geoSphere(0.16), accent);
    helmet.position.set(0, 1.46, 0.02);
    const hl = new THREE.Mesh(geoBox(0.18, 0.12, 0.08), lamp);
    hl.position.set(0, 0.74, 1.12);
    const tl = new THREE.Mesh(geoBox(0.16, 0.08, 0.06), tail);
    tl.position.set(0, 0.7, -1.02);
    group.add(seat, rider, helmet, hl, tl);
    const neon = spec.wheels === 'neon';
    const rim = neon ? spec.accent : 0xd5d8e0;
    addWheel(group, wheels, 0, 0.34, 0.82, 0.34, 0.16, rim, neon, true);
    addWheel(group, wheels, 0, 0.34, -0.82, 0.34, 0.18, rim, neon, false);
    if (spec.glow) {
      const glow = new THREE.Mesh(
        geoBox(0.16, 0.03, 1.5),
        new THREE.MeshBasicMaterial({ color: spec.accent, transparent: true, opacity: 0.7 })
      );
      glow.position.y = 0.06;
      group.add(glow);
    }
    const flame = new THREE.Mesh(geoCone(0.08, 0.45), new THREE.MeshBasicMaterial({ color: spec.accent }));
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0, 0.48, -1.2);
    flame.visible = false;
    group.add(flame);
    group.userData.wheels = wheels;
    group.userData.flame = flame;
    group.userData.tails = [tl];
    group.userData.kind = 'bike';
    return group;
  }

  function buildCar(spec) {
    if (!spec) return new THREE.Group();
    if (spec.type === 'motorcycle') return buildBike(spec);
    return buildAuto(spec);
  }

  const TRAFFIC_PAINT = [0xd5dbe3, 0xb7c0cc, 0x8d95a3, 0xe7e1d6, 0xc4554a, 0x4f6e8c, 0xd8c07a, 0x6e7784, 0xf2f2f2];

  function buildTraffic(kind, seed) {
    const type = kind === 'sport' ? 'supercar' : kind === 'truck' ? 'truck' : kind === 'van' ? 'van' : 'classic';
    return buildCar({
      type: type,
      paint: TRAFFIC_PAINT[seed % TRAFFIC_PAINT.length],
      accent: 0xc5ccd6,
      metalness: 0.45,
      roughness: 0.48,
      glow: false,
      wing: kind === 'sport',
      wheels: 'alloy',
      stripe: false,
      livery: (seed % 89) + 1,
    });
  }

  function nameSprite(name) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(8, 10, 240, 44);
    g.fillStyle = '#f4f7fb';
    g.font = '700 26px Segoe UI, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(name || '').slice(0, 16), 128, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(3.8, 0.95, 1);
    sprite.position.y = 2.35;
    sprite.renderOrder = 5;
    return sprite;
  }

  function makeAsphalt() {
    const W = 1024;
    const H = 512;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#2a2e33';
    g.fillRect(0, 0, W, H);
    const img = g.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() * 18) | 0;
      img.data[i] = Math.min(255, img.data[i] + n);
      img.data[i + 1] = Math.min(255, img.data[i + 1] + n);
      img.data[i + 2] = Math.min(255, img.data[i + 2] + n);
    }
    g.putImageData(img, 0, 0);
    const xPx = (meters) => (meters / 22) * W;
    g.fillStyle = '#3c4148';
    g.fillRect(0, 0, xPx(3.15), H);
    g.fillRect(xPx(18.85), 0, xPx(3.15), H);
    g.fillStyle = '#1c1f24';
    g.fillRect(xPx(3.15), 0, xPx(15.7), H);
    g.fillStyle = '#f4f7fb';
    g.fillRect(xPx(3.35), 0, Math.max(3, xPx(0.16)), H);
    g.fillRect(xPx(18.5), 0, Math.max(3, xPx(0.16)), H);
    g.fillStyle = '#e0b325';
    g.fillRect(xPx(3.15), 0, Math.max(2, xPx(0.12)), H);
    g.fillRect(xPx(18.72), 0, Math.max(2, xPx(0.12)), H);
    g.fillStyle = '#f7f8fa';
    const dash = H * 0.34;
    const gap = H * 0.28;
    [7.4, 11, 14.6].forEach((m) => {
      const x = xPx(m) - xPx(0.08);
      const w = Math.max(4, xPx(0.16));
      for (let y = 0; y < H; y += dash + gap) g.fillRect(x, y, w, dash);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  function roadGeometry(half) {
    const pts = track.pts;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const rx = Math.cos(p.h);
      const rz = -Math.sin(p.h);
      const s = i * track.step;
      positions.push(p.x - rx * half, p.y + 0.02, p.z - rz * half);
      positions.push(p.x + rx * half, p.y + 0.02, p.z + rz * half);
      uvs.push(0, s / 18, 1, s / 18);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function wallGeometry(lateral) {
    const pts = track.pts;
    const positions = [];
    const indices = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const rx = Math.cos(p.h);
      const rz = -Math.sin(p.h);
      const x = p.x + rx * lateral;
      const z = p.z + rz * lateral;
      positions.push(x, p.y + 0.02, z, x, p.y + 0.85, z);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function stripGeometry(lateral) {
    const half = 0.12;
    const pts = track.pts;
    const positions = [];
    const indices = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const rx = Math.cos(p.h);
      const rz = -Math.sin(p.h);
      const cx = p.x + rx * lateral;
      const cz = p.z + rz * lateral;
      positions.push(cx - rx * half, p.y + 0.05, cz - rz * half);
      positions.push(cx + rx * half, p.y + 0.05, cz + rz * half);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function spanGeometry(inner, outer) {
    const pts = track.pts;
    const positions = [];
    const indices = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const rx = Math.cos(p.h);
      const rz = -Math.sin(p.h);
      positions.push(p.x + rx * inner, p.y - 0.02, p.z + rz * inner);
      positions.push(p.x + rx * outer, p.y - 0.05, p.z + rz * outer);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function makeGantry(label, color) {
    const gantry = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x2c3342, metalness: 0.55, roughness: 0.38 });
    const left = new THREE.Mesh(geoBox(0.42, 6.2, 0.42), steel);
    const right = new THREE.Mesh(geoBox(0.42, 6.2, 0.42), steel);
    left.position.set(-9.4, 3.1, 0);
    right.position.set(9.4, 3.1, 0);
    const crossbar = new THREE.Mesh(
      geoBox(19.2, 0.32, 0.42),
      new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 0.25, metalness: 0.3, roughness: 0.4 })
    );
    crossbar.position.y = 6.2;
    const banner = makeBanner(label, color);
    banner.position.y = 5.2;
    gantry.add(left, right, crossbar, banner);
    return gantry;
  }

  function makeChevron(turnLeft) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#14181f';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#f5c400';
    g.lineWidth = 18;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const x = 46 + i * 58;
      g.beginPath();
      if (turnLeft) {
        g.moveTo(x + 34, 36);
        g.lineTo(x, 128);
        g.lineTo(x + 34, 220);
      } else {
        g.moveTo(x, 36);
        g.lineTo(x + 34, 128);
        g.lineTo(x, 220);
      }
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      geoPlane(1.7, 1.7),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
    );
    mesh.rotation.y = Math.PI;
    return mesh;
  }

  function addCourseMarkers(parent) {
    const pts = track.pts;
    let last = -100;
    for (let i = 8; i < pts.length - 8; i++) {
      const dh = pts[i + 4].h - pts[i - 4].h;
      if (Math.abs(dh) < 0.1 || i - last < 20) continue;
      last = i;
      const side = dh > 0 ? -1 : 1;
      const board = makeChevron(dh > 0);
      const p = pts[i];
      const rx = Math.cos(p.h);
      const rz = -Math.sin(p.h);
      board.position.set(p.x + rx * side * 9.15, p.y + 1.45, p.z + rz * side * 9.15);
      board.rotation.y = p.h + Math.PI;
      parent.add(board);
    }
    for (let s = 500; s < track.length - 180; s += 500) {
      const sign = makeBanner((s / 1000).toFixed(1) + ' KM', '#f4f7fb');
      const pose = PromptRace.poseAt(track, s, 8.8);
      sign.position.set(pose.x, pose.y + 2.4, pose.z);
      sign.rotation.y = pose.h + Math.PI;
      sign.scale.set(0.42, 0.42, 0.42);
      parent.add(sign);
    }
  }

  function placeOnTrack(object, s, yLift) {
    const pose = PromptRace.poseAt(track, s, 0);
    object.position.set(pose.x, pose.y + (yLift || 0), pose.z);
    object.rotation.y = pose.h;
    return pose;
  }

  function makeBanner(text, color) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = color;
    g.font = '700 68px Bahnschrift, Arial Narrow, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      geoPlane(12, 3),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    );
    mesh.position.y = 4.2;
    mesh.rotation.y = Math.PI;
    return mesh;
  }

  function makeChecker() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 32;
    const g = c.getContext('2d');
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 4; y++) {
        g.fillStyle = (x + y) % 2 === 0 ? '#f4f4f4' : '#111111';
        g.fillRect(x * 8, y * 8, 8, 8);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      geoPlane(16, 3.2),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.05;
    return mesh;
  }

  function buildCity(parent) {
    const rng = PromptRace.mulberry32((track.seed ^ 0x9e3779b9) >>> 0);
    const items = [];
    const step = 16;
    for (let i = step; i < track.pts.length - step; i += step) {
      [-1, 1].forEach((side) => {
        const p = track.pts[i];
        const rx = Math.cos(p.h);
        const rz = -Math.sin(p.h);
        const setback = 38 + rng() * 26;
        items.push({
          x: p.x + rx * side * setback,
          y: p.y,
          z: p.z + rz * side * setback,
          w: 6 + rng() * 11,
          d: 6 + rng() * 11,
          h: 8 + rng() * (rng() > 0.86 ? 64 : 32),
          rot: p.h,
          hue: rng() > 0.9 ? 0.91 : rng() > 0.78 ? 0.52 : 0.64,
          lit: 0.1 + rng() * 0.14,
        });
      });
    }
    if (!items.length) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const tex = new THREE.CanvasTexture(document.createElement('canvas'));
    const win = document.createElement('canvas');
    win.width = 64;
    win.height = 128;
    const wg = win.getContext('2d');
    wg.fillStyle = '#1c2433';
    wg.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 128; y += 16) {
      for (let x = 5; x < 64; x += 12) {
        wg.fillStyle = (x + y) % 24 === 0 ? '#8fb4d8' : '#f2e2b0';
        wg.fillRect(x, y, 6, 9);
      }
    }
    tex.image = win;
    tex.needsUpdate = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 4);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      emissive: 0x1a2744,
      emissiveIntensity: 0.35,
      roughness: 0.82,
      metalness: 0.08,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    items.forEach((item, i) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.scale.set(item.w, item.h, item.d);
      dummy.rotation.set(0, item.rot, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setHSL(item.hue, 0.18, 0.62);
      mesh.setColorAt(i, color);
    });
    mesh.instanceColor.needsUpdate = true;
    parent.add(mesh);
  }

  function addLamps(parent) {
    const pts = [];
    for (let i = 10; i < track.pts.length - 2; i += 12) {
      [-1, 1].forEach((side) => {
        const p = track.pts[i];
        const rx = Math.cos(p.h);
        const rz = -Math.sin(p.h);
        pts.push({ x: p.x + rx * side * 10.6, y: p.y, z: p.z + rz * side * 10.6, h: p.h });
      });
    }
    if (!pts.length) return;
    const poleGeo = geoBox(0.12, 6.2, 0.12);
    const headGeo = geoBox(1.1, 0.1, 0.28);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x242a36, metalness: 0.5, roughness: 0.45 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3cc, emissive: 0xffe7a3, emissiveIntensity: 1.4 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, pts.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, pts.length);
    const dummy = new THREE.Object3D();
    pts.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 3.1, p.z);
      dummy.rotation.set(0, p.h, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, p.y + 6.15, p.z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    });
    parent.add(poles, heads);
  }

  function makeStars() {
    const count = 280;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 160 + Math.random() * 40;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * 0.7;
      arr[i * 3] = Math.cos(theta) * Math.sin(phi) * r;
      arr[i * 3 + 1] = 30 + Math.cos(phi) * 50;
      arr[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color: 0xd5e7ff, size: 1.6, sizeAttenuation: false, fog: false });
    return new THREE.Points(geo, mat);
  }

  function clearRace() {
    if (!raceRoot) return;
    scene.remove(raceRoot);
    disposeNode(raceRoot);
    raceRoot = null;
    cars = new Map();
    trafficMeshes = new Map();
    remote = new Map();
    stars = null;
    track = null;
  }

  function clearPreview() {
    if (!previewRoot) return;
    scene.remove(previewRoot);
    disposeNode(previewRoot);
    previewRoot = null;
  }

  function resize() {
    if (!renderer || !camera) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function nightEnvironment() {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0, '#2a4068');
    grd.addColorStop(0.4, '#141a28');
    grd.addColorStop(0.55, '#3a3424');
    grd.addColorStop(1, '#090b10');
    g.fillStyle = grd;
    g.fillRect(0, 0, 16, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.keep = true;
    return tex;
  }

  function init(canvas) {
    if (!window.THREE) throw new Error('Three.js missing');
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: !matchMedia('(pointer: coarse)').matches, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e16);
    scene.fog = new THREE.Fog(0x0b0e16, 12, 46);
    camera = new THREE.PerspectiveCamera(68, 1, 0.1, 600);
    camPos = new THREE.Vector3(6, 2, 6);
    camLook = new THREE.Vector3(0, 0.6, 0);
    hemi = new THREE.HemisphereLight(0xb9c8ff, 0x14141c, 0.75);
    sun = new THREE.DirectionalLight(0xfff6e8, 1.25);
    sun.position.set(24, 40, 16);
    scene.add(hemi, sun);
    scene.environment = nightEnvironment();
    beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff6d2,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    beamMat.userData.keep = true;
    resize();
    window.addEventListener('resize', resize);
    mode = 'preview';
  }

  function setPreview(spec) {
    if (!renderer || !spec) return;
    const key = [spec.name, spec.type, spec.paint, spec.accent, spec.wing, spec.glow, spec.wheels, spec.livery, spec.finish].join('|');
    if (key === previewKey && previewRoot && mode === 'preview') return;
    previewKey = key;
    clearRace();
    clearPreview();
    mode = 'preview';
    local = null;
    snap = null;
    scene.background.set(0x0b0e16);
    scene.fog.color.set(0x0b0e16);
    scene.fog.near = 10;
    scene.fog.far = 42;
    hemi.intensity = 1.85;
    sun.intensity = 2.3;
    previewRoot = new THREE.Group();
    const floor = new THREE.Mesh(
      geoCircle(7.2),
      new THREE.MeshStandardMaterial({ color: 0x141824, metalness: 0.72, roughness: 0.22 })
    );
    floor.rotation.x = -Math.PI / 2;
    const grid = new THREE.GridHelper(16, 16, 0x314056, 0x1b2433);
    grid.position.y = 0.01;
    const car = buildCar(spec);
    car.scale.setScalar(1.25);
    const rimA = new THREE.PointLight(0xff3bd0, 50, 14, 2);
    rimA.position.set(-3.2, 2.4, 2);
    const rimB = new THREE.PointLight(0x3ee7ff, 46, 14, 2);
    rimB.position.set(3.1, 1.8, -2.2);
    previewRoot.add(floor, grid, car, rimA, rimB);
    const keyLight = new THREE.PointLight(0xfff4e0, 90, 18, 2);
    keyLight.position.set(2.2, 4.2, 3);
    previewRoot.add(keyLight);
    previewRoot.userData.car = car;
    scene.add(previewRoot);
    camReady = false;
  }

  function makeSim(p) {
    return {
      id: p.id,
      spec: p.spec,
      len: p.spec.stats.len,
      wid: p.spec.stats.wid,
      s: p.s || 0,
      lateral: p.lateral || 0,
      speed: 0,
      nitro: 1,
      nitroOn: false,
      damage: 0,
      drift: 0,
      finished: false,
      wrecked: false,
      ghost: false,
      rank: 1,
      draft: false,
      scrape: 0,
      cooldowns: {},
      input: { steer: 0, brake: 0, nitro: false },
      serverHit: null,
      topRecord: 0,
      dnf: false,
      finishTime: null,
      steerVisual: 0,
    };
  }

  function startRace(data, id) {
    if (!renderer) return;
    myId = id;
    clearPreview();
    clearRace();
    previewKey = '';
    mode = 'race';
    track = PromptRace.createTrack(data.seed >>> 0, data.length);
    scene.background.set(0x121826);
    scene.fog.color.set(0x121826);
    scene.fog.near = 95;
    scene.fog.far = 360;
    hemi.intensity = 1.05;
    sun.intensity = 0.95;
    raceRoot = new THREE.Group();
    const asphalt = makeAsphalt();
    const road = new THREE.Mesh(
      roadGeometry(11),
      new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.86, metalness: 0.04, color: 0xffffff })
    );
    const vergeMat = new THREE.MeshStandardMaterial({ color: 0x1a221c, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    const vergeL = new THREE.Mesh(spanGeometry(-12.2, -46), vergeMat);
    const vergeR = new THREE.Mesh(spanGeometry(12.2, 46), vergeMat);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xc5ccd6, roughness: 0.72, metalness: 0.08 });
    const wallL = new THREE.Mesh(wallGeometry(-8.7), wallMat);
    const wallR = new THREE.Mesh(wallGeometry(8.7), wallMat);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xf0c84a, emissive: 0xf0c84a, emissiveIntensity: 0.35, roughness: 0.4 });
    const capL = new THREE.Mesh(stripGeometry(-8.7), capMat);
    const capR = new THREE.Mesh(stripGeometry(8.7), capMat);
    capL.position.y = 0.82;
    capR.position.y = 0.82;
    raceRoot.add(road, vergeL, vergeR, wallL, wallR, capL, capR);
    buildCity(raceRoot);
    addLamps(raceRoot);
    addCourseMarkers(raceRoot);

    const finish = new THREE.Group();
    placeOnTrack(finish, Math.max(10, data.length - 2), 0);
    finish.add(makeChecker());
    finish.add(makeGantry('FINISH', '#d6ff3c'));
    raceRoot.add(finish);

    const grid = new THREE.Group();
    placeOnTrack(grid, 28, 0);
    grid.add(makeGantry('START', '#3ee7ff'));
    raceRoot.add(grid);

    stars = makeStars();
    raceRoot.add(stars);

    (data.players || []).forEach((p) => {
      const mesh = buildCar(p.spec);
      if (p.id !== id) mesh.add(nameSprite(p.name));
      if (p.id === id) {
        const beam = new THREE.Mesh(geoCone(0.85, 9), beamMat);
        beam.rotation.x = Math.PI / 2;
        beam.position.set(0, 0.85, 5.4);
        mesh.add(beam);
        mesh.traverse((obj) => { obj.frustumCulled = false; });
        local = makeSim(p);
      }
      cars.set(p.id, mesh);
      raceRoot.add(mesh);
      const pose = PromptRace.poseAt(track, p.s || 0, p.lateral || 0);
      mesh.position.set(pose.x, pose.y, pose.z);
      mesh.rotation.y = pose.h;
    });

    scene.add(raceRoot);
    camReady = false;
    snap = null;
  }

  function pushState(state) {
    snap = state;
    snapAt = performance.now();
    if (!track || !state) return;
    (state.players || []).forEach((p) => {
      if (!cars.has(p.id) && p.spec) {
        const mesh = buildCar(p.spec);
        if (p.id !== myId) mesh.add(nameSprite(p.name));
        cars.set(p.id, mesh);
        raceRoot.add(mesh);
      }
    });
  }

  function placeCar(group, s, lateral, steer, speed, dt, nitroOn, wrecked, brake) {
    if (!group || !track) return;
    const pose = PromptRace.poseAt(track, Math.max(0, s), lateral);
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.y = pose.h + (wrecked ? 0.75 : steer * 0.09);
    group.rotation.z = wrecked ? 0.42 : -steer * 0.07;
    group.rotation.x = nitroOn ? -0.035 : 0;
    const wheels = group.userData.wheels || [];
    for (let i = 0; i < wheels.length; i++) {
      wheels[i].spin.rotation.x -= speed * dt * 1.7;
      if (wheels[i].steerPivot) wheels[i].steerPivot.rotation.y = -steer * 0.38;
    }
    if (group.userData.flame) {
      const show = !!nitroOn && !wrecked;
      group.userData.flame.visible = show;
      if (show) {
        const flicker = 0.55 + Math.random() * 0.7;
        group.userData.flame.scale.set(1, flicker, 1);
      }
    }
    if (group.userData.tails) {
      const inten = brake > 0.2 ? 4.2 : 1.45;
      group.userData.tails.forEach((t) => {
        if (t.material) t.material.emissiveIntensity = inten;
      });
    }
  }

  function noteHit(me) {
    if (!local) return;
    if (local.serverHit == null) {
      local.serverHit = me.hitSeq || 0;
      return;
    }
    if ((me.hitSeq || 0) !== local.serverHit) {
      local.serverHit = me.hitSeq || 0;
      if (!reduceMotion) shake = Math.min(1.15, shake + 0.55);
      if (typeof World.onHit === 'function' && me.hitSeq) World.onHit();
    }
  }

  function reconcile(me, dt) {
    noteHit(me);
    local.damage = me.damage;
    local.drift = me.drift;
    local.rank = me.rank;
    local.finished = me.finished;
    local.wrecked = me.wrecked;
    local.ghost = me.ghost;
    local.draft = me.draft;
    local.dnf = me.dnf;
    local.finishTime = me.finishTime;
    local.topRecord = me.top;
    if (me.finished || me.wrecked || (snap && snap.phase !== 'racing')) {
      local.s = me.s;
      local.lateral = me.lateral;
      local.speed = me.speed;
      local.nitro = me.nitro;
      local.nitroOn = false;
      return;
    }
    const ds = me.s - local.s;
    if (Math.abs(ds) > 20) local.s = me.s;
    else local.s += ds * Math.min(1, dt * 5);
    const dl = me.lateral - local.lateral;
    if (Math.abs(dl) > 2.8) local.lateral = me.lateral;
    else local.lateral += dl * Math.min(1, dt * 8);
    const dv = me.speed - local.speed;
    local.speed += dv * Math.min(1, dt * (Math.abs(dv) > 7 ? 10 : 3.5));
    local.nitro += (me.nitro - local.nitro) * Math.min(1, dt * 6);
  }

  function stepLocal(dt) {
    if (!local || !snap) return;
    const me = (snap.players || []).find((p) => p.id === myId);
    if (!me) return;
    const input = inputFn() || { steer: 0, brake: 0, nitro: false };
    local.input = input;
    const live = snap.phase === 'racing' && !me.finished && !me.wrecked;
    if (!live) {
      reconcile(me, dt);
      return;
    }
    PromptRace.integrateMotion(local, dt, true);
    const age = Math.min(0.18, (performance.now() - snapAt) / 1000);
    const obstacles = (snap.traffic || []).map((t) => {
      const dims = PromptRace.TRAFFIC_DIMS[t.kind] || PromptRace.TRAFFIC_DIMS.sedan;
      return {
        id: t.id,
        kind: t.kind,
        s: t.s + t.speed * age,
        lateral: t.lateral,
        len: dims.len,
        wid: dims.wid,
        speed: t.speed,
      };
    });
    PromptRace.resolveTraffic(local, obstacles, true);
    reconcile(me, dt);
  }

  function frame(dt) {
    if (!renderer) return;
    if (mode === 'preview' && previewRoot) {
      previewAngle += dt * 0.35;
      const car = previewRoot.userData.car;
      if (car) {
        const wheels = car.userData.wheels || [];
        wheels.forEach((w) => {
          w.spin.rotation.x -= dt * 1.4;
        });
      }
      const focusX = window.innerWidth > 800 ? 2.5 : 0;
      previewRoot.position.x = focusX;
      camera.position.set(Math.sin(previewAngle) * 6.3 + focusX, 2.2, Math.cos(previewAngle) * 6.3);
      camera.lookAt(focusX, 0.62, 0);
      renderer.render(scene, camera);
      return;
    }
    if (mode !== 'race' || !track) {
      renderer.render(scene, camera);
      return;
    }
    stepLocal(dt);
    const age = Math.min(0.18, snap ? (performance.now() - snapAt) / 1000 : 0);
    if (snap) {
      (snap.players || []).forEach((p) => {
        if (p.id === myId) return;
        const mesh = cars.get(p.id);
        if (!mesh) return;
        let disp = remote.get(p.id);
        if (!disp) {
          disp = { s: p.s, lateral: p.lateral, speed: p.speed };
          remote.set(p.id, disp);
        }
        const follow = 1 - Math.exp(-dt * 14);
        disp.s += (p.s - disp.s) * follow;
        disp.lateral += (p.lateral - disp.lateral) * follow;
        disp.speed += (p.speed - disp.speed) * follow;
        mesh.visible = p.connected !== false || p.finished || p.wrecked;
        placeCar(mesh, disp.s, disp.lateral, p.steer || 0, disp.speed, dt, p.nitroOn, p.wrecked, 0);
      });
      const seen = new Set();
      (snap.traffic || []).forEach((t) => {
        seen.add(t.id);
        let mesh = trafficMeshes.get(t.id);
        if (!mesh) {
          mesh = buildTraffic(t.kind, t.seed || 1);
          trafficMeshes.set(t.id, mesh);
          raceRoot.add(mesh);
        }
        mesh.visible = true;
        placeCar(mesh, t.s + t.speed * age, t.lateral, 0, t.speed, dt, false, false, 0);
      });
      trafficMeshes.forEach((mesh, id) => {
        if (!seen.has(id)) mesh.visible = false;
      });
    }
    if (local) {
      const mine = cars.get(myId);
      const input = local.input || { steer: 0, brake: 0, nitro: false };
      placeCar(mine, local.s, local.lateral, input.steer, local.speed, dt, local.nitroOn && !local.wrecked, local.wrecked, input.brake);
      const pose = PromptRace.poseAt(track, Math.max(0, local.s), local.lateral);
      const anchor = new THREE.Vector3();
      if (mine) mine.getWorldPosition(anchor);
      else anchor.set(pose.x, pose.y, pose.z);
      const back = 6.7;
      const up = 2.15;
      const desired = new THREE.Vector3(
        anchor.x - pose.fx * back,
        anchor.y + up,
        anchor.z - pose.fz * back
      );
      const look = new THREE.Vector3(anchor.x + pose.fx * 11, anchor.y + 0.85, anchor.z + pose.fz * 11);
      const k = camReady ? 1 - Math.exp(-dt * 10) : 1;
      if (!camReady || camPos.distanceTo(desired) > 30) {
        camPos.copy(desired);
        camLook.copy(look);
      } else {
        camPos.lerp(desired, k);
        camLook.lerp(look, k);
      }
      camReady = true;
      if (shake > 0) {
        camPos.x += (Math.random() - 0.5) * shake;
        camPos.y += (Math.random() - 0.5) * shake * 0.5;
        shake *= Math.exp(-dt * 3.5);
      }
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      const kmh = local.speed * 3.6;
      const targetFov = 68 + Math.min(8, kmh * 0.02) + (local.nitroOn ? 5 : 0);
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4));
      camera.updateProjectionMatrix();
      if (stars) stars.position.copy(camera.position);
    }
    renderer.render(scene, camera);
  }

  function readLocal() {
    if (!local) return null;
    return {
      s: local.s,
      lateral: local.lateral,
      speed: local.speed,
      nitro: local.nitro,
      nitroOn: local.nitroOn,
      damage: local.damage,
      drift: local.drift,
      finished: local.finished,
      wrecked: local.wrecked,
      rank: local.rank,
      draft: local.draft,
      dnf: local.dnf,
      finishTime: local.finishTime,
    };
  }

  return {
    init: init,
    setPreview: setPreview,
    startRace: startRace,
    pushState: pushState,
    frame: frame,
    setInput: function (fn) { inputFn = fn; },
    readLocal: readLocal,
    inspect: function () {
      const mine = cars.get(myId);
      return {
        mode: mode,
        myId: myId,
        carIds: Array.from(cars.keys()),
        hasMine: !!mine,
        children: mine ? mine.children.length : 0,
        minePos: mine ? [mine.position.x, mine.position.y, mine.position.z] : null,
        cam: camera ? [camera.position.x, camera.position.y, camera.position.z] : null,
        localS: local ? local.s : null,
        localLat: local ? local.lateral : null,
      };
    },
    onHit: null,
  };
})();
window.World = World;
