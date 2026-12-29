/**
 * The shop: a floating display with smooth stage curtains, lit like a studio product shot.
 * One world unit is one CSS pixel at the front of the shop, so the scene lines up with the page.
 */
import * as T from "./three.js";
import { MODELS, parcel, printed, studio } from "./models.js";
import { CLOTHS } from "./patterns.js";
import { makeOrbit, pacer, prepare, gloss as polish } from "./space.js";

const COLS = 97, ROWS = 25, DEPTH = 270, FAR = 1500, FULL = 1.32;
/** The curtain colour in each city. Its own printed cloth is the border at the hem. */
const VELVET = { "New York": "#c60f2e", Lagos: "#1a4ec2", Mumbai: "#eef2f9", "São Paulo": "#0c2f7a" };
const ease = (t) => 1 - (1 - t) ** 3, spring = (t) => 1 - Math.exp(-6 * t) * Math.cos(9 * t);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** How the goods are set out, one rack at a time. */
const RACKS = [{ hang: ["KAF-01", "ADI-01", "TOT-01"], sit: ["SLD-01", "CAP-01"] }, { stands: ["SUN-01", "BED-01", "BAN-01"] }, { shelves: [["MUG-01", "BOK-01"], ["VAS-01", "CUS-01"]] }];
const HANGS = new Set(["KAF-01", "ADI-01", "TOT-01"]);

export function makeStage(canvas, booth, still, { pick, turned } = {}) {
  let gl;
  try { gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }); } catch { return null; }
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.setClearColor(0, 0); gl.toneMapping = T.NeutralToneMapping; gl.localClippingEnabled = true;
  const scene = new T.Scene(), world = new T.Group(), camera = new T.PerspectiveCamera(30, 1, 50, 16000), street = makeOrbit(); scene.add(world, street.group); scene.environment = studio(gl); scene.environmentIntensity = .62;
  const mat = (color, more) => new T.MeshStandardMaterial({ color, roughness: .8, ...more });

  /* ---- light ---- */
  const sky = new T.HemisphereLight("#ffffff", "#8ba3b8", .7), key = new T.DirectionalLight("#f7f9fd", 2), lamp = new T.PointLight("#f6f9fd", 0, 900, 1.2);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0012; key.shadow.normalBias = 1.5; key.shadow.radius = 9; key.shadow.intensity = .55;
  scene.add(sky, key, key.target, lamp);

  /* ---- the shop ---- */
  const gloss = (color, more) => new T.MeshPhysicalMaterial({ color, roughness: .26, clearcoat: 1, clearcoatRoughness: .1, ...more });
  const shellMat = gloss("#f3f6fb"), wallMat = mat("#ffffff", { roughness: .95, envMapIntensity: .5 }), redMat = gloss("#d20f2f"), whiteMat = gloss("#ffffff"), stripMat = new T.MeshBasicMaterial({ color: "#8cc4ff", toneMapped: false });
  wallMat.map = (() => { const c = document.createElement("canvas"); c.width = 256; c.height = 160; const g = c.getContext("2d"), r = g.createRadialGradient(128, 60, 8, 128, 80, 170); r.addColorStop(0, "#ffffff"); r.addColorStop(.5, "#cfdcf0"); r.addColorStop(1, "#7f9cc8"); g.fillStyle = r; g.fillRect(0, 0, 256, 160); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();
  const body = new T.Group(); world.add(body);
  const rounded = (q, w, h, r) => { q.moveTo(-w / 2 + r, -h / 2); q.lineTo(w / 2 - r, -h / 2); q.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0); q.lineTo(w / 2, h / 2 - r); q.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2); q.lineTo(-w / 2 + r, h / 2); q.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI); q.lineTo(-w / 2, -h / 2 + r); q.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5); return q; };
  /** One smooth shell with a rounded opening, a lit edge, a striped pelmet and a base. Rebuilt when the page changes size. */
  function build() {
    body.traverse((o) => o.geometry?.dispose()); body.clear();
    const put = (geo, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.receiveShadow = true; body.add(o); return o; };
    const f = W < 460 ? 15 : 25, r = Math.min(50, H * .13), outer = rounded(new T.Shape(), W + f * 2, H + f * 2, r + f), hole = rounded(new T.Path(), W, H, r); outer.holes.push(hole);
    put(new T.ExtrudeGeometry(outer, { depth: DEPTH, bevelThickness: 9, bevelSize: 7, bevelOffset: -7, bevelSegments: 8, curveSegments: 36 }), shellMat, 0, 0, -DEPTH + 6);
    const wall = new T.PlaneGeometry(W + 8, H + 8), back = put(wall, wallMat, 0, 0, -DEPTH + 2); put(new T.ExtrudeGeometry(rounded(new T.Shape(), W + f * 2 - 4, H + f * 2 - 4, r + f), { depth: 4, bevelEnabled: false, curveSegments: 24 }), shellMat, 0, 0, -DEPTH - 6);
    const edge = rounded(new T.Path(), W - 3, H - 3, r - 1).getSpacedPoints(260).slice(0, -1).map((p) => new T.Vector3(p.x, p.y, 0)), strip = put(new T.TubeGeometry(new T.CatmullRomCurve3(edge, true), 420, 2.1, 8, true), stripMat, 0, 0, 13); strip.receiveShadow = false;
    // The pelmet hides the curtain rail, in the red and white of the logo.
    const n = Math.max(7, Math.round(W / 58) | 1), w = W / n, drop = Math.min(34, H * .085), flap = new T.Shape(); flap.moveTo(-w / 2, drop); flap.lineTo(-w / 2, 0); flap.absarc(0, 0, w / 2, Math.PI, Math.PI * 2); flap.lineTo(w / 2, drop); flap.lineTo(-w / 2, drop);
    const flapGeo = new T.ExtrudeGeometry(flap, { depth: 6, bevelThickness: 3, bevelSize: 2.4, bevelOffset: -2.6, bevelSegments: 5, curveSegments: 24 }); for (let i = 0; i < n; i++) put(flapGeo, i % 2 ? whiteMat : redMat, (i - (n - 1) / 2) * w, H / 2 - drop + 2, -8);
    const foot = put(new T.ExtrudeGeometry(rounded(new T.Shape(), W * .8, 20, 9.9), { depth: 96, bevelThickness: 5, bevelSize: 4, bevelSegments: 6, curveSegments: 16 }), redMat, 0, -H / 2 - f - 12, -DEPTH * .5 - 48); foot.receiveShadow = false;
  }

  // Two thrusters hold the stall up.
  const jets = [-1, 1].map((s) => { const g = new T.Group(), pod = new T.Mesh(new T.LatheGeometry([[0, 14], [13, 14], [16, 9], [17, -2], [22, -12], [20, -13], [14, -4], [0, -4]].map((p) => new T.Vector2(...p)), 40), mat("#dfe5ee", { roughness: .2, metalness: 1 })), fire = [[13, 92, "#2f82ff", .5], [7, 58, "#dfe9f9", .9]].map(([r, l, c, o]) => { const f = new T.Mesh(new T.ConeGeometry(r, l, 20, 1, true).rotateX(Math.PI).translate(0, -l / 2, 0), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false })); f.position.y = -12; g.add(f); return f; }); g.add(pod); g.userData = { s, fire }; world.add(g); return g; });

  /* ---- curtains ---- */
  // Each side is one sheet in even folds. The folds deepen as it gathers, so the cloth never stretches, and the hem swings after the rail.
  let worn = null, texture = null, clothFor = "";
  const clothMat = new T.MeshPhysicalMaterial({ side: T.DoubleSide, roughness: .78, sheen: 1, sheenRoughness: .42, sheenColor: new T.Color("#ffffff").multiplyScalar(.5), envMapIntensity: .55 });
  function sew() {
    const k = worn + Math.round(H / 24); if (!W || k === clothFor) return; clothFor = k;
    const w = 640, h = Math.round((w * H) / 340), c = document.createElement("canvas"), g = c.getContext("2d"), band = Math.min(h * .2, 130); c.width = w; c.height = h; g.fillStyle = VELVET[worn] ?? VELVET["New York"]; g.fillRect(0, 0, w, h);
    const print = (CLOTHS[worn] ?? CLOTHS["New York"])(); for (let x = 0; x < 4; x++) g.drawImage(print, 0, 0, 512, 512 * (band / 160), x * 160, h - band - 14, 160, band); g.fillStyle = worn === "Mumbai" ? "#c60f2e" : "#f6f9fd"; g.fillRect(0, h - band - 24, w, 10); g.fillRect(0, h - 14, w, 5);
    texture?.dispose(); texture = new T.CanvasTexture(c); texture.colorSpace = T.SRGBColorSpace; texture.wrapS = T.RepeatWrapping; texture.anisotropy = 8; clothMat.map = texture; clothMat.needsUpdate = true;
  }
  const wear = (city) => { worn = city; if (W) lay3d(); sew(); };
  const sides = [-1, 1].map((side) => {
    const geo = new T.PlaneGeometry(1, 1, COLS - 1, ROWS - 1), mesh = new T.Mesh(geo, clothMat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; world.add(mesh); return { side, geo };
  });
  let intro = still ? 1 : 0, W = 0, H = 0, wide = 0, dark = 0, joy = 0, wanted = .84, target = .84, amount = .84, speed = 0, hem = .84, hemSpeed = 0, heat = 0, time = 0, swap = null; const waves = [];
  const lay3d = () => street.build(worn, W, H, -H / 2 - 23, wide);
  function step(dt) {
    time += dt; heat *= Math.exp(-dt * 3.7); const goal = intro < .35 ? 0 : target;
    for (let n = 0; n < 4; n++) { const h = dt / 4; speed += ((goal - amount) * 30 - speed * 10.5) * h; amount += speed * h; hemSpeed += ((amount - hem) * 46 - hemSpeed * 7.5) * h; hem += hemSpeed * h; }
    while (waves.length && time - waves[0].t > 1.6) waves.shift();
  }
  function hang() {
    const cloth = W * .515, folds = Math.max(6, Math.round(cloth / 50)), top = H / 2 - 4, tall = H - 9, tuck = W * .012;
    for (const { side, geo } of sides) {
      const at = geo.attributes.position.array; let k = 0;
      for (let j = 0; j < ROWS; j++) {
        const v = j / (ROWS - 1), open = Math.max(-.012, amount + (hem - amount) * v ** 1.6), w = cloth * (1 - open * .8), wave = w / folds, depth = Math.min(30, (wave / Math.PI) * Math.sqrt(Math.max(.02, (cloth * FULL) / w - 1))) * (.62 + .38 * v), flare = 1 + v * v * .05 * open;
        for (let i = 0; i < COLS; i++, k += 3) {
          const u = i / (COLS - 1), a = u * folds * Math.PI * 2 + Math.sin(u * 7 + side) * .5 * v, breeze = still ? 0 : Math.sin(time * .9 + u * 5 + v * 2.2 + side) * 3.4 * v;
          let x = -W / 2 - tuck + w * u * flare - Math.sin(a * 2) * wave * .11 * Math.min(1, depth / 14), y = top - v * tall + (1 - Math.cos(a)) * .9 * v, z = Math.sin(a) * depth + Math.sin(a * .5 + 1) * 3 * v + breeze - 44;
          if (side > 0) x = -x;
          for (const q of waves) { const d = Math.hypot(x - q.x, y - q.y), age = time - q.t; z -= q.f * 20 * Math.exp(-age * 3.6 - d / 150) * Math.cos(d * .045 - age * 17); }
          at[k] = x; at[k + 1] = y; at[k + 2] = z;
        }
      }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    }
  }
  const punch = (x, y, f = 1) => { waves.push({ x, y, f, t: time }); if (waves.length > 5) waves.shift(); };

  /* ---- goods ---- */
  let shown = [], shownKey = "", box = null, born = 0, revealed = 0, stolen = 0;
  const shelf = new T.Group(); world.add(shelf);
  // Everything stands or hangs on a rack. The racks slide past behind the curtains, and the shop's walls cut them off cleanly.
  const walls = [new T.Plane(), new T.Plane()], metal = new T.MeshStandardMaterial({ color: "#eef2f7", metalness: 1, roughness: .16, clippingPlanes: walls }), board = gloss("#ffffff", { clippingPlanes: walls }), standMat = gloss("#f4f7fc", { clippingPlanes: walls }), glowMat = new T.MeshBasicMaterial({ color: "#8cc4ff", toneMapped: false, clippingPlanes: walls });
  let racks = [], prices = null, at = 0, goal2 = 0, drift = 0, idle = 0, touched = false, over = null, full = false; const tags = new Map(), fixtures = [], VIEW = () => W * .66, PITCH = () => W * .96;
  /** One of the goods, measured so that it rests on a shelf by its base or hangs from a rail by its top. */
  function stock(sku) {
    const thing = (MODELS[sku] ?? parcel)(worn), holder = new T.Group(), steel = metal, bent = (pts, r) => { const o = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((q) => new T.Vector3(...q))), 40, r, 10), steel); o.castShadow = true; thing.add(o); };
    if (sku === "ADI-01" || sku === "KAF-01") bent([[-26, 36, 0], [-12, 46, 0], [0, 53, 0], [0, 62, 0], [6, 68, 0], [2, 75, 0], [-5, 71, 0]], 1.5);
    if (sku === "BED-01") { bent([[-52, 40, 0], [-20, 41, 0], [20, 41, 0], [52, 40, 0]], 2.6); bent([[0, 41, -3], [0, 0, -3], [0, -58, -3]], 2.4); const foot = new T.Mesh(new T.CylinderGeometry(22, 24, 5, 40), steel); foot.position.set(0, -58, -3); thing.add(foot); }
    const box3 = new T.Box3().setFromObject(thing), hung = HANGS.has(sku), mid = (box3.min.x + box3.max.x) / 2;
    thing.position.x -= mid; thing.position.y -= hung ? box3.max.y : box3.min.y; holder.add(thing); holder.userData = { sku, hung, w: box3.max.x - box3.min.x, h: box3.max.y - box3.min.y };
    holder.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.clippingPlanes = walls; }); return holder;
  }
  const tagMat = (text) => { if (!tags.has(text)) { const c = document.createElement("canvas"); c.width = 232; c.height = 84; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 232, 84); g.fillStyle = "#c60f2e"; g.fillRect(0, 0, 232, 9); g.fillStyle = "#0a1428"; g.textAlign = "center"; g.textBaseline = "middle"; let z = 60; do g.font = `800 ${z}px Figtree, sans-serif`; while (g.measureText(text).width > 206 && (z -= 2) > 18); g.fillText(text, 116, 49); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const side = mat("#dfe6f0", { clippingPlanes: walls }); tags.set(text, [side, side, side, side, new T.MeshStandardMaterial({ map: t, roughness: .5, clippingPlanes: walls }), side]); } return tags.get(text); };
  function lay() {
    for (const o of fixtures) o.geometry.dispose(); fixtures.length = 0; shelf.clear(); racks = []; if (!W) return;
    const n = Math.max(7, Math.round(W / 58) | 1), top = H / 2 - Math.min(34, H * .085) - W / n / 2 - 8, low = -H / 2 + Math.min(16, H * .04), tall = top - low, view = VIEW(), z = -DEPTH * .62, tw = clamp(W * .115, 42, 74), free = [...shown];
    const take = (sku) => { const i = free.findIndex((g) => g.userData.sku === sku); return i < 0 ? [] : free.splice(i, 1); };
    const plan = full ? RACKS.map((r) => ({ hang: (r.hang ?? []).flatMap(take), sit: (r.sit ?? []).flatMap(take), stands: (r.stands ?? []).flatMap(take), shelves: (r.shelves ?? []).map((row) => row.flatMap(take)) })) : [{ hang: free.filter((g) => g.userData.hung), sit: free.some((g) => g.userData.hung) ? free.filter((g) => !g.userData.hung) : [], stands: free.some((g) => g.userData.hung) ? [] : free, shelves: [] }];
    for (const r of plan) {
      const bay = new T.Group(); shelf.add(bay); const made = { bay, items: [] }; racks.push(made);
      const fix = (geo, m, x, y, zz, cast = true) => { const o = new T.Mesh(geo, m); o.position.set(x, y, zz); o.castShadow = cast; o.receiveShadow = true; bay.add(o); fixtures.push(o); return o; };
      const plank = (w, y, d = 118) => { const o = fix(new T.ExtrudeGeometry(rounded(new T.Shape(), w, d, 14), { depth: 6, bevelThickness: 2.5, bevelSize: 2.5, bevelSegments: 5, curveSegments: 12 }), board, 0, y, z); o.rotation.x = -Math.PI / 2; fix(new T.BoxGeometry(w - 34, 1.8, 1.8), glowMat, 0, y - 3, z + d / 2 - 3, false); };
      const place = (g, x, y, hMax, wMax, tagY) => {
        const u = g.userData, size = Math.min(hMax / u.h, wMax / u.w); u.size = size; u.home = new T.Vector3(x, y, z); u.mid = new T.Vector3(x, y + (u.hung ? -1 : 1) * u.h * size / 2, z); u.box = [u.w * size / 2 + 8, u.h * size / 2 + 8]; g.position.copy(u.home); bay.add(g); made.items.push(g);
        if (prices?.[u.sku]) { const t = fix(new T.BoxGeometry(tw, tw * .36, 2.5), tagMat(prices[u.sku]), x, tagY ?? y - u.h * size - tw * .2, u.hung ? z + 24 : z + 64, false); t.rotation.x = -.06; }
      };
      const spread = (row, i, w) => (i - (row.length - 1) / 2) * (w / row.length);
      if (r.hang.length) {
        const below = r.sit.length > 0, wide2 = full ? view : Math.min(view, r.hang.length * tall * .95), bar = fix(new T.CylinderGeometry(3.6, 3.6, wide2 + 26, 24), metal, 0, top, z); bar.rotation.z = Math.PI / 2;
        for (const s of [-1, 1]) { fix(new T.CylinderGeometry(3.6, 3.6, tall, 20), metal, s * (wide2 / 2 + 13), low + tall / 2, z); fix(new T.SphereGeometry(6, 20, 14), metal, s * (wide2 / 2 + 13), top, z); }
        r.hang.forEach((g, i) => place(g, spread(r.hang, i, wide2), top + 3, tall * (below ? .52 : full ? .74 : .84), (wide2 / r.hang.length) * .9)); if (below || !full) plank(wide2 + 60, low + 2);
        r.sit.forEach((g, i) => place(g, spread(r.sit, i, wide2 * .82), low + 11, tall * .25, (wide2 / r.sit.length) * .56, low + 2));
      }
      if (r.stands.length) r.stands.forEach((g, i) => {
        const cell = Math.min(view / r.stands.length, tall * .9), high = tall * (r.stands.length === 1 ? .22 : i % 2 ? .42 : .26), x = (i - (r.stands.length - 1) / 2) * cell, rad = Math.min(cell * .43, 58);
        fix(new T.LatheGeometry([[0, -14], [rad, -14], [rad, high - 5], [rad - 1.5, high - 1.5], [rad - 5, high], [0, high]].map((q) => new T.Vector2(...q)), 64), standMat, x, low, z); const halo = fix(new T.TorusGeometry(rad + .4, 1.1, 8, 72), glowMat, x, low + high - 10, z, false); halo.rotation.x = Math.PI / 2;
        place(g, x, low + high + 1, Math.min(tall - high - 10, tall * .58), cell * .84, low + high - Math.min(30, high * .5));
      });
      if (r.shelves.length) {
        const ys = [low + tall * .53, low + 2]; r.shelves.forEach((row, j) => { plank(view + 20, ys[j]); row.forEach((g, i) => place(g, spread(row, i, view * .9), ys[j] + 9, tall * (j ? .43 : .4), (view / row.length) * .7, ys[j])); });
        for (const s of [-1, 1]) fix(new T.CylinderGeometry(3.2, 3.2, tall, 20), metal, s * (view / 2 - 4), low + tall / 2, z - 50);
      }
    }
    goal2 = clamp(goal2, 0, racks.length - 1); at = clamp(at, 0, racks.length - 1); turned?.(goal2, full ? racks.length : 1);
  }
  const go = (i, mine = true) => { if (mine) touched = true; idle = 0; goal2 = clamp(i, 0, racks.length - 1); turned?.(goal2, full ? racks.length : 1); if (still) { at = goal2; settle(); } };
  const spot3 = new T.Vector3();
  /** Which of the goods is under a point on the page. */
  function under(x, y) { const c = canvas.getBoundingClientRect(), r = racks[Math.round(at)]; if (!r || !full || amount < .5) return null; return r.items.find((g) => { spot3.copy(g.userData.mid); r.bay.localToWorld(spot3).project(camera); return Math.abs(c.left + (spot3.x + 1) / 2 * c.width - x) < g.userData.box[0] && Math.abs(c.top + (1 - spot3.y) / 2 * c.height - y) < g.userData.box[1]; }) ?? null; }
  let grab = null;
  booth.addEventListener("pointerdown", (e) => { if (e.button || e.target.closest("button") || racks.length < 1) return; grab = { x: e.clientX, y: e.clientY, at, moved: false, vx: 0, lx: e.clientX, lt: e.timeStamp }; });
  addEventListener("pointermove", (e) => {
    if (!grab) { if (e.pointerType === "mouse") { over = booth.contains(e.target) ? under(e.clientX, e.clientY) : null; booth.style.cursor = over ? "pointer" : racks.length > 1 ? "grab" : ""; } return; }
    const dx = e.clientX - grab.x; if (!grab.moved && Math.abs(dx) > 6) { grab.moved = touched = true; try { booth.setPointerCapture(e.pointerId); } catch {} } if (!grab.moved || racks.length < 2) return;
    grab.vx = (e.clientX - grab.lx) / Math.max(8, e.timeStamp - grab.lt); grab.lx = e.clientX; grab.lt = e.timeStamp; const raw = grab.at - dx / PITCH(), end = racks.length - 1; at = raw < 0 ? raw * .3 : raw > end ? end + (raw - end) * .3 : raw; drift = 0; if (still) render(0);
  });
  const drop = (e) => { if (!grab) return; const was = grab; grab = null; if (was.moved) go(Math.round(clamp(at - was.vx * .45, Math.round(was.at) - 1, Math.round(was.at) + 1))); else if (e.type === "pointerup") { const g = under(e.clientX, e.clientY); if (g) { touched = true; pick?.(g.userData.sku); } } };
  addEventListener("pointerup", drop); addEventListener("pointercancel", drop);
  let rolled = 0; booth.addEventListener("wheel", (e) => { if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || racks.length < 2) return; e.preventDefault(); if (e.timeStamp - rolled > 420 && Math.abs(e.deltaX) > 6) { rolled = e.timeStamp; go(goal2 + Math.sign(e.deltaX)); } }, { passive: false });

  /* ---- things that fly ---- */
  const flying = [], label = new Map();
  const plate = (() => { const s = new T.Shape(), w = 66, h = 34, r = 11; s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h); return new T.ExtrudeGeometry(s, { depth: 14, bevelThickness: 3, bevelSize: 3, bevelSegments: 3 }); })();
  const redSide = mat("#8b0b2c"), coinSide = mat("#5e91de", { metalness: .4, roughness: .35 });
  function sign(word) {
    if (!label.has(word)) label.set(word, [new T.MeshStandardMaterial({ roughness: .6, map: printed(512, (c) => {
      c.fillStyle = "#c8102e"; c.fillRect(0, 0, 138, 74); c.strokeStyle = "#fff"; c.lineWidth = 5; c.beginPath(); c.roundRect(7, 7, 124, 60, 9); c.stroke();
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "400 42px 'Dela Gothic One', sans-serif"; c.fillText(word, 69, 40);
    }, 138, 74) }), redSide]);
    return label.get(word);
  }
  function coinFaces(symbol) {
    const k = "coin" + symbol;
    if (!label.has(k)) { const t = printed(160, (c) => { c.fillStyle = "#e4edfa"; c.fillRect(0, 0, 40, 40); c.strokeStyle = "#5e91de"; c.lineWidth = 2; c.beginPath(); c.arc(20, 20, 16, 0, 7); c.stroke(); c.fillStyle = "#24416c"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `800 ${symbol.length > 1 ? 14 : 20}px 'Dela Gothic One', Unbounded, sans-serif`; c.fillText(symbol, 20, 21); }, 40); t.repeat.set(1, 1); t.offset.set(0, 0); const f = mat("#fff", { map: t, metalness: .25, roughness: .35 }); label.set(k, [coinSide, f, f]); }
    return label.get(k);
  }
  const coinGeo = new T.CylinderGeometry(17, 17, 5, 34);
  function fly(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i], o = f.o; f.t += dt; if (f.t < 0) continue; o.visible = true;
      if (f.kind === "sign") {
        const hit = .17;
        if (f.t < hit) { const k = (f.t / hit) ** 2; o.position.z = 620 + (f.z - 620) * k; o.rotation.set(f.rx * (1 - k), f.ry * (1 - k), f.rz); }
        else { if (!f.done) { f.done = true; heat = 1; shake = 1; punch(o.position.x, o.position.y, 1.5); } if (f.t > .75) { f.v -= 2400 * dt; o.position.y += f.v * dt; o.position.z += 90 * dt; o.rotation.x += 3 * dt; o.rotation.z += f.spin * dt; } else o.position.z = f.z - 7 * Math.exp(-(f.t - hit) * 12) * Math.cos((f.t - hit) * 40); }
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
    build(); sew();
    key.position.set(-W * .3, H * .9, 1100); key.target.position.set(0, -H * .1, -60); const s = Math.max(W, H) * .8; Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 100, far: 2400 }); key.shadow.camera.updateProjectionMatrix();
    lamp.position.set(0, H * .4, -DEPTH * .4); for (const j of jets) { j.scale.setScalar(Math.max(.5, Math.min(1.15, W / 640))); j.position.set(j.userData.s * W * .3, -H / 2 - (W < 460 ? 44 : 60), -DEPTH * .5); }
    for (const { side, geo } of sides) { const uv = geo.attributes.uv.array; for (let j = 0, k = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++, k += 2) { uv[k] = ((side < 0 ? i : -i) / (COLS - 1)) * (W * .515) / 340; uv[k + 1] = 1 - j / (ROWS - 1); } geo.attributes.uv.needsUpdate = true; }
    lay();
  }
  const red = new T.Color("#ff3148"), warm = new T.Color("#f7f9fd"), white = new T.Color("#ffffff"), tint = new T.Color(), blush = new T.Color("#ff8fa6");
  function render(dt, since = dt) {
    bad += (badGoal - bad) * Math.min(1, dt * 4); shake *= Math.exp(-dt * 9);
    tiltX += (goalX - tiltX) * Math.min(1, dt * 5); tiltY += (goalY - tiltY) * Math.min(1, dt * 5);
    world.rotation.set(tiltY * .07 + (still ? 0 : Math.sin(time * .6) * .012), tiltX * .12 + (still ? 0 : Math.sin(time * .45) * .03), still ? 0 : Math.sin(time * .5) * .008); for (const j of jets) j.userData.fire.forEach((f, i) => { f.scale.y = still ? 1 : .82 + .16 * Math.sin(time * (31 + i * 9) + j.userData.s) + (1 - ease(intro)) * 2.4; });
    const { x = 0, y = 0 } = world.userData; dark += ((stolen ? 1 : 0) - dark) * Math.min(1, dt * 5); street.group.position.y = y; joy *= Math.exp(-dt * 1.1); street.light(time, bad, dark, joy, tiltX, still); street.group.position.x += x; world.position.set(x + Math.sin(time * 90) * shake * 5, y + Math.cos(time * 77) * shake * 4 + (still ? 0 : Math.sin(time * .8) * 5), 0);
    const flick = bad * (still ? 0 : .12 * Math.sin(time * 23) * Math.sin(time * 7));
    const { sun, air } = street.mood; 
    key.color.copy(warm).lerp(sun, .34).lerp(red, bad * .6); key.intensity = (2 - flick) * (1 - dark * .45); sky.color.copy(white).lerp(air, .5).lerp(blush, bad * .7); sky.groundColor.set("#8ba3b8").lerp(red, bad * .7); sky.intensity = .7 - dark * .35; scene.environmentIntensity = .62 - dark * .3; stripMat.color.set("#8cc4ff").lerp(red, Math.min(1, bad + heat)).lerp(white, Math.min(1, joy)); lamp.intensity = (40 + amount * 260) * (1 + joy); lamp.color.set(bad > .5 ? "#ff5a6e" : "#f6f9fd");
    clothMat.color.copy(white).lerp(tint.set("#ff6f86"), heat * .4);
    const age = still ? 9 : time - born, out = still ? 9 : time - revealed;
    if (!grab) { if (still) at = goal2; else { drift += ((goal2 - at) * 70 - drift * 15) * dt; at += drift * dt; } if (full && !touched && !still && intro === 1 && amount > .7 && (idle += dt) > 4.6) go((goal2 + 1) % racks.length, false); }
    world.updateMatrixWorld(); const wallAt = stolen ? 1e5 : W / 2; walls[0].normal.set(1, 0, 0); walls[0].constant = wallAt; walls[1].normal.set(-1, 0, 0); walls[1].constant = wallAt; for (const w of walls) w.applyMatrix4(world.matrixWorld);
    racks.forEach(({ bay, items }, b) => {
      const off = b - at; bay.position.x = off * PITCH(); bay.visible = Math.abs(off) < .98;
      items.forEach((g, i) => {
        const u = g.userData, t = clamp((age - i * .08) / .9, 0, 9), turn = revealed ? (1 - ease(clamp((out - i * .1) / 1.3, 0, 1))) * -Math.PI * 2 : 0, gone = box ? 1 - ease(clamp((time - box.t0) / .35, 0, 1)) : 1; u.lift = (u.lift ?? 0) + ((g === over ? 1 : 0) - (u.lift ?? 0)) * Math.min(1, dt * 12);
        g.scale.setScalar(Math.max(.001, u.size * (1 + u.lift * .09) * (t > 2 ? 1 : spring(t)) * gone)); g.rotation.set(0, turn + (u.hung ? .16 : .24) * Math.sin(time * .7 + i * 1.3) + u.lift * .5, u.hung ? Math.sin(time * 1.1 + i) * .012 - clamp(drift * .05, -.16, .16) : 0); g.visible = gone > .01 && amount > .015;
        if (stolen) { const v = still ? 1 : clamp((time - stolen - .5 - i * .22) / .7, 0, 1), k = v * v; g.position.set(u.home.x + k * W * .75, u.home.y + Math.sin(v * 3.1) * H * .22, u.home.z + k * 620); g.rotation.z = -k * 2.4; g.visible = v < 1; } else g.position.copy(u.home);
      });
    });
    if (box) { const t = still ? 9 : time - box.t0 - .2, u = clamp(t / .42, 0, 1), rest = -H / 2 + 42 * box.s; box.o.visible = t > 0; const after = Math.max(0, t - .42); box.o.position.y = rest + (1 - u * u) * H * 1.1 + Math.abs(Math.sin(after * 9)) * 34 * Math.exp(-after * 5); box.o.rotation.y = -.45 + Math.sin(time * .6) * .12; const squash = Math.exp(-after * 9) * (u === 1 ? .14 : 0); box.o.scale.set(box.s * (1 + squash), box.s * (1 - squash), box.s * (1 + squash)); if (u === 1 && !box.hit) { box.hit = true; shake = .7; } }
    intro = Math.min(1, intro + since / 2.4); hang(); { const u = 1 - ease(intro); world.position.y += u * H * 2.2; world.rotation.x -= u * .9; world.rotation.y += u * 2.6; world.scale.setScalar(1 - u * .55); } camera.position.set(0, 0, FAR); gl.render(scene, camera);
  }
  const settle = () => { if (!still) return; amount = hem = target; speed = hemSpeed = 0; time += 1; render(1); };
  wear("New York"); measure();
  let visible = true, last = 0; const pace = pacer((pixels, plain) => { sharp = pixels; measureSize(); polish(gl, scene, !plain); });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  new ResizeObserver(() => { measure(); settle(); }).observe(booth);
  // Text above the stall can change height, which moves the stall without resizing it.
  let spot = ""; const follow = () => { const b = booth.getBoundingClientRect(), p = canvas.parentElement.getBoundingClientRect(), now = [b.left - p.left, b.top - p.top, p.width, p.height].map(Math.round).join(); if (now !== spot) { spot = now; measure(); settle(); } };
  setInterval(() => document.hidden || follow(), 200); document.fonts?.ready.then(follow);
  if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { goalX = (e.clientX / innerWidth) * 2 - 1; goalY = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  else addEventListener("scroll", () => { goalY = clamp(scrollY / innerHeight, 0, 1) * 1.6; }, { passive: true });
  let begun = still;
  if (!still) requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop);
    const gap = (t - last) / 1000; last = t; if (!begun || !visible || document.hidden || !W) return; const raw = pace.due(gap), dt = Math.min(raw, .05); if (!raw) return;
    step(dt);
    if (swap) { swap.t += dt; if (!swap.done && swap.t > .95) { swap.done = true; wear(swap.city); punch(0, 0, .8); } target = swap.t < 1.1 ? 0 : wanted; if (swap.t > 1.1) swap = null; } else target = wanted;
    fly(dt); render(dt, Math.min(raw, .3));
    pace(raw);
  });

  return {
    /** Get every shader and picture ready with one unseen frame, so the opening starts at full speed. */
    async ready() { await prepare(gl, scene, camera); if (still) return settle(); intro = 1; render(0); },
    /** Drop the shop into orbit. */
    begin() { if (begun) return; intro = 0; born = time; begun = true; },
    /** Draw the curtains, hang the new city's cloth behind them, and open again. */
    dress(city) { if (city === worn || swap?.city === city) return; if (still || !revealed && time < .5) { wear(city); settle(); } else swap = { city, t: 0, done: false }; },
    open(v) { if (v === wanted) return; if (v === 1) { revealed = time; joy = still ? 0 : 1; } wanted = target = v; settle(); },
    goods(skus, tagged = null) {
      const key = skus.join() + worn + (tagged ? Object.values(tagged) : ""); if (key === shownKey) return; shownKey = key; revealed = 0; born = time; prices = tagged; full = !!tagged; at = goal2 = drift = idle = 0; over = null;
      for (const g of shown) g.traverse((o) => o.geometry?.dispose()); shown = (full ? skus : skus.slice(0, 6)).map(stock); lay(); settle();
    },
    /** Show the next rack, or the one before. */
    turn(by) { go(goal2 + by); },
    rack(i) { go(i); },
    parcel(on) { if (!!box === on) return; if (box) world.remove(box.o); box = on ? { o: parcel(), t0: time, s: Math.min(H * .0062, W * .0042, 2.6), hit: false } : null; if (box) { box.o.position.z = -DEPTH * .42; world.add(box.o); } settle(); },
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
