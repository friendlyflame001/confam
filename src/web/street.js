/** The street behind the stall: one evening for each city, built from simple shapes and drawn textures. */
import * as T from "./three.js";

const PLACES = {
  "New York": { mood: ["#8a4a86","#ff9a56","#c9a6e8"], walls: ["#5a2f3c", "#6d3b35", "#40304f", "#4b3a5e"], lit: ["#ffd98a", "#ffc05c", "#ffe9bd"], ground: ["#1d1a3d", "#6a4468"], tall: [1.1, 1.75], roof: "tank", strand: "bulbs" },
  "Lagos": { mood: ["#c65238","#ffc04a","#f2a58c"], walls: ["#8a3f2c", "#a3562f", "#6b2f45", "#7c5130"], lit: ["#ffe08a", "#ffb84d", "#fff0c2"], ground: ["#2e1430", "#a34a2e"], tall: [.62, 1.05], roof: "palm", strand: "bulbs" },
  "Mumbai": { mood: ["#8c4a94","#ff8f7a","#9fc4ec"], walls: ["#155062", "#1f6a70", "#5d2f63", "#274a72"], lit: ["#ffcf7a", "#ffa94a", "#ffe6b3"], ground: ["#0f2038", "#8a3d6b"], tall: [.75, 1.2], roof: "dome", strand: "marigold" },
  "São Paulo": { mood: ["#2f8f80","#ffd766","#9fdcd2"], walls: ["#1c4a4a", "#28566a", "#20395e", "#3b5a4a"], lit: ["#fff0a8", "#ffd35c", "#d9f5d0"], ground: ["#0c2230", "#2f7a6a"], tall: [1.2, 2.1], roof: "mast", strand: "flags" },
};
/** `mood` is haze, low sun and open sky. Everything in the picture is lit by these three. */
const canvas = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t; };
/** The same city always gets the same street. */
const dice = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const glow = canvas(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(.16, "#ffffffd0"); r.addColorStop(.4, "#ffffff38"); r.addColorStop(1, "#fff0"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });

export function makeStreet() {
  const root = new T.Group(), mood = { haze: new T.Color("#8a4a86"), sun: new T.Color("#ff9a56"), air: new T.Color("#c9a6e8") };
  let group, made, lights, tinted, strands, lifts, city = "", size = "", now = null, old = null, clock = 0;
  const own = (x) => { made.push(x); return x; };
  const flat = (color, more) => own(new T.MeshBasicMaterial({ color, ...more }));
  const drop = (set) => { root.remove(set.group); set.made.forEach((x) => x.dispose()); };

  function facade(p, roll, wall) {
    return own(canvas(256, 512, (g) => {
      g.fillStyle = wall; g.fillRect(0, 0, 256, 512); g.fillStyle = "#00000026"; for (let y = 0; y < 512; y += 64) g.fillRect(0, y, 256, 5);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 5; x++) {
        const on = roll() < .42, X = 14 + x * 49, Y = 16 + y * 64; g.fillStyle = "#0000003a"; g.fillRect(X - 3, Y - 3, 37, 46);
        g.fillStyle = on ? p.lit[Math.floor(roll() * 3)] : "#0d123855"; g.globalAlpha = on ? .5 + roll() * .5 : 1; g.beginPath(); if (p.roof === "dome") g.roundRect(X, Y, 31, 40, [16, 16, 0, 0]); else g.rect(X, Y, 31, 40); g.fill(); g.globalAlpha = 1;
        if (on && roll() < .4) { g.fillStyle = "#0000002e"; g.fillRect(X, Y, 31, 12 + roll() * 14); }
      }
    }));
  }
  /** Lay the street out for a stall `W` by `H` whose foot is at `foot`, seen through a window `V` wide. */
  function build(name, W, H, foot, V) {
    const key = [name, Math.round(W / 40), Math.round(H / 40), Math.round(V / 60)].join(); if (key === size) return; const city0 = city, moved = !!city && city !== name; size = key; city = name;
    if (old) { drop(old); old = null; }
    if (now) { if (moved) { old = now; old.end = clock; } else drop(now); }
    group = new T.Group(); made = []; lights = []; tinted = []; strands = []; lifts = []; root.add(group);
    now = { group, made, tinted, strands, lifts, start: moved || !city0 ? clock : -9 };
    const p = PLACES[name] ?? PLACES["New York"], roll = dice(name.length * 7919 + 17), half = Math.max(W * .66, 170), skins = p.walls.map((w) => facade(p, roll, w)), unit = Math.max(.62, Math.min(1.1, H / 420));
    // Two rows of buildings running away from the viewer.
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
      const w = 420, d = 250, h = (p.tall[0] + roll() * (p.tall[1] - p.tall[0])) * 520 * unit, z = -230 - i * 262, far = i / 8;
      const geo = own(new T.BoxGeometry(w, h, d)), uv = geo.attributes.uv, wide = [d, d, w, w, w, w];
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * wide[Math.floor(k / 4)] / 190, uv.getY(k) * h / 380);
      const mat = flat("#fff", { map: skins[Math.floor(roll() * 4)] }), box = new T.Mesh(geo, mat), x = side * (half + w / 2 + roll() * 26);
      box.position.set(x, foot + h / 2, z); group.add(box); tinted.push([mat, .9 - far * .2, far]); lifts.push([box, h, i, side]);
      const lip = new T.Mesh(own(new T.BoxGeometry(w + 16, 12, d + 8)), flat("#0f1236")); lip.position.set(x, foot + h, z); group.add(lip); tinted.push([lip.material, 1, far]); lifts.push([lip, h, i, side]);
      const top = foot + h, edge = x - side * (w / 2 - 60), dark = () => { const m = flat("#171a45"); tinted.push([m, 1]); return m; }, put = (g, m, y, sx = 0) => { const o = new T.Mesh(own(g), m); o.position.set(edge + sx, y, z); group.add(o); lifts.push([o, h, i, side]); return o; };
      if (p.roof === "tank" && i % 2 === 0) { const m = dark(); put(new T.CylinderGeometry(26, 26, 50, 14), m, top + 56); put(new T.ConeGeometry(30, 22, 14), m, top + 92); for (const s of [-18, 18]) put(new T.BoxGeometry(5, 34, 5), m, top + 16, s); }
      if (p.roof === "dome" && i % 2 === 0) { const m = flat("#c47a3a"); tinted.push([m, .7]); put(new T.SphereGeometry(48, 20, 12), m, top + 14); put(new T.ConeGeometry(6, 34, 8), m, top + 76); }
      if (p.roof === "mast" && i % 3 === 0) { put(new T.CylinderGeometry(2, 5, 130, 6), dark(), top + 65); lights.push([edge, top + 132, z, 60, "#ff5a5a"]); }
      if (p.roof === "palm" && i % 2 === 1) {
        const trunk = dark(), leaf = flat("#1d4a35", { side: T.DoubleSide }), X = side * (half - 24), tall = 240 * unit + roll() * 60; tinted.push([leaf, 1]);
        const t = new T.Mesh(own(new T.CylinderGeometry(5, 9, tall, 8)), trunk); t.position.set(X, foot + tall / 2, z); group.add(t); lifts.push([t, tall, i, side]);
        for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.28, c = new T.CatmullRomCurve3([new T.Vector3(0, 0, 0), new T.Vector3(Math.cos(a) * 42, 24, Math.sin(a) * 42), new T.Vector3(Math.cos(a) * 92, -26, Math.sin(a) * 92)]), f = new T.Mesh(own(new T.TubeGeometry(c, 10, 7, 4)), leaf); f.position.set(X, foot + tall, z); f.scale.y = .9; group.add(f); lifts.push([f, tall, i, side]); }
      }
      // Shop lamps along the pavement.
      if (i < 6) lights.push([side * (half - 6), foot + 118 * unit, z + 90, 120, p.lit[1]]);
    }
    // The road, with paving that runs to the horizon and a pool of light in front of the stall.
    const road = own(canvas(512, 1024, (g) => {
      const c = g.createLinearGradient(0, 0, 0, 1024); c.addColorStop(0, p.ground[1]); c.addColorStop(.45, p.ground[1]); c.addColorStop(1, p.ground[0]); g.fillStyle = c; g.fillRect(0, 0, 512, 1024);
      g.strokeStyle = "#ffffff12"; g.lineWidth = 2; for (let x = 0; x <= 512; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1024); g.stroke(); } for (let y = 0; y < 1024; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
      const l = g.createRadialGradient(256, 690, 0, 256, 690, 170); l.addColorStop(0, "#ffd98a66"); l.addColorStop(1, "#ffd98a00"); g.fillStyle = l; g.fillRect(0, 500, 512, 400);
    }));
    const wide = Math.max(V * 1.7, half * 5), ground = new T.Mesh(own(new T.PlaneGeometry(wide, 3800)), flat("#fff", { map: road })); ground.rotation.x = -Math.PI / 2; ground.position.set(0, foot, -550); group.add(ground); tinted.push([ground.material, 1, 0]);
    // The last of the sun, low at the end of the street.
    const sun = new T.Mesh(own(new T.PlaneGeometry(half * 9, half * 7)), flat(p.mood[1], { map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); sun.position.set(0, foot + 120, -2300); group.add(sun); now.sun = sun;

    // Something hangs across the street in every city.
    for (const [z, up, sag] of [[-250, 1.06, 62], [-520, 1.0, 74], [-900, .98, 80], [-1300, .98, 84]]) {
      if (z > -600 && p.strand !== "bulbs") continue; // Flags and flowers this close would sit right behind the headline.
      const n = Math.max(9, Math.round(half / 21)), y0 = foot + H * up + 128 * unit + 60, at = (k) => { const u = (k / n) * 2 - 1; return [u * half, y0 - sag * (1 - u * u), z]; };
      const wire = new T.Mesh(own(new T.TubeGeometry(new T.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, k) => new T.Vector3(...at(k)))), 40, 1.1, 4)), flat("#0f1236")); group.add(wire);
      if (p.strand === "marigold") {
        const m = new T.InstancedMesh(own(new T.SphereGeometry(7, 10, 8)), flat("#ff9d1f"), n * 5), M = new T.Matrix4(), C = new T.Color(); tinted.push([m.material, 1]); let q = 0;
        for (let k = 0; k < n; k++) for (let j = 0; j < 5; j++) { const [x, y] = at(k + .5); m.setColorAt(q, C.set(j % 2 ? "#ffc23d" : "#ff7a1a")); m.setMatrixAt(q++, M.makeTranslation(x, y - 5 - j * 11, z)); } group.add(m); strands.push(m);
      } else if (p.strand === "flags") {
        const shape = new T.Shape(); shape.moveTo(-11, 0); shape.lineTo(11, 0); shape.lineTo(11, -32); shape.lineTo(0, -21); shape.lineTo(-11, -32); const tones = ["#f4b223", "#e23d5b", "#3fb68b", "#4f7bff", "#fff6df"];
        const m = new T.InstancedMesh(own(new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })), flat("#fff"), n * 2), M = new T.Matrix4(), C = new T.Color(); tinted.push([m.material, 1]);
        for (let k = 0; k < n * 2; k++) { const [x, y] = at(k / 2 + .25); m.setColorAt(k, C.set(tones[k % 5])); m.setMatrixAt(k, M.makeTranslation(x, y, z)); } group.add(m); strands.push(m);
      }
      for (let k = p.strand === "bulbs" ? 0 : 1; k <= n; k += p.strand === "bulbs" ? 1 : 3) { const [x, y] = at(k); lights.push([x, y - 7, z, 54, p.lit[k % 3]]); }
    }
    // Every lamp is a soft point of light.
    for (const [px, px2] of [[0, 90], [90, 999]]) {
      const set = lights.filter((l) => l[3] >= px && l[3] < px2); if (!set.length) continue;
      const g = own(new T.BufferGeometry()), c = new T.Color(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(set.flatMap((l) => l.slice(0, 3))), 3)); g.setAttribute("color", new T.BufferAttribute(new Float32Array(set.flatMap((l) => { c.set(l[4]); return [c.r, c.g, c.b]; })), 3));
      const m = own(new T.PointsMaterial({ map: glow, size: px ? 190 : 58, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending })); m.userData.big = !!px; const o = new T.Points(g, m); o.frustumCulled = false; group.add(o); strands.push(o);
    }
  }
  const c = new T.Color(), goal = new T.Color(), red = new T.Color("#ff3a50"), night = new T.Color("#26305e"), clamp = (x) => Math.max(0, Math.min(1, x));
  const settle = (x) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
  /** `bad` turns the street red, `dark` puts it out and `joy` lights every lamp. Each one travels down the street. */
  function light(time, bad, dark, joy, tiltX, still) {
    clock = time; const want = (PLACES[city] ?? PLACES["New York"]).mood, pace = still ? 1 : .035;
    ["haze", "sun", "air"].forEach((k, i) => mood[k].lerp(goal.set(want[i]), pace));
    root.position.x = tiltX * -22;
    if (old && (still || time - old.end > .75)) { drop(old); old = null; }
    for (const set of [old, now]) if (set) {
      const out = set === old ? time - set.end : 0, age = still ? 9 : time - set.start;
      for (const l of set.lifts) { const [o, h, i, side] = l, y = (l.y ??= o.position.y), late = i * .075 + (side > 0 ? .05 : 0), up = set === old ? 1 - clamp((out - (7 - i) * .03) / .45) ** 3 : settle(clamp((age - .15 - late) / .85)); o.position.y = y - (1 - up) * (h + 60); }
      const lit = set === old ? clamp(1 - out / .3) : clamp((age - .7) / .7), flick = bad > .02 && !still ? 1 - bad * .35 * (Math.sin(time * 31) * Math.sin(time * 9) > .2 ? 1 : 0) : 1;
      for (const o of set.strands) if (o.isPoints) { const big = o.material.userData.big; o.material.opacity = Math.min(1, (big ? .5 : 1) * (1 - dark * .97) * flick * lit * (.94 + .06 * Math.sin(time * 1.7)) * (1 + joy)); o.material.size = (big ? 190 : 58) * (1 + joy * .55); o.material.color.set("#fff").lerp(red, bad * .85); } else o.scale.y = Math.max(.001, lit);
      for (const t of set.tinted) { const [m, k, far = .5] = t, paint = (t.paint ??= m.color.clone()), b = clamp(bad * 1.9 - far * .9), d = clamp(dark * 1.9 - (1 - far) * .9); m.color.copy(paint).multiplyScalar(k * (1 + joy * .55)).lerp(c.copy(paint).multiply(red), b * .8).lerp(c.copy(paint).multiply(night), d * .85); }
      if (set.sun) { set.sun.material.opacity = (.62 + joy * .38) * lit * (1 - dark * .9); set.sun.material.color.copy(mood.sun).lerp(red, bad); }
    }
  }
  return { group: root, build, light, mood };
}
