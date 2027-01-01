/**
 * The metal and glass of the two phones. The screens are ordinary page elements; the body around each one is drawn in 3D
 * from exactly where the reader's eye is, so its edges, keys and reflections line up with the tilted screen.
 */
import * as T from "./three.js";
import { studio } from "./models.js";

const PAD = 34, THICK = 34, EYE = 1900;
const rounded = (q, w, h, r) => { // Corners that ease in, the way a real phone's do.
  const n = 26, at = []; for (const [sx, sy, from] of [[1, -1, 0], [1, 1, 1], [-1, 1, 2], [-1, -1, 3]]) for (let i = 0; i <= n; i++) { const a = ((from % 2 ? i : n - i) / n) * Math.PI / 2, c = Math.cos(a) ** .84, s = Math.sin(a) ** .84, flip = from % 2; at.push([sx * (w / 2 - r + r * (flip ? c : c)), sy * (h / 2 - r + r * s)]); }
  at.forEach(([x, y], i) => (i ? q.lineTo(x, y) : q.moveTo(x, y))); q.closePath(); return q;
};

export function makePhones(phones, still) {
  let gl; try { gl = new T.WebGLRenderer({ alpha: true, antialias: true }); } catch { return null; }
  gl.setClearColor(0, 0); gl.toneMapping = T.NeutralToneMapping;
  const scene = new T.Scene(), body = new T.Group(), camera = new T.PerspectiveCamera(); scene.add(body); scene.environment = studio(gl, "#7f8ba0"); scene.environmentIntensity = 1.25;
  const lamp = new T.DirectionalLight("#ffffff", 1.2); lamp.position.set(-.5, 1, .8); scene.add(lamp);
  const steel = new T.MeshPhysicalMaterial({ color: "#e3e7ec", metalness: 1, roughness: .3, clearcoat: .3 }), polished = new T.MeshStandardMaterial({ color: "#eef1f5", metalness: 1, roughness: .1 }), glass = new T.MeshPhysicalMaterial({ color: "#010204", roughness: .12, envMapIntensity: .07 }), seam = new T.MeshStandardMaterial({ color: "#8c929c", roughness: .7 }), gap = new T.MeshStandardMaterial({ color: "#15181d", roughness: .8 });
  let made = "";
  function build(w, h) {
    const key = `${w}x${h}`; if (key === made) return; made = key; body.traverse((o) => o.geometry?.dispose()); body.clear();
    const put = (geo, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); body.add(o); return o; }, slab = (dw, r, depth, bevel, size, z, m) => put(new T.ExtrudeGeometry(rounded(new T.Shape(), w + dw, h + dw, r), { depth, bevelThickness: bevel, bevelSize: size, bevelOffset: -size, bevelSegments: 10 }), m, 0, 0, z);
    slab(11, 61, THICK - 14, 7, 5.5, -THICK + 5, steel);        // the titanium band, soft on both edges
    slab(3.4, 57, 1.5, 1.2, 1, -2.8, polished);                 // the bright line where metal meets glass
    slab(0, 56, .6, 1.4, 1.6, -1.4, glass);                  // the front glass
    // Antenna lines, cut through the band.
    for (const s of [-1, 1]) for (const y of [h / 2 - 78, -h / 2 + 78]) put(new T.BoxGeometry(1.2, 5, THICK - 13), seam, s * (w / 2 + 5.2), y, -THICK / 2 - .5);
    for (const s of [-1, 1]) for (const x of [w / 2 - 78]) put(new T.BoxGeometry(5, 1.2, THICK - 13), seam, s * x, s * (h / 2 + 5.2), -THICK / 2 - .5);
    const button = (side, top, long, m = steel) => { const y = h / 2 - h * top - long / 2, x = side * (w / 2 + 5.4); const cut = put(new T.CapsuleGeometry(5.6, long - 8, 6, 18), gap, x - side * .9, y, -THICK / 2 - 1); cut.scale.x = .42; const b = put(new T.CapsuleGeometry(4.8, long - 9, 8, 20), m, x + side * .7, y, -THICK / 2 - 1); b.scale.x = .62; };
    button(-1, .165, 30); button(-1, .235, 54); button(-1, .325, 54); button(1, .27, 88); button(1, .56, 62, polished);
  }
  const list = [...phones].map((node) => { const c = document.createElement("canvas"); c.className = "body"; c.setAttribute("aria-hidden", "true"); node.prepend(c); node.classList.add("real"); return { node, c, g: c.getContext("2d") }; });
  let tilt = 0, goal = 0, nod = 0, nodGoal = 0, sweep = still ? 0 : 1;
  /** Reading the layout is slow, so it happens only when a size changes, never while the light is moving. */
  function place() {
    const k = Math.min(devicePixelRatio || 1, 2);
    for (const one of list) {
      const { node } = one;
      const w = node.offsetWidth, h = node.offsetHeight; if (!w || !h) { one.spot = null; continue; }
      const CW = w + PAD * 2, CH = h + PAD * 2, big = k * (parseFloat(getComputedStyle(node).zoom) || 1), pw = Math.round(CW * big), ph = Math.round(CH * big);
      // Where the reader's eye is, measured from this phone's own tilted face.
      const turn = (parseFloat(getComputedStyle(node).getPropertyValue("--turn")) || 0) * Math.PI / 180, room = node.parentElement, z = parseFloat(getComputedStyle(node).zoom) || 1, dx = (room.clientWidth / 2) / z - (node.offsetLeft - (node.offsetParent === room ? 0 : room.offsetLeft) + w / 2), dy = -((room.clientHeight / 2) / z - (node.offsetTop - (node.offsetParent === room ? 0 : room.offsetTop) + h / 2)), far = EYE / z, flat = turn === 0;
      const ex = flat ? 0 : dx * Math.cos(turn) - far * Math.sin(turn), ez = flat ? far : dx * Math.sin(turn) + far * Math.cos(turn), ey = flat ? 0 : dy, near = 200, s = near / ez; one.spot = { w, h, CW, CH, pw, ph, turn, ex, ey, ez, near, s };
    }
  }
  function draw() {
    for (const { c, g, spot } of list) {
      if (!spot) continue; const { w, h, CW, CH, pw, ph, turn, ex, ey, ez, near, s } = spot; build(w, h); if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
      camera.position.set(ex, ey, ez); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(); camera.projectionMatrix.makePerspective((-CW / 2 - ex) * s, (CW / 2 - ex) * s, (CH / 2 - ey) * s, (-CH / 2 - ey) * s, near, 6000); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      scene.environmentRotation.set(nod * .5, turn * 1.4 + tilt * .9 + sweep * 2.4, 0);
      gl.setPixelRatio(1); gl.setSize(pw, ph, false); gl.render(scene, camera); g.clearRect(0, 0, pw, ph); g.drawImage(gl.domElement, 0, 0);
    }
  }
  let busy = 0, last = 0;
  const wake = () => { if (lazy) draw(); else if (!busy) { last = performance.now(); busy = requestAnimationFrame(run); } };
  // A device that cannot keep up gets still metal: one good picture, and no more work.
  let late = 0, lazy = false, born = performance.now();
  function run(t) { if (t - last < 24) { busy = requestAnimationFrame(run); return; } const raw = (t - last) / 1000, dt = Math.min(.2, raw); last = t; late = raw > .09 && t - born > 5000 ? late + 1 : 0; if (late > 5) { lazy = true; sweep = tilt = nod = goal = nodGoal = busy = 0; draw(); return; } tilt += (goal - tilt) * Math.min(1, dt * 5); nod += (nodGoal - nod) * Math.min(1, dt * 5); sweep *= Math.exp(-dt * 1.3); if (sweep < .004) sweep = 0; draw(); busy = sweep || Math.abs(goal - tilt) > .004 || Math.abs(nodGoal - nod) > .004 ? requestAnimationFrame(run) : 0; }
  const moved = () => { place(); if (still) draw(); else wake(); }, size = new ResizeObserver(moved); phones.forEach((p) => size.observe(p)); addEventListener("resize", moved);
  if (!still) { if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { if (lazy || scrollY > innerHeight) return; goal = (e.clientX / innerWidth) * 2 - 1; nodGoal = (e.clientY / innerHeight) * 2 - 1; wake(); }, { passive: true }); else addEventListener("scroll", () => { if (lazy) return; goal = Math.min(3, scrollY / innerHeight) * .8; wake(); }, { passive: true }); }
  place(); draw();
  return { /** Let the light run round the metal once. */ shine() { if (!still && !lazy) { sweep = 1; wake(); } } };
}
