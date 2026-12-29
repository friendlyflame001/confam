/** Everything beyond the shop: the Earth it orbits, with real coastlines and real city lights, and the stars around the page. */
import * as T from "./three.js";
import { CITIES, LAND } from "./earth.js";

export const PLACES = { "New York": [-74, 40.7], Lagos: [3.4, 6.5], Mumbai: [72.9, 19.1], "São Paulo": [-46.6, -23.5] };
export const canvas = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t; };
export const glow = canvas(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(.16, "#ffffffd0"); r.addColorStop(.4, "#ffffff38"); r.addColorStop(1, "#fff0"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const place = (lon, lat, r = 1) => { const a = ((lon + 180) * Math.PI) / 180, b = ((90 - lat) * Math.PI) / 180; return new T.Vector3(-Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r); };
/** Clouds and ground texture, worked out once on the sphere so there is no seam. Red is cloud, green is ground. */
let sky; const weather = () => sky ??= (() => {
  const hash = (x, y, z) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return v - Math.floor(v); }, mix = (a, b, t) => a + (b - a) * t;
  const noise = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = x - i, b = y - j, c = z - k; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b); c *= c * (3 - 2 * c); return mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), a), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), a), b), mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), a), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), a), b), c); };
  const fbm = (x, y, z, n) => { let a = .5, v = 0; while (n--) { v += a * noise(x, y, z); x = x * 2.03 + 7.1; y = y * 2.03 + 7.1; z = z * 2.03 + 7.1; a *= .5; } return v; };
  const W = 720, H = 360, t = canvas(W, H, (g) => { const d = g.createImageData(W, H); for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) { const p = place((x / W) * 360 - 180, 90 - (y / H) * 180), q = 1.6 * fbm(p.x * 4.4, p.y * 4.4, p.z * 4.4, 3), c = (fbm(p.x * 2.6 + q, p.y * 2.6 + q, p.z * 2.6 + q, 5) - .5) / .28; d.data[o] = 255 * Math.max(0, Math.min(1, c)); d.data[o + 1] = 255 * fbm(p.x * 9, p.y * 9, p.z * 9, 4); d.data[o + 3] = 255; } g.putImageData(d, 0, 0); });
  t.colorSpace = T.NoColorSpace ?? ""; return t;
})();
const VERT = `varying vec2 vUv;varying vec3 vN,vP,vW;void main(){vUv=uv;vP=position;vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

/** An Earth one unit in radius. `face` turns it until a city sits under a given direction. */
export function makePlanet() {
  const group = new T.Group(), ball = new T.Group(); group.add(ball);
  const land = canvas(2048, 1024, (g) => { g.fillStyle = "#000"; g.fillRect(0, 0, 2048, 1024); g.fillStyle = "#fff"; for (const ring of LAND.split("|")) { const p = ring.split(" "); g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(((+p[i] + 1800) / 3600) * 2048, ((900 - p[i + 1]) / 1800) * 1024); g.fill(); } });
  const shared = { time: { value: 0 }, sun: { value: new T.Vector3(-.62, .5, -.45).normalize() }, bad: { value: 0 } };
  const earth = new T.Mesh(new T.SphereGeometry(1, 128, 96), new T.ShaderMaterial({ uniforms: { ...shared, land: { value: land }, sky: { value: weather() } }, vertexShader: VERT, fragmentShader: `uniform sampler2D land,sky;uniform float time,bad;uniform vec3 sun;varying vec2 vUv;varying vec3 vN,vP,vW;
    void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW);float m=texture2D(land,vUv).r,day=smoothstep(-.2,.42,dot(N,sun)),r=texture2D(sky,vUv).g;
    vec3 sea=mix(vec3(.008,.024,.062),vec3(.02,.2,.55),day),dry=mix(vec3(.028,.062,.125),vec3(.42,.56,.72),day)*(.55+.9*r);vec3 c=mix(sea,dry,m);
    float cl=texture2D(sky,vUv+vec2(time*.0009,0.)).r;cl=cl*cl*(3.-2.*cl);c=mix(c,vec3(.8,.9,1.)*(.055+day*1.05),cl*.82);
    float rim=pow(1.-max(dot(N,V),0.),2.4);c=c*(1.-smoothstep(0.,.42,bad))+dot(c,vec3(.3,.5,.2))*vec3(1.2,.12,.16)*smoothstep(.34,1.,bad);c+=(vec3(.1,.42,1.)*(1.-smoothstep(0.,.5,bad))+vec3(1.,.06,.1)*smoothstep(.4,1.,bad))*rim*(.5+day*1.3);gl_FragColor=vec4(c,1.);}` })); ball.add(earth);
  const air = new T.Mesh(new T.SphereGeometry(1.07, 96, 64), new T.ShaderMaterial({ uniforms: shared, vertexShader: VERT, side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fragmentShader: `uniform vec3 sun;uniform float bad;varying vec3 vN,vW;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW);float t=clamp(-dot(N,V)/.36,0.,1.),day=smoothstep(-.7,.7,dot(N,sun));gl_FragColor=vec4((vec3(.16,.5,1.)*(1.-smoothstep(0.,.5,bad))+vec3(1.,.07,.12)*smoothstep(.4,1.,bad))*pow(t,2.6)*(.35+day*1.5),1.);}` })); group.add(air);
  // Every city with more than 120,000 people, as a light.
  const list = CITIES.split("|").map((c) => c.split(" ").map(Number)), at = new Float32Array(list.length * 3), size = new Float32Array(list.length); list.forEach(([x, y, p], i) => { place(x / 10, y / 10, 1.0015).toArray(at, i * 3); size[i] = .55 + (p - 50) * .075; });
  const dots = new T.BufferGeometry(); dots.setAttribute("position", new T.BufferAttribute(at, 3)); dots.setAttribute("size", new T.BufferAttribute(size, 1));
  const lights = new T.Points(dots, new T.ShaderMaterial({ uniforms: { ...shared, map: { value: glow }, unit: { value: 6 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexShader: `attribute float size;uniform float unit,time;uniform vec3 sun;varying float vA;void main(){vec4 w=modelMatrix*vec4(position,1.);vec3 N=normalize(mat3(modelMatrix)*position);float day=smoothstep(-.1,.35,dot(N,sun)),f=max(dot(N,normalize(cameraPosition-w.xyz)),0.);vA=(1.-day*.85)*smoothstep(.02,.3,f)*(.82+.18*sin(time*2.+position.x*90.));gl_PointSize=unit*size;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: `uniform sampler2D map;varying float vA;void main(){vec4 t=texture2D(map,gl_PointCoord);gl_FragColor=vec4(vec3(.78,.9,1.)*t.a*vA*1.35,1.);}` })); ball.add(lights);
  // A beacon stands on the chosen city.
  const pin = new T.Group(), beam = new T.Mesh(new T.CylinderGeometry(.0012, .0045, .34, 12, 1, true).translate(0, .17, 0), new T.MeshBasicMaterial({ color: "#7cc8ff", transparent: true, opacity: .85, depthWrite: false, blending: T.AdditiveBlending })), waves = [0, 1, 2].map(() => { const w = new T.Mesh(new T.TorusGeometry(1, .035, 6, 48).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: "#9ad4ff", transparent: true, depthWrite: false, blending: T.AdditiveBlending })); pin.add(w); return w; }); pin.add(beam); ball.add(pin);
  const want = new T.Quaternion(), roll = new T.Quaternion(), up = new T.Vector3(0, 1, 0); let first = true;
  return {
    group, shared, lights,
    face(city, toward) { const v = place(...(PLACES[city] ?? PLACES["New York"])); pin.position.copy(v); pin.quaternion.setFromUnitVectors(up, v);
      // Keep north roughly up: stand the globe upright with the city facing us, then lean it to where it should sit.
      const yaw = Math.atan2(v.x, v.z); roll.setFromAxisAngle(up, -yaw); const flat = v.clone().applyQuaternion(roll); want.setFromUnitVectors(flat, toward).multiply(roll); if (first) { ball.quaternion.copy(want); first = false; } },
    turn(dt, time, still) { shared.time.value = time; ball.quaternion.slerp(want, still ? 1 : 1 - Math.exp(-dt * 1.5)); waves.forEach((w, i) => { const u = still ? .3 * (i + 1) : (time * .45 + i / 3) % 1; w.scale.setScalar(.004 + u * .06); w.material.opacity = (1 - u) * .9; }); beam.material.opacity = .62 + .25 * Math.sin(time * 3); },
    free() { ball.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}

/** What the stall floats in front of. Same three moods the stall's own lights use. */
export function makeOrbit() {
  const group = new T.Group(), mood = { haze: new T.Color("#071a3a"), sun: new T.Color("#ffffff"), air: new T.Color("#9ecbff") }, planet = makePlanet(); group.add(planet.group);
  const flare = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: glow, color: "#dcecff", transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })), streak = new T.Mesh(new T.PlaneGeometry(1, 1), flare.material); group.add(flare, streak);
  // Parcels and a few satellites going round.
  const craft = Array.from({ length: 9 }, (_, i) => { const g = new T.Group(), white = new T.MeshBasicMaterial({ color: i % 3 ? "#d9e6f5" : "#ff2d46" }), blue = new T.MeshBasicMaterial({ color: "#2b6fe0" }); g.add(new T.Mesh(new T.BoxGeometry(9, 9, 14), white)); if (i % 3 === 1) for (const s of [-1, 1]) { const w = new T.Mesh(new T.BoxGeometry(30, 1.5, 11), blue); w.position.x = s * 21; g.add(w); } g.userData = { a: i * 2.4, r: 1.1 + (i % 4) * .055, s: .035 + (i % 5) * .012, lean: (i % 3 - 1) * .34 }; group.add(g); return g; });
  let R = 1000, cy = 0, cz = -2000, city = "", key = "", V = 0;
  return {
    group, mood,
    build(name, W, H, foot, wide) {
      const now = [Math.round(W), Math.round(H), Math.round(wide)].join(); if (now !== key) { key = now; V = wide; R = Math.min(3400, Math.max(760, wide * 1.85)); cz = -R * 1.42; const scale = 1500 / (1500 - cz), look = R * scale / Math.sqrt(1 - (R / (1500 - cz)) ** 2); cy = (foot + H * .56 - look) / scale; planet.group.scale.setScalar(R); planet.group.position.set(0, cy, cz); planet.lights.material.uniforms.unit.value = Math.min(9, 4.2 + wide / 480) * Math.min(devicePixelRatio || 1, 2); flare.position.set(-R * .74, cy + R * .86, cz + 10); streak.position.copy(flare.position); flare.scale.setScalar(R * .62); streak.scale.set(R * 1.9, R * .035, 1); craft.forEach((c) => c.scale.setScalar(Math.max(1.2, R / 900))); }
      if (name !== city) { city = name; planet.face(name, new T.Vector3(V < 800 ? .1 : .42, .8, .5).normalize()); }
    },
    light(time, bad, dark, joy, tilt, still, dt = 1 / 60) {
      planet.shared.bad.value = bad; planet.turn(dt, time, still); group.position.x = -tilt * 26; flare.material.opacity = (.85 + .1 * Math.sin(time * 1.3)) * (1 - dark * .8) * (1 + joy * .4); flare.material.color.set(bad > .5 ? "#ff5a6e" : "#dcecff");
      for (const c of craft) { const { a, r, s, lean } = c.userData, t = a + time * s * 1.8; c.position.set(Math.cos(t) * R * r, cy + Math.sin(t) * R * r * Math.cos(lean), cz + Math.sin(t) * R * r * Math.sin(lean) + R * .2); c.rotation.set(time * .3 + a, time * .4, 0); }
    },
  };
}

/**
 * Keeps the motion smooth without ever blurring the picture below two thirds of the screen's own sharpness.
 * It waits until the page has settled, judges by the typical frame rather than the odd slow one,
 * gives up shadows and gloss before sharpness, and takes back what it gave up when there is room.
 */
export function pacer(apply) {
  const full = Math.min(devicePixelRatio || 1, 2), STEPS = [[full, false], [full, true], [Math.max(1, full * .8), true], [Math.max(1, full * .67), true]].filter(([p], i, all) => i < 2 || p < all[i - 1][0]);
  let level = 0, wait = 5, took = [], sum = 0, calm = 0, cost = 0, owed = 0; const failed = STEPS.map(() => 0);
  const go = (n) => { level = n; wait = 1.2; calm = 0; apply(...STEPS[n]); };
  const pace = (raw) => {
    if (raw > 1 || cost) return; if (wait > 0) { wait -= Math.max(raw, 1 / 60); took = []; sum = 0; return; }
    took.push(raw); sum += raw; if (took.length < 12 || sum < 1.5) return;
    const each = took.sort((a, b) => a - b)[took.length >> 1]; took = []; sum = 0;
    if (each > .03) { if (level < STEPS.length - 1) { failed[level]++; go(level + 1); } else if (each > .1) cost = each; }
    else if (each < .0185 && level && failed[level - 1] < 2) { if (++calm > 2) go(level - 1); } else calm = 0;
  };
  /** Time to draw for, or 0 to sit this one out: without a graphics chip the drawing rests half the time, so the page stays quick to use. */
  pace.due = (raw) => { owed += raw; if (owed < cost * 2) return 0; const t = owed; owed = 0; return t; };
  return pace;
}
/** Shadows, lacquer and velvet sheen, on or off. */
export const gloss = (gl, scene, on) => { if (gl.shadowMap.enabled === on) return; gl.shadowMap.enabled = on; scene.traverse((o) => { if (o.isLight) { o.userData.casts ??= o.castShadow; o.castShadow = on && o.userData.casts; } if (o.material) for (const m of [].concat(o.material)) { if (m.isMeshPhysicalMaterial) { m.userData.coat ??= [m.clearcoat, m.sheen]; [m.clearcoat, m.sheen] = on ? m.userData.coat : [0, 0]; } m.needsUpdate = true; } }); };

/** Stars behind the whole page. They stretch into lines when the page moves fast, and jump to warp when asked. */
export function makeStars(view, still) {
  const g = view.getContext("2d"); let w = 0, h = 0, k = 1, list = [], speed = 0, last = scrollY, warp = 0, before = 0, px = 0, py = 0, gx = 0, gy = 0;
  const size = () => { k = Math.min(devicePixelRatio || 1, 2); w = innerWidth; h = innerHeight; view.width = w * k; view.height = h * k; const n = Math.min(900, Math.round((w * h) / 2300)); list = Array.from({ length: n }, (_, i) => ({ x: Math.random(), y: Math.random(), z: .15 + Math.random() ** 2.2 * .85, c: i % 9 === 0 ? "#6fb7ff" : i % 41 === 0 ? "#ff6b7d" : "#fff", t: Math.random() * 6 })); };
  function draw(t) {
    if (!still) requestAnimationFrame(draw); const dt = Math.min(.05, (t - before) / 1000 || .016); before = t; if (document.hidden) return;
    const y = scrollY; speed += ((y - last) / Math.max(dt, .008) - speed) * Math.min(1, dt * 9); last = y; warp *= Math.exp(-dt * 1.7); px += (gx - px) * dt * 3; py += (gy - py) * dt * 3;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = "round"; const run = Math.max(-2600, Math.min(2600, speed)), cx = w / 2, cy = h * .45;
    for (const s of list) {
      s.y -= (run * s.z * .00016 + .0012 * s.z) * dt * 6; if (warp > .02) { const a = s.x * w - cx, b = s.y * h - cy, m = 1 + warp * dt * 3.4 * s.z; s.x = (cx + a * m) / w; s.y = (cy + b * m) / h; }
      if (s.x < -.05 || s.x > 1.05) { s.x = Math.random(); s.y = Math.random(); } s.y = ((s.y % 1) + 1) % 1;
      const X = s.x * w - px * s.z * 34, Y = s.y * h - py * s.z * 24, r = s.z * 1.25; g.globalAlpha = (.3 + s.z * .7) * (.78 + .22 * Math.sin(t / 700 + s.t)); g.strokeStyle = g.fillStyle = s.c;
      const vx = warp * (X - cx) * .16 * s.z, vy = warp * (Y - cy) * .16 * s.z + run * s.z * .034;
      if (Math.abs(vx) + Math.abs(vy) > 1.6) { g.lineWidth = r * 1.5; g.beginPath(); g.moveTo(X, Y); g.lineTo(X - vx, Y + (warp > .05 ? -vy : vy)); g.stroke(); } else { g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill(); }
    }
  }
  size(); addEventListener("resize", () => { if (innerWidth !== w || Math.abs(innerHeight - h) > 140) { size(); if (still) draw(0); } });
  if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { gx = (e.clientX / innerWidth) * 2 - 1; gy = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  if (still) draw(0); else { warp = 1.5; requestAnimationFrame(draw); }
  return { jump(n = 1) { if (!still) warp = Math.max(warp, n); } };
}
