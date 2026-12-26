/** The five things the shop sells, as solid 3D models about 110 units tall. Shapes and textures were made for this project. */
import * as T from "./three.js";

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
    c.fillStyle = "#2a3a9c"; c.fillRect(0, 0, 120, 120); c.strokeStyle = "#d6dffc"; c.lineWidth = 1.5;
    for (const [x, y] of [[44, 44], [60, 58], [76, 44], [44, 74], [76, 74], [60, 90], [21, 41], [99, 41], [60, 32]]) for (const [r, dash] of [[2.2, []], [6, [2, 2]], [9.6, []]]) { c.setLineDash(dash); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
  });
  g.add(solid(puff(outline([[43, 14], [18, 26], [6, 52], [23, 61], [30, 50], [30, 106], [90, 106], [90, 50], [97, 61], [114, 52], [102, 26], [77, 14]], [[74, 25], [46, 25], [43, 14]]), 12, 7), paint("#fff", { map })));
  g.add(tube([[43, 15, 4], [50, 21, 9], [60, 23, 10], [70, 21, 9], [77, 15, 4]], 2.6, paint("#141b4d")));
  const hem = solid(new T.BoxGeometry(58, 5, 22), paint("#141b4d")); hem.position.y = -43; g.add(hem);
  return g;
}
function kaftan() {
  const g = new T.Group(), gold = paint("#c9973a", { roughness: .4, metalness: .35 });
  g.add(solid(puff(outline([[47, 8], [24, 20], [10, 66], [24, 71], [33, 52], [27, 112], [93, 112], [87, 52], [96, 71], [110, 66], [96, 20], [73, 8]], [[71, 18], [49, 18], [47, 8]]), 12, 7), paint("#fbf1dd")));
  g.add(tube([[47, 9, 4], [53, 15, 9], [60, 17, 10], [67, 15, 9], [73, 9, 4]], 2.4, gold));
  const placket = solid(new T.BoxGeometry(9, 36, 3), paint("#e7d2a6")); placket.position.set(0, 25, 13); g.add(placket);
  for (const y of [38, 27, 16]) { const b = solid(new T.SphereGeometry(2, 14, 10), gold); b.position.set(0, y, 15.5); g.add(b); }
  return g;
}
function slides() {
  const g = new T.Group(), sole = new T.Shape();
  sole.moveTo(0, 46); sole.bezierCurveTo(14, 46, 18, 30, 16, 8); sole.bezierCurveTo(15, -6, 18, -18, 17, -30); sole.bezierCurveTo(16, -41, 10, -46, 1, -46); sole.bezierCurveTo(-8, -46, -15, -41, -16, -30); sole.bezierCurveTo(-17, -18, -15, -6, -16, 8); sole.bezierCurveTo(-18, 30, -14, 46, 0, 46);
  for (const side of [-1, 1]) {
    const f = new T.Group();
    f.add(solid(puff(sole, 5, 2.5), paint("#6b3517")));
    const inner = solid(puff(sole, 1, 1), paint("#c98a4b")); inner.scale.set(.84, .9, 1); inner.position.z = 5; f.add(inner);
    const strap = solid(new T.CylinderGeometry(18, 17, 27, 26, 1, true, -Math.PI / 2, Math.PI), paint("#4a210c", { side: T.DoubleSide, roughness: .55 })); strap.scale.z = .95; strap.position.set(0, 14, 2); f.add(strap);
    for (const y of [2.5, 25.5]) { const seam = solid(new T.TorusGeometry(17.8, .8, 6, 26, Math.PI), paint("#e0a766")); seam.rotation.x = Math.PI / 2; seam.scale.y = .95; seam.position.set(0, y, 2); f.add(seam); }
    f.position.x = side * 22; f.scale.x = side; f.rotation.z = -side * .06; g.add(f);
  }
  g.rotation.x = -.62; const wrap = new T.Group(); wrap.add(g); return wrap;
}
function tote() {
  const g = new T.Group();
  const map = printed(512, (c) => {
    c.fillStyle = "#c42a3b"; c.fillRect(0, 0, 120, 120);
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) { const x = i * 24 + (j % 2 ? 12 : 0), y = j * 24 + 12; c.fillStyle = "#f4b223"; c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 8, y); c.lineTo(x, y + 11); c.lineTo(x - 8, y); c.fill(); c.fillStyle = "#1e2a78"; c.beginPath(); c.arc(x, y, 3.4, 0, 7); c.fill(); }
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
  const beads = new T.InstancedMesh(new T.SphereGeometry(5, 18, 14), paint("#e2542f", { roughness: .3 }), spots.length); beads.castShadow = true;
  spots.forEach((p, i) => beads.setMatrixAt(i, m.makeTranslation(...p))); g.add(beads);
  const gold = paint("#f0ae22", { roughness: .28, metalness: .45 }), ring = solid(new T.TorusGeometry(8, 2.6, 12, 30), gold), drop = solid(new T.SphereGeometry(4, 16, 12), gold);
  ring.position.set(0, -44, 16); drop.position.set(0, -44, 16); g.add(ring, drop);
  return g;
}
export function parcel() {
  const g = new T.Group(), card = paint("#c8935a", { roughness: .95 }), tape = paint("#e9c794", { roughness: .5 });
  g.add(solid(new T.BoxGeometry(120, 84, 84), card));
  const over = solid(new T.BoxGeometry(18, 85, 85), tape); g.add(over);
  const map = printed(256, (c) => {
    c.fillStyle = "#fffaf0"; c.fillRect(0, 0, 64, 64); c.fillStyle = "#1e2a78"; c.beginPath(); c.moveTo(7, 9); c.lineTo(57, 9); c.lineTo(57, 51); for (let i = 0; i < 4; i++) c.arc(50.75 - i * 12.5, 51, 6.25, 0, Math.PI); c.fill();
    c.strokeStyle = "#f4b223"; c.lineWidth = 10; c.beginPath(); c.moveTo(15, 31); c.lineTo(27.5, 43.5); c.lineTo(52, 8); c.stroke(); c.fillStyle = "#12184a"; c.beginPath(); c.roundRect(1, 4, 62, 9, 4.5); c.fill();
  }, 64); map.repeat.set(1, 1); map.offset.set(0, 0);
  const label = new T.Mesh(new T.PlaneGeometry(34, 34), paint("#fff", { map })); label.position.set(34, 12, 42.6); g.add(label);
  return g;
}
export const MODELS = { "ADI-01": shirt, "KAF-01": kaftan, "SLD-01": slides, "TOT-01": tote, "BED-01": necklace };
