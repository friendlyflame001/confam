/** Everything the shop sells, as solid 3D models about 110 units tall. Shapes and textures were made for this project. */
import * as T from "./three.js";
import { CLOTHS } from "./patterns.js";

const paint = (color, more) => new T.MeshStandardMaterial({ color, roughness: .82, ...more });
const solid = (geo, mat) => { const m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; };
/** Points are in a 120-unit box with y pointing down, like the page's icons. */
function outline(points, neck) {
  const s = new T.Shape(), at = ([x, y]) => [x - 60, 60 - y];
  s.moveTo(...at(points[0])); for (const p of points.slice(1)) s.lineTo(...at(p));
  if (neck) s.bezierCurveTo(...neck.flatMap(at));
  return s;
}
const puff = (shape, depth, bevel) => { const g = new T.ExtrudeGeometry(shape, { depth, bevelThickness: bevel, bevelSize: bevel * .7, bevelOffset: -bevel * .7, bevelSegments: 5, curveSegments: 18 }); g.translate(0, 0, -depth / 2); return g; };
/** A texture laid over the 120-unit box. */
export function printed(size, draw, w = 120, h = w) {
  const c = document.createElement("canvas"); c.width = size; c.height = (size * h) / w;
  const g = c.getContext("2d"); g.scale(size / w, size / w); draw(g);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / w, 1 / h); t.offset.set(.5, .5); t.anisotropy = 4;
  return t;
}
const tube = (points, r, mat) => solid(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x - 60, 60 - y, z))), 24, r, 10), mat);

function shirt() {
  const g = new T.Group();
  const map = printed(512, (c) => {
    c.fillStyle = "#2256a4"; c.fillRect(0, 0, 120, 120); c.strokeStyle = "#dae6f8"; c.lineWidth = 1.5;
    for (const [x, y] of [[44, 44], [60, 58], [76, 44], [44, 74], [76, 74], [60, 90], [21, 41], [99, 41], [60, 32]]) for (const [r, dash] of [[2.2, []], [6, [2, 2]], [9.6, []]]) { c.setLineDash(dash); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
  });
  g.add(solid(puff(outline([[43, 14], [18, 26], [6, 52], [23, 61], [30, 50], [30, 106], [90, 106], [90, 50], [97, 61], [114, 52], [102, 26], [77, 14]], [[74, 25], [46, 25], [43, 14]]), 12, 7), paint("#fff", { map })));
  g.add(tube([[43, 15, 4], [50, 21, 9], [60, 23, 10], [70, 21, 9], [77, 15, 4]], 2.6, paint("#142b4d")));
  const hem = solid(new T.BoxGeometry(58, 5, 22), paint("#142b4d")); hem.position.y = -43; g.add(hem);
  return g;
}
function kaftan() {
  const g = new T.Group(), gold = paint("#5779ac", { roughness: .4, metalness: .35 });
  g.add(solid(puff(outline([[47, 8], [24, 20], [10, 66], [24, 71], [33, 52], [27, 112], [93, 112], [87, 52], [96, 71], [110, 66], [96, 20], [73, 8]], [[71, 18], [49, 18], [47, 8]]), 12, 7), paint("#e2eaf6")));
  g.add(tube([[47, 9, 4], [53, 15, 9], [60, 17, 10], [67, 15, 9], [73, 9, 4]], 2.4, gold));
  const placket = solid(new T.BoxGeometry(9, 36, 3), paint("#a7c0e6")); placket.position.set(0, 25, 13); g.add(placket);
  for (const y of [38, 27, 16]) { const b = solid(new T.SphereGeometry(2, 14, 10), gold); b.position.set(0, y, 15.5); g.add(b); }
  return g;
}
function slides() {
  const g = new T.Group(), sole = new T.Shape();
  sole.moveTo(0, 46); sole.bezierCurveTo(14, 46, 18, 30, 16, 8); sole.bezierCurveTo(15, -6, 18, -18, 17, -30); sole.bezierCurveTo(16, -41, 10, -46, 1, -46); sole.bezierCurveTo(-8, -46, -15, -41, -16, -30); sole.bezierCurveTo(-17, -18, -15, -6, -16, 8); sole.bezierCurveTo(-18, 30, -14, 46, 0, 46);
  for (const side of [-1, 1]) {
    const f = new T.Group();
    f.add(solid(puff(sole, 5, 2.5), paint("#6d1626")));
    const inner = solid(puff(sole, 1, 1), paint("#a83446")); inner.scale.set(.84, .9, 1); inner.position.z = 5; f.add(inner);
    const strap = solid(new T.CylinderGeometry(18, 17, 27, 26, 1, true, -Math.PI / 2, Math.PI), paint("#2c0a12", { side: T.DoubleSide, roughness: .55 })); strap.scale.z = .95; strap.position.set(0, 14, 2); f.add(strap);
    for (const y of [2.5, 25.5]) { const seam = solid(new T.TorusGeometry(17.8, .8, 6, 26, Math.PI), paint("#e9b8c0")); seam.rotation.x = Math.PI / 2; seam.scale.y = .95; seam.position.set(0, y, 2); f.add(seam); }
    f.position.x = side * 22; f.scale.x = side; f.rotation.z = -side * .06; g.add(f);
  }
  g.rotation.x = -.62; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function tote() {
  const g = new T.Group();
  const map = printed(512, (c) => {
    c.fillStyle = "#c42a3b"; c.fillRect(0, 0, 120, 120);
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) { const x = i * 24 + (j % 2 ? 12 : 0), y = j * 24 + 12; c.fillStyle = "#6193df"; c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 8, y); c.lineTo(x, y + 11); c.lineTo(x - 8, y); c.fill(); c.fillStyle = "#19417d"; c.beginPath(); c.arc(x, y, 3.4, 0, 7); c.fill(); }
  });
  g.add(solid(puff(outline([[20, 42], [100, 42], [106, 108], [14, 108]]), 24, 5), paint("#fff", { map })));
  const strap = paint("#5a1226");
  for (const z of [-11, 11]) g.add(tube([[38, 48, z * 1.2], [40, 26, z], [48, 12, z], [60, 8, z], [72, 12, z], [80, 26, z], [82, 48, z * 1.2]], 2.8, strap));
  const rim = solid(new T.BoxGeometry(82, 5, 36), strap); rim.position.y = 17; g.add(rim);
  return g;
}
function necklace() {
  const g = new T.Group(), spots = [], m = new T.Matrix4();
  for (const row of [0, 1]) for (let i = 0; i <= 24; i++) { const a = Math.PI * (.02 + (.96 * i) / 24), R = 48 - row * 13; spots.push([-Math.cos(a) * R, 36 - Math.sin(a) * (R + 22), Math.sin(a) * 14 + row * 3]); }
  const beads = new T.InstancedMesh(new T.SphereGeometry(5, 18, 14), paint("#d3203c", { roughness: .3 }), spots.length); beads.castShadow = true;
  spots.forEach((p, i) => beads.setMatrixAt(i, m.makeTranslation(...p))); g.add(beads);
  const gold = paint("#eef1f6", { roughness: .22, metalness: .5 }), ring = solid(new T.TorusGeometry(8, 2.6, 12, 30), gold), drop = solid(new T.SphereGeometry(4, 16, 12), gold);
  ring.position.set(0, -44, 16); drop.position.set(0, -44, 16); g.add(ring, drop);
  return g;
}
export function parcel() {
  const g = new T.Group(), card = paint("#f1f3f6", { roughness: .9 }), tape = paint("#e01235", { roughness: .5 });
  g.add(solid(new T.BoxGeometry(120, 84, 84), card));
  const over = solid(new T.BoxGeometry(18, 85, 85), tape); g.add(over);
  const map = printed(256, (c) => {
    c.fillStyle = "#f3f7fc"; c.fillRect(0, 0, 64, 64); c.fillStyle = "#19417d"; c.beginPath(); c.moveTo(7, 9); c.lineTo(57, 9); c.lineTo(57, 51); for (let i = 0; i < 4; i++) c.arc(50.75 - i * 12.5, 51, 6.25, 0, Math.PI); c.fill();
    c.strokeStyle = "#6193df"; c.lineWidth = 10; c.beginPath(); c.moveTo(15, 31); c.lineTo(27.5, 43.5); c.lineTo(52, 8); c.stroke(); c.fillStyle = "#12284a"; c.beginPath(); c.roundRect(1, 4, 62, 9, 4.5); c.fill();
  }, 64); map.repeat.set(1, 1); map.offset.set(0, 0);
  const label = new T.Mesh(new T.PlaneGeometry(34, 34), paint("#fff", { map })); label.position.set(34, 12, 42.6); g.add(label);
  return g;
}
const shiny = (color, more) => new T.MeshPhysicalMaterial({ color, roughness: .18, clearcoat: 1, clearcoatRoughness: .08, ...more });
const turned = (points, mat, seg = 56) => solid(new T.LatheGeometry(points.map((p) => new T.Vector2(...p)), seg), mat);
function cap() {
  const g = new T.Group(), dome = solid(new T.SphereGeometry(39, 48, 28, 0, Math.PI * 2, 0, Math.PI / 2), paint("#2a5db2", { side: T.DoubleSide })), dark = paint("#163766"); dome.scale.set(1, 1.08, 1.12); g.add(dome);
  for (let i = 0; i < 3; i++) { const seam = solid(new T.TorusGeometry(39.3, .7, 6, 60, Math.PI), paint("#cfe0fa")); seam.rotation.y = (i * Math.PI) / 3; seam.scale.y = 1.08; g.add(seam); }
  const s = new T.Shape(); s.moveTo(-37, 0); s.bezierCurveTo(-46, 34, -28, 50, 0, 50); s.bezierCurveTo(28, 50, 46, 34, 37, 0); s.bezierCurveTo(20, 16, -20, 16, -37, 0);
  const brim = solid(new T.ExtrudeGeometry(s, { depth: 3, bevelThickness: 1.5, bevelSize: 1.5, bevelSegments: 4, curveSegments: 30 }), dark); brim.rotation.x = Math.PI / 2 + .2; brim.position.set(0, 3, 21); g.add(brim);
  const button = solid(new T.SphereGeometry(4, 16, 12), dark); button.position.y = 43; g.add(button); g.position.y = -12; g.rotation.set(.16, -.5, 0); const wrap = new T.Group(); wrap.add(g); return wrap;
}
function mug() {
  const g = new T.Group(), white = shiny("#f6f8fc"); g.add(turned([[0, -40], [27, -40], [32, -36], [35, 38], [36, 40], [34, 41], [31.5, 38], [29, -34], [0, -35]], white));
  const rim = solid(new T.TorusGeometry(35, 1.9, 12, 64), shiny("#1c4fb8")); rim.rotation.x = Math.PI / 2; rim.position.y = 40; g.add(rim);
  const band = solid(new T.CylinderGeometry(34.2, 33.7, 12, 56, 1, true), shiny("#d3203c")); band.position.y = -10; g.add(band);
  g.add(tube([[93, 38, 0], [112, 38, 0], [119, 58, 0], [111, 79, 0], [92, 82, 0]], 4.6, white)); g.position.x = -9; g.rotation.x = .2; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function sunglasses() {
  const g = new T.Group(), red = shiny("#c4142f"), glass = shiny("#0c1830", { roughness: .04, metalness: .6 });
  for (const s of [-1, 1]) {
    const r = new T.Shape(), hole = new T.Shape(), lens = (q, k) => { q.moveTo(-24 * k, 15 * k); q.bezierCurveTo(-10 * k, 20 * k, 14 * k, 20 * k, 24 * k, 14 * k); q.bezierCurveTo(27 * k, -8 * k, 16 * k, -21 * k, 0, -21 * k); q.bezierCurveTo(-18 * k, -21 * k, -27 * k, -6 * k, -24 * k, 15 * k); }; lens(r, 1.16); lens(hole, .93); r.holes.push(hole);
    const rim = solid(new T.ExtrudeGeometry(r, { depth: 4, bevelThickness: 2, bevelSize: 1.6, bevelSegments: 5, curveSegments: 26 }), red), pane = solid(new T.ExtrudeGeometry(hole, { depth: 1.4, bevelEnabled: false, curveSegments: 26 }), glass); pane.position.z = 2;
    const eye = new T.Group(); eye.add(rim, pane); eye.scale.x = s; eye.position.x = s * 31; eye.rotation.y = s * .1; g.add(eye);
    g.add(tube([[60 + s * 57, 47, 2], [60 + s * 60, 47, -20], [60 + s * 58, 49, -52], [60 + s * 55, 62, -70]], 2.4, red));
  }
  g.add(tube([[52, 53, 4], [60, 49, 6], [68, 53, 4]], 3, red)); g.rotation.x = .2; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function cushion(city) {
  const n = 40, size = 47, geo = new T.PlaneGeometry(1, 1, n, n), at = geo.attributes.position, g = new T.Group();
  for (let i = 0; i < at.count; i++) { const u = at.getX(i) * 2, v = at.getY(i) * 2, pinch = 1 - .09 * (1 - Math.abs(u * v)) * (Math.abs(u) ** 6 + Math.abs(v) ** 6); at.setXYZ(i, u * size * pinch, v * size * pinch, 21 * ((1 - u ** 4) * (1 - v ** 4)) ** .55); } geo.computeVertexNormals();
  const t = new T.CanvasTexture((CLOTHS[city] ?? CLOTHS["New York"])()); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const m = paint("#fff", { map: t }), front = solid(geo, m), back = solid(geo, m); back.rotation.y = Math.PI; g.add(front, back);
  const edge = []; for (let i = 0; i < 80; i++) { const a = (i / 80) * 4, k = a | 0, f = (a - k) * 2 - 1, [u, v] = [[f, -1], [1, f], [-f, 1], [-1, -f]][k], p = 1 - .09 * (1 - Math.abs(u * v)) * (Math.abs(u) ** 6 + Math.abs(v) ** 6); edge.push(new T.Vector3(u * size * p, v * size * p, 0)); }
  g.add(solid(new T.TubeGeometry(new T.CatmullRomCurve3(edge, true), 160, 1.7, 8, true), paint("#b3122c"))); g.rotation.z = .12; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function vase() {
  const g = new T.Group(), body = [[0, -52], [20, -52], [31, -42], [36, -24], [32, -4], [20, 14], [12, 28], [11, 38], [17, 51], [15, 52], [9, 38], [9, 28]], curve = new T.CatmullRomCurve3(body.map(([x, y]) => new T.Vector3(x, y, 0)), false, "catmullrom", .35).getPoints(70).map((p) => [Math.max(0, p.x), p.y]);
  g.add(turned(curve, shiny("#1a4bb4", { side: T.DoubleSide }), 72)); for (const [y, r] of [[-22, 36.2], [-29, 35.8]]) { const b = solid(new T.TorusGeometry(r, 1.3, 10, 72), shiny("#f1f5fb")); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); } g.rotation.x = .12; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function notebook() {
  const g = new T.Group(), map = printed(512, (c) => { c.fillStyle = "#b3122c"; c.fillRect(0, 0, 120, 120); c.strokeStyle = "#f6cdd4"; c.lineWidth = 1.2; for (let j = 0; j < 7; j++) for (let i = 0; i < 6; i++) for (const r of [2, 5, 8]) { c.beginPath(); c.arc(i * 24 + (j % 2 ? 12 : 0), j * 21, r, 0, 7); c.stroke(); } });
  const round = (w, h, r) => { const s = new T.Shape(); s.moveTo(-w, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w, h); return s; }, cover = paint("#fff", { map });
  for (const z of [-9, 7]) { const c = solid(new T.ExtrudeGeometry(round(36, 49, 7), { depth: 1.5, bevelThickness: .8, bevelSize: .8, bevelSegments: 3 }), cover); c.position.z = z; g.add(c); }
  const pages = solid(new T.BoxGeometry(70, 93, 13), paint("#eef2f8")); pages.position.set(-1, 0, 0); g.add(pages); const spine = solid(new T.BoxGeometry(5, 99.500, 19), paint("#6d0c1e")); spine.position.x = -36; g.add(spine);
  const strap = solid(new T.BoxGeometry(4, 100.500, 20.500), paint("#f4f7fb")); strap.position.x = 25; g.add(strap); g.rotation.set(-.05, .45, .06); const wrap = new T.Group(); wrap.add(g); return wrap;
}
function bangles() {
  const g = new T.Group(); [["#f3f6fa", -15], ["#2f74ee", 0], ["#f3f6fa", 15]].forEach(([c, y], i) => { const r = solid(new T.TorusGeometry(36, i === 1 ? 4.6 : 3.600, 20, 84), i === 1 ? shiny(c) : new T.MeshStandardMaterial({ color: c, metalness: 1, roughness: .16 })); r.rotation.set(Math.PI / 2 - .5 + i * .07, i * .12 - .1, 0); r.position.y = y; g.add(r); }); return g;
}
/** A photographer's studio in miniature: soft lights in a dark room, for metal and gloss to reflect. */
export function studio(gl, walls = "#1d2636") {
  const room = new T.Scene(), panel = (w, h, x, y, z, power, color = "#ffffff") => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  room.add(new T.Mesh(new T.SphereGeometry(20, 32, 16), new T.MeshBasicMaterial({ color: walls, side: T.BackSide })));
  panel(9, 6, 0, 9, 3, 6); panel(2.4, 11, -9, 1, 5, 9); panel(2, 10, 9, 0, 4, 7); panel(7, 4, 3, 3, 11, 2.2); panel(14, 5, 0, -9, 1, 1.1, "#4c93ff"); panel(6, 6, -3, 2, -10, 1.6, "#a9ccff");
  const maker = new T.PMREMGenerator(gl), map = maker.fromScene(room, .035).texture; maker.dispose(); return map;
}
export const MODELS = { "CAP-01": cap, "MUG-01": mug, "SUN-01": sunglasses, "CUS-01": cushion, "VAS-01": vase, "BOK-01": notebook, "BAN-01": bangles, "ADI-01": shirt, "KAF-01": kaftan, "SLD-01": slides, "TOT-01": tote, "BED-01": necklace };
