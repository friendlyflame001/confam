/**
 * The market stall: a lit 3D scene with two curtains simulated as hanging cloth.
 * One world unit is one CSS pixel at the front of the stall, so the scene lines up with the page.
 */
import * as T from "./three.js";
import { MODELS, parcel, printed } from "./models.js";
import { CLOTHS } from "./patterns.js";
import { makeStreet } from "./street.js";

const COLS = 17, ROWS = 17, N = COLS * ROWS, STEP = 1 / 60, DEPTH = 190, FAR = 1500;
const ease = (t) => 1 - (1 - t) ** 3, spring = (t) => 1 - Math.exp(-6 * t) * Math.cos(9 * t);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function makeStage(canvas, booth, still) {
  let gl;
  try { gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }); } catch { return null; }
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.setClearColor(0, 0);
  const scene = new T.Scene(), world = new T.Group(), camera = new T.PerspectiveCamera(30, 1, 50, 6000), street = makeStreet(); scene.add(world, street.group); scene.fog = new T.Fog("#8a4a86", 1750, 4300);
  const mat = (color, more) => new T.MeshStandardMaterial({ color, roughness: .8, ...more });

  /* ---- light ---- */
  const sky = new T.HemisphereLight("#ffffff", "#ffe2a6", 1.6), key = new T.DirectionalLight("#fff4de", 2), lamp = new T.PointLight("#ffd27a", 0, 900, 1.2);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0012; key.shadow.normalBias = 1.5; key.shadow.radius = 5;
  scene.add(sky, key, key.target, lamp);

  /* ---- the stall ---- */
  const cream = mat("#fff0cb"), ink = mat("#1b2468", { roughness: .45 }), gold = mat("#f4b223", { roughness: .4, metalness: .15 }), cream2 = mat("#fff1cf", { roughness: .5 });
  const part = (geo, m, cast = true) => { const x = new T.Mesh(geo, m); x.castShadow = cast; x.receiveShadow = true; world.add(x); return x; };
  const cube = new T.BoxGeometry(1, 1, 1);
  const back = part(cube, cream, false), floor = part(cube, mat("#f1cf86"), false), left = part(cube, mat("#ffe6b0"), false), right = part(cube, mat("#ffe6b0"), false), roof = part(cube, mat("#d9a94e"), false);
  const posts = [part(cube, gold), part(cube, gold)], counter = part(cube, ink), lip = part(cube, mat("#3a49b4"));
  const rail = part(new T.CylinderGeometry(9, 9, 1, 24), gold), knobs = [part(new T.SphereGeometry(15, 24, 18), cream2), part(new T.SphereGeometry(15, 24, 18), cream2)];
  const rings = new T.InstancedMesh(new T.TorusGeometry(12, 2.1, 8, 22), cream2, COLS + 1); world.add(rings);

  /* ---- cloth ---- */
  let worn = null, texture = null;
  const clothMat = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .92 });
  const wear = (city) => {
    worn = city; if (W) lay3d(); texture?.dispose(); texture = new T.CanvasTexture((CLOTHS[city] ?? CLOTHS["New York"])());
    texture.colorSpace = T.SRGBColorSpace; texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.anisotropy = 8; clothMat.map = texture; clothMat.needsUpdate = true;
  };
  const sides = [0, 1].map((side) => {
    const geo = new T.BufferGeometry(), index = [];
    for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) { const a = j * COLS + i; index.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS); }
    geo.setIndex(index); geo.setAttribute("position", new T.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(N * 2), 2));
    const mesh = new T.Mesh(geo, clothMat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; world.add(mesh);
    return { side, geo, p: new Float32Array(N * 3), q: new Float32Array(N * 3) };
  });
  let W = 0, H = 0, wide = 0, dark = 0, joy = 0, wanted = .84, target = .84, amount = .84, heat = 0, time = 0, swap = null;
  const lay3d = () => street.build(worn, W, H, -H / 2 - 23, wide);
  const span = () => W * .56;
  const railX = (side, i) => { const x = (i / (COLS - 1)) * span() * (1 - amount * .86); return side ? W + 6 - x : x - 6; };
  function step() {
    time += STEP; amount += (target - amount) * .06; heat *= .94;
    const restX = span() / (COLS - 1), restY = (H * .975) / (ROWS - 1);
    for (const { side, p, q } of sides) {
      for (let k = 0, n = 0; n < N; n++, k += 3) {
        const j = (n / COLS) | 0; if (!j) continue;
        const breeze = Math.sin(time * 1.3 + p[k] * .012 + j * .22) * .04 * (j / ROWS);
        for (let a = 0; a < 3; a++) { const v = (p[k + a] - q[k + a]) * .972; q[k + a] = p[k + a]; p[k + a] += v + (a === 1 ? .34 : a === 2 ? breeze : 0); }
        // However hard it is hit, the cloth ripples but never lifts off the goods.
        const low = 6 + restY * j * .955, home = railX(side, n % COLS); if (p[k + 1] < low) p[k + 1] = low;
        p[k] = clamp(p[k], home - 8, home + 8); p[k + 2] = clamp(p[k + 2], -38, 60);
      }
      const link = (a, b, rest, slack) => {
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.hypot(dx, dy, dz) || 1e-4; if (slack && d < rest) return;
        const m = ((d - rest) / d) * .5; p[a] += dx * m; p[a + 1] += dy * m; p[a + 2] += dz * m; p[b] -= dx * m; p[b + 1] -= dy * m; p[b + 2] -= dz * m;
      };
      for (let it = 0; it < 5; it++) {
        for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const k = (j * COLS + i) * 3; if (i < COLS - 1) link(k, k + 3, restX, false); if (j < ROWS - 1) link(k, k + COLS * 3, restY, true); }
        for (let i = 0; i < COLS; i++) { const k = i * 3; p[k] = railX(side, i); p[k + 1] = 6; p[k + 2] = (i % 2 ? 1 : -1) * (6 + amount * 16); }
      }
    }
  }
  const m4 = new T.Matrix4();
  function hang() {
    let r = 0;
    for (const { side, geo, p } of sides) {
      const at = geo.attributes.position.array;
      for (let k = 0; k < N * 3; k += 3) { at[k] = p[k] - W / 2; at[k + 1] = H / 2 - p[k + 1]; at[k + 2] = p[k + 2] - 14; }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
      for (let i = 0; i < COLS; i += 2) rings.setMatrixAt(r++, m4.makeRotationY(Math.PI / 2 + .25).setPosition(railX(side, i) - W / 2, H / 2 + 4, 0));
    }
    rings.instanceMatrix.needsUpdate = true;
  }
  const punch = (x, y, force = 1) => { for (const { p } of sides) for (let k = 0; k < N * 3; k += 3) { const d2 = (p[k] - x) ** 2 + (p[k + 1] - y) ** 2, f = Math.exp(-d2 / 6500) * force; p[k + 2] -= f * 24; } };

  /* ---- goods ---- */
  let shown = [], shownKey = "", box = null, born = 0, revealed = 0, stolen = 0;
  const shelf = new T.Group(); world.add(shelf);
  function lay() {
    const n = shown.length || 1, gap = (W * (n > 2 ? .74 : .92)) / n, size = Math.min(H * .74, gap * (n > 2 ? 1.42 : 1.02), 420) / 118;
    shown.forEach((g, i) => { g.userData.size = size; g.position.set((i - (n - 1) / 2) * Math.min(gap, size * 124), n > 2 ? -H / 2 + size * 62 + 14 + (i % 2 ? H * .3 : 0) : -H * .02, -DEPTH * (n > 2 && i % 2 ? .72 : .5)); g.userData.home = g.position.clone(); });
  }

  /* ---- things that fly ---- */
  const flying = [], label = new Map();
  const plate = (() => { const s = new T.Shape(), w = 66, h = 34, r = 11; s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h); return new T.ExtrudeGeometry(s, { depth: 14, bevelThickness: 3, bevelSize: 3, bevelSegments: 3 }); })();
  const redSide = mat("#8b0b2c"), coinSide = mat("#d99410", { metalness: .4, roughness: .35 });
  function sign(word) {
    if (!label.has(word)) label.set(word, [new T.MeshStandardMaterial({ roughness: .6, map: printed(512, (c) => {
      c.fillStyle = "#c3163f"; c.fillRect(0, 0, 138, 74); c.strokeStyle = "#fff"; c.lineWidth = 5; c.beginPath(); c.roundRect(7, 7, 124, 60, 9); c.stroke();
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "400 42px 'Dela Gothic One', sans-serif"; c.fillText(word, 69, 40);
    }, 138, 74) }), redSide]);
    return label.get(word);
  }
  function coinFaces(symbol) {
    const k = "coin" + symbol;
    if (!label.has(k)) { const t = printed(160, (c) => { c.fillStyle = "#f4b223"; c.fillRect(0, 0, 40, 40); c.strokeStyle = "#c98508"; c.lineWidth = 2; c.beginPath(); c.arc(20, 20, 16, 0, 7); c.stroke(); c.fillStyle = "#8a5b06"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `800 ${symbol.length > 1 ? 14 : 20}px 'Dela Gothic One', Unbounded, sans-serif`; c.fillText(symbol, 20, 21); }, 40); t.repeat.set(1, 1); t.offset.set(0, 0); const f = mat("#fff", { map: t, metalness: .25, roughness: .35 }); label.set(k, [coinSide, f, f]); }
    return label.get(k);
  }
  const coinGeo = new T.CylinderGeometry(17, 17, 5, 34);
  function fly(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i], o = f.o; f.t += dt; if (f.t < 0) continue; o.visible = true;
      if (f.kind === "sign") {
        const hit = .17;
        if (f.t < hit) { const k = (f.t / hit) ** 2; o.position.z = 620 + (f.z - 620) * k; o.rotation.set(f.rx * (1 - k), f.ry * (1 - k), f.rz); }
        else { if (!f.done) { f.done = true; heat = 1; shake = 1; punch(o.position.x + W / 2, H / 2 - o.position.y, 1.5); } if (f.t > .75) { f.v -= 2400 * dt; o.position.y += f.v * dt; o.position.z += 90 * dt; o.rotation.x += 3 * dt; o.rotation.z += f.spin * dt; } else o.position.z = f.z - 7 * Math.exp(-(f.t - hit) * 12) * Math.cos((f.t - hit) * 40); }
      } else {
        f.vy -= 1700 * dt; o.position.x += f.vx * dt; o.position.y += f.vy * dt; o.position.z += f.vz * dt; o.rotation.x += f.wx * dt; o.rotation.z += f.wz * dt;
        const ground = -H / 2 + 6; if (o.position.y < ground && f.vy < 0 && o.position.z < 66) { o.position.y = ground; f.vy *= -.46; f.vx *= .72; f.vz *= .6; f.wx *= .6; f.wz *= .6; if (Math.abs(f.vy) < 60) { f.vy = 0; o.rotation.x *= .8; o.rotation.z *= .8; } }
        if (f.t > 2.1) o.scale.setScalar(Math.max(.001, 1 - (f.t - 2.1) * 4));
      }
      if (f.t > f.life) { world.remove(o); flying.splice(i, 1); }
    }
  }

  /* ---- layout, camera and loop ---- */
  let shake = 0, bad = 0, badGoal = 0, tiltX = 0, tiltY = 0, goalX = 0, goalY = 0;
  let sharp = 2; const measureSize = () => { const c = canvas.getBoundingClientRect(); gl.setPixelRatio(Math.min(devicePixelRatio || 1, sharp)); gl.setSize(c.width, c.height, false); };
  function measure() {
    const page = canvas.parentElement, narrow = innerWidth <= 1080;
    canvas.style.height = narrow ? `${booth.getBoundingClientRect().bottom - page.getBoundingClientRect().top + 330}px` : "100%";
    const b = booth.getBoundingClientRect(), c = canvas.getBoundingClientRect(); if (!b.width || !c.width) return;
    W = booth.clientWidth; H = booth.clientHeight; wide = c.width; lay3d();
    measureSize();
    camera.aspect = c.width / c.height; camera.fov = (2 * Math.atan(c.height / 2 / FAR) * 180) / Math.PI; camera.updateProjectionMatrix();
    page.style.setProperty("--foot", `${b.bottom - c.top}px`);
    world.userData = { x: b.left + b.width / 2 - (c.left + c.width / 2), y: c.top + c.height / 2 - (b.top + b.height / 2) };
    const put = (m, w, h, d, x, y, z) => { m.scale.set(w, h, d); m.position.set(x, y, z); };
    put(back, W, H, 6, 0, 0, -DEPTH); put(floor, W, 8, DEPTH, 0, -H / 2 - 4, -DEPTH / 2); put(left, 6, H, DEPTH, -W / 2 - 3, 0, -DEPTH / 2); put(right, 6, H, DEPTH, W / 2 + 3, 0, -DEPTH / 2); put(roof, W + 12, 8, DEPTH, 0, H / 2 + 4, -DEPTH / 2 - 4);
    posts.forEach((p, i) => put(p, 13, H + 22, 40, (i ? 1 : -1) * (W / 2 + 6), 2, 0)); const over = W < 460 ? 18 : 34; put(counter, W + over * 1.6, 22, 120, 0, -H / 2 - 12, 10); put(lip, W + over * 1.8, 7, 134, 0, -H / 2 - 2, 10);
    rail.rotation.z = Math.PI / 2; rail.scale.y = W + over * 2; rail.position.set(0, H / 2 + 10, 4); knobs.forEach((k, i) => k.position.set((i ? 1 : -1) * (W / 2 + over), H / 2 + 10, 4));
    key.position.set(-W * .55, H * 1.1, 760); key.target.position.set(0, -H * .1, -60); const s = Math.max(W, H) * .8; Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 100, far: 2400 }); key.shadow.camera.updateProjectionMatrix();
    lamp.position.set(0, H * .4, -DEPTH * .4);
    for (const { side, p, q, geo } of sides) {
      const uv = geo.attributes.uv.array, tile = Math.max(300, Math.min(420, W * .8));
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const n = j * COLS + i, k = n * 3; p[k] = railX(side, i); p[k + 1] = (j / (ROWS - 1)) * H * .975 + 4; p[k + 2] = Math.sin(i * 1.7) * 14; uv[n * 2] = ((side ? COLS - 1 - i : i) / (COLS - 1)) * span() / tile; uv[n * 2 + 1] = 1 - (j / (ROWS - 1)) * H / tile; }
      q.set(p); geo.attributes.uv.needsUpdate = true;
    }
    for (let i = 0; i < 60; i++) step(); lay();
  }
  const red = new T.Color("#ff3355"), warm = new T.Color("#fff4de"), white = new T.Color("#ffffff"), tint = new T.Color(), blush = new T.Color("#ff8fa6");
  function render(dt) {
    bad += (badGoal - bad) * Math.min(1, dt * 4); shake *= Math.exp(-dt * 9);
    tiltX += (goalX - tiltX) * Math.min(1, dt * 5); tiltY += (goalY - tiltY) * Math.min(1, dt * 5);
    world.rotation.set(tiltY * .07, tiltX * .1 + (still ? 0 : Math.sin(time * .45) * .018), 0);
    const { x = 0, y = 0 } = world.userData; dark += ((stolen ? 1 : 0) - dark) * Math.min(1, dt * 5); street.group.position.y = y; joy *= Math.exp(-dt * 1.1); street.light(time, bad, dark, joy, tiltX, still); street.group.position.x += x; world.position.set(x + Math.sin(time * 90) * shake * 5, y + Math.cos(time * 77) * shake * 4, 0);
    const flick = bad * (still ? 0 : .12 * Math.sin(time * 23) * Math.sin(time * 7));
    const { haze, sun, air } = street.mood; scene.fog.color.copy(haze).lerp(red, bad * .55).multiplyScalar(1 - dark * .7);
    key.color.copy(warm).lerp(sun, .34).lerp(red, bad * .6); key.intensity = (2 - flick) * (1 - dark * .45); sky.color.copy(white).lerp(air, .5).lerp(blush, bad * .7); sky.groundColor.copy(warm).lerp(sun, .55); sky.intensity = 1.6 - dark * .7; lamp.intensity = (40 + amount * 260) * (1 + joy); lamp.color.set(bad > .5 ? "#ff5a6e" : "#ffd27a");
    clothMat.color.copy(white).lerp(tint.set("#ff6f86"), heat * .55);
    const age = still ? 9 : time - born, out = still ? 9 : time - revealed;
    shown.forEach((g, i) => {
      const t = clamp((age - i * .07) / .9, 0, 9), turn = revealed ? (1 - ease(clamp((out - i * .1) / 1.3, 0, 1))) * -Math.PI * 2 : 0, gone = box ? 1 - ease(clamp((time - box.t0) / .35, 0, 1)) : 1;
      g.scale.setScalar(Math.max(.001, g.userData.size * (t > 2 ? 1 : spring(t)) * gone)); g.rotation.set(0, turn + Math.sin(time * .8 + i) * .3, Math.sin(time * .9 + i * 2) * .025); g.visible = gone > .01 && amount > .04;
      if (stolen) { const u = still ? 1 : clamp((time - stolen - .5 - i * .22) / .7, 0, 1), k = u * u; g.position.set(g.userData.home.x + k * W * .75, g.userData.home.y + Math.sin(u * 3.1) * H * .22, g.userData.home.z + k * 620); g.rotation.z = -k * 2.4; g.visible = u < 1; } else g.position.copy(g.userData.home);
    });
    if (box) { const t = still ? 9 : time - box.t0 - .2, u = clamp(t / .42, 0, 1), rest = -H / 2 + 42 * box.s; box.o.visible = t > 0; const after = Math.max(0, t - .42); box.o.position.y = rest + (1 - u * u) * H * 1.1 + Math.abs(Math.sin(after * 9)) * 34 * Math.exp(-after * 5); box.o.rotation.y = -.45 + Math.sin(time * .6) * .12; const squash = Math.exp(-after * 9) * (u === 1 ? .14 : 0); box.o.scale.set(box.s * (1 + squash), box.s * (1 - squash), box.s * (1 + squash)); if (u === 1 && !box.hit) { box.hit = true; shake = .7; } }
    hang(); camera.position.set(0, 0, FAR); gl.render(scene, camera);
  }
  const settle = () => { if (!still) return; amount = target; for (let i = 0; i < 60; i++) step(); render(1); };
  wear("New York"); measure();
  let visible = true, last = 0, debt = 0, slow = 0, frames = 0, detail = 2;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  new ResizeObserver(() => { measure(); settle(); }).observe(booth);
  // Text above the stall can change height, which moves the stall without resizing it.
  let spot = ""; const follow = () => { const b = booth.getBoundingClientRect(), p = canvas.parentElement.getBoundingClientRect(), now = [b.left - p.left, b.top - p.top, p.width, p.height].map(Math.round).join(); if (now !== spot) { spot = now; measure(); settle(); } };
  setInterval(() => document.hidden || follow(), 200); document.fonts?.ready.then(follow);
  if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { goalX = (e.clientX / innerWidth) * 2 - 1; goalY = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  else addEventListener("scroll", () => { goalY = clamp(scrollY / innerHeight, 0, 1) * 1.6; }, { passive: true });
  if (!still) requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop);
    const raw = (t - last) / 1000, dt = Math.min(raw, .05); last = t; if (!visible || document.hidden || !W) return;
    debt = Math.min(debt + dt, .05); while (debt >= STEP) { step(); debt -= STEP; }
    if (swap) { swap.t += dt; if (!swap.done && swap.t > .55) { swap.done = true; wear(swap.city); for (const { q } of sides) for (let k = 2; k < N * 3; k += 3) q[k] -= 5; } target = swap.t < .75 ? 0 : wanted; if (swap.t > .75) swap = null; } else target = wanted;
    fly(dt); render(dt);
    // On a slow device, draw fewer pixels first and then drop the shadows.
    slow += Math.min(raw, .2); if (++frames === 80) { if (slow / frames > .028 && detail) { detail--; if (detail) { sharp = 1; measureSize(); } else { gl.shadowMap.enabled = false; key.castShadow = false; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); }); } } slow = frames = 0; }
  });

  return {
    /** Draw the curtains, hang the new city's cloth behind them, and open again. */
    dress(city) { if (city === worn || swap?.city === city) return; if (still || !revealed && time < .5) { wear(city); settle(); } else swap = { city, t: 0, done: false }; },
    open(v) { if (v === wanted) return; if (v === 1) { revealed = time; joy = still ? 0 : 1; } wanted = target = v; settle(); },
    goods(skus) {
      const key = skus.join(); if (key === shownKey) return; shownKey = key; revealed = 0; born = time;
      shelf.clear(); shown = skus.slice(0, 5).map((s) => { const g = (MODELS[s] ?? parcel)(); shelf.add(g); return g; }); lay(); settle();
    },
    parcel(on) { if (!!box === on) return; if (box) world.remove(box.o); box = on ? { o: parcel(), t0: time, s: Math.min(H * .0062, W * .0042, 2.6), hit: false } : null; if (box) { box.o.position.z = -DEPTH * .5; world.add(box.o); } settle(); },
    strike(word) {
      if (still) return; const o = new T.Mesh(plate, sign(word)), s = clamp(W / 620, .55, 1); o.castShadow = true; o.scale.setScalar(s);
      o.position.set((Math.random() - .5) * W * .62, (Math.random() - .4) * H * .5, 620); world.add(o);
      flying.push({ kind: "sign", o, t: 0, life: 1.7, z: 22 + flying.length % 4 * 15, rx: 1.4, ry: (Math.random() - .5) * 3, rz: (Math.random() - .5) * .5, v: 60, spin: (Math.random() - .5) * 5 });
    },
    coins(symbol) {
      if (still) return;
      for (let i = 0; i < 16; i++) { const o = new T.Mesh(coinGeo, coinFaces(symbol)); o.castShadow = true; o.visible = false; o.position.set(-W / 2 - 40 + Math.random() * 30, H * .1 + Math.random() * 60, 120 + Math.random() * 60); world.add(o); flying.push({ kind: "coin", o, t: -i * .045, life: 2.35, vx: W * (.35 + Math.random() * .75), vy: 420 + Math.random() * 330, vz: -90 - Math.random() * 60, wx: 7 + Math.random() * 9, wz: (Math.random() - .5) * 12 }); }
    },
    /** The goods leave through the front, for the shop that has no gate. */
    steal(on) { if (!!stolen === on) return; stolen = on ? time || .001 : 0; settle(); },
    hijack(on) { badGoal = on ? 1 : 0; if (on && !still) shake = 1; if (still) { bad = badGoal; settle(); } },
  };
}
