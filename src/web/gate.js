/**
 * The gate, as a place. Agents put requests on a moving belt; the ring opens only for money the bank has confirmed.
 * Scrolling flies the camera along the belt, through the ring and out to the courier's ship. Real events from the visitor's shop go to the front of the queue.
 */
import * as T from "./three.js";
import { parcel, studio } from "./models.js";
import { CLOTHS } from "./patterns.js";
import { canvas as drawn, makePlanet, pacer, prepare, gloss } from "./space.js";

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = (t) => t * t * (3 - 2 * t);
const FONT = "'Dela Gothic One', sans-serif", BELT = 92, SPEED = 250;
const CREW = [["order", "Order"], ["payment", "Payment"], ["delivery", "Delivery"], ["dispute", "Dispute"]];
const DYES = ["#0057d9", "#e01235", "#6f8299", "#0c1a33"];
/** What the ambient belt acts out: three requests with no money behind them, then one that is paid. */
const ACTS = [["Fake receipt", 1], ["Refund me", 3], ["Paid order", 1, true], ["Boss said yes", 0], ["New address", 2], ["Paid order", 1, true], ["Half paid", 1], ["Price: 0", 0], ["Paid order", 1, true]];
/** Where the camera is, and what it looks at, at each point of the scroll. The fourth stop is inside the ring. */
const PATH = [[0, [-960, 430, 880], [-650, 215, -60]], [.26, [-820, 350, 720], [-380, 265, -30]], [.5, [-560, 350, 380], [-10, 300, 0]], [.66, [-250, 292, 60], [200, 226, 0]], [.76, [30, 262, 6], [520, 200, -60]], [1, [500, 330, 830], [830, 225, -110]]];
const RING = 218;

export function makeGate(view, still) {
  let gl; try { gl = new T.WebGLRenderer({ canvas: view, alpha: true, antialias: true }); } catch { return null; }
  gl.setClearColor(0, 0); gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(38, 1, 8, 16000);
  const mat = (color, more) => new T.MeshStandardMaterial({ color, roughness: .75, ...more });
  const add = (geo, m, x = 0, y = 0, z = 0, to = scene) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const box = (w, h, d) => new T.BoxGeometry(w, h, d);
  const gold = mat("#f4f7fb", { roughness: .28, metalness: .25 }), steel = mat("#aab8c8", { roughness: .3, metalness: .6 }), coinMat = mat("#dff0ff", { roughness: .2, metalness: .5 }), red = mat("#e01235", { roughness: .4 }), ink = mat("#0c1a33", { roughness: .45, metalness: .2 }), night = mat("#0a1428"), cream = mat("#f6f9fd");

  /* ---- light ---- */
  gl.toneMapping = T.NeutralToneMapping; scene.environment = studio(gl, "#33486b"); scene.environmentIntensity = .7;
  const sky = new T.HemisphereLight("#f2f8ff", "#5b7f9e", .75), sun = new T.DirectionalLight("#ffffff", 3), lamp = new T.PointLight("#f4fbff", 90, 1000, 1.05), after = new T.PointLight("#f4fbff", 60, 900, 1.05);
  sun.position.set(-500, 900, 800); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.001; sun.shadow.normalBias = 2; Object.assign(sun.shadow.camera, { left: -1100, right: 1100, top: 700, bottom: -400, near: 100, far: 2600 });
  lamp.position.set(-120, 330, 190); after.position.set(420, 330, 170); scene.add(sky, sun, lamp, after);

  /* ---- words on things ---- */
  const labels = [];
  const label = (w, h, paint) => { const t = drawn(w * 2, h * 2, () => {}), go = () => { const g = t.image.getContext("2d"); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h); paint(g, w, h); t.needsUpdate = true; }; go(); labels.push(go); return t; };
  const word = (g, text, w, h, colour, size) => { g.fillStyle = colour; g.textAlign = "center"; g.textBaseline = "middle"; do { g.font = `400 ${size}px ${FONT}`; size -= 2; } while (g.measureText(text).width > w - 26 && size > 10); g.fillText(text, w / 2, h / 2 + 2); };
  const board = (text, w, h, back, front) => [night, night, night, night, new T.MeshStandardMaterial({ roughness: .7, map: label(w, h, (g) => { g.fillStyle = back; g.fillRect(0, 0, w, h); g.strokeStyle = front; g.globalAlpha = .6; g.setLineDash([5, 4]); g.lineWidth = 1.6; g.strokeRect(6, 6, w - 12, h - 12); g.globalAlpha = 1; word(g, text, w, h, front, h * .56); }) }), night];
  document.fonts?.load?.(`40px ${FONT}`).then(() => { labels.forEach((go) => go()); paint(); }).catch(() => {});

  /* ---- the Earth below ---- */
  const planet = makePlanet(); planet.group.scale.setScalar(3000); planet.group.position.set(500, -3080, -2900); planet.lights.material.uniforms.unit.value = 7 * Math.min(devicePixelRatio || 1, 2); scene.add(planet.group);
  let worn = "";
  function dress(city) {
    if (city === worn) return; worn = city; planet.face(city, new T.Vector3(-.2, .82, .53).normalize());
    cloth.map?.dispose(); const t = new T.CanvasTexture((CLOTHS[city] ?? CLOTHS["New York"])()); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; cloth.map = t; cloth.needsUpdate = true; paint();
  }

  /* ---- the belt, covered in the city's cloth ---- */
  const cloth = mat("#ffffff", { roughness: .9 }), LONG = 2300, top = new T.Mesh(new T.PlaneGeometry(LONG, 150), cloth); top.rotation.x = -Math.PI / 2; top.position.set(20, BELT, 0); top.receiveShadow = true; scene.add(top);
  { const uv = top.geometry.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * LONG / 300, uv.getY(k) * .5); }
  add(box(LONG, 26, 146), ink, 20, BELT - 14); for (const z of [-79, 79]) add(box(LONG + 10, 16, 10), gold, 20, BELT + 1, z);
  const wheels = []; for (let x = -1080; x <= 1120; x += 110) wheels.push(add(new T.CylinderGeometry(13, 13, 158, 14).rotateX(Math.PI / 2), gold, x, BELT - 36));
  // Engines under the belt and the stalls.
  const flames = [], flameMat = [new T.MeshBasicMaterial({ color: "#2f7dff", transparent: true, opacity: .55, depthWrite: false, blending: T.AdditiveBlending }), new T.MeshBasicMaterial({ color: "#e4f1ff", transparent: true, opacity: .85, depthWrite: false, blending: T.AdditiveBlending })];
  const jet = (x, y, z, s, to = scene) => { add(new T.CylinderGeometry(15 * s, 22 * s, 24 * s, 20), steel, x, y, z, to); for (const [i, r, l] of [[0, 15, 100], [1, 8, 58]]) { const f = new T.Mesh(new T.ConeGeometry(r * s, l * s, 18, 1, true).rotateX(Math.PI).translate(0, -l * s / 2, 0), flameMat[i]); f.position.set(x, y - 12 * s, z); f.userData.k = x + i * 9; to.add(f); flames.push(f); } };
  for (let x = -980; x <= 1100; x += 416) jet(x, 34, 0, 1);

  /* ---- four stalls, one for each agent ---- */
  const crew = {}, SPOT = [-1000, -780, -560, -340];
  CREW.forEach(([id, name], i) => {
    const g = new T.Group(); g.position.set(SPOT[i], 0, -205); scene.add(g); const dye = mat(DYES[i]);
    add(box(182, 108, 90), ink, 0, 54, 0, g); add(box(194, 10, 104), gold, 0, 112, 0, g); for (const x of [-86, 86]) add(box(9, 250, 9), gold, x, 125, 34, g);
    // A striped awning with a scalloped edge.
    for (let k = 0; k < 8; k++) { const m = k % 2 ? cream : dye, s = add(box(25, 5, 120), m, (k - 3.5) * 25, 262, 22, g); s.rotation.x = .34; add(new T.CylinderGeometry(12.5, 12.5, 5, 18, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(-Math.PI / 2), m, (k - 3.5) * 25, 241, 79, g); }
    const sign = add(box(156, 44, 8), board(name, 156, 44, "#ffffff", "#0a1428"), 0, 318, 52, g); sign.scale.setScalar(1.14); for (const x of [-60, 60]) add(box(5, 40, 5), gold, x, 290, 44, g);
    const glowing = new T.PointLight(DYES[i], 0, 320, 1); glowing.position.set(0, 180, 70); g.add(glowing); jet(0, -12, 0, 1.25, g); crew[id] = { g, sign, glowing, hop: 0 };
  });

  /* ---- the ring ---- */
  const gate = new T.Group(); gate.position.set(0, BELT + 130, 0); scene.add(gate); const hoop = new T.Group(); hoop.rotation.y = Math.PI / 2; gate.add(hoop);
  add(new T.TorusGeometry(RING, 25, 28, 120), gold, 0, 0, 0, hoop); add(new T.TorusGeometry(RING, 33, 20, 120), ink, 0, 0, 0, hoop).scale.set(.985, .985, .55);
  const lit = new T.MeshBasicMaterial({ color: "#7cc8ff" }), inner = new T.Mesh(new T.TorusGeometry(RING - 24, 4.5, 12, 120), lit); hoop.add(inner);
  const spin = [1, -1].map((dir) => { const g2 = new T.Group(); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, o = add(box(i % 3 ? 30 : 46, 24, 44), i % 3 ? steel : red, Math.cos(a) * (RING + 38), Math.sin(a) * (RING + 38), dir * 26, g2); o.rotation.z = a + Math.PI / 2; } hoop.add(g2); return g2; });
  const film = new T.Mesh(new T.CircleGeometry(RING - 22, 96), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { time: { value: 0 }, open: { value: 0 }, red: { value: 0 } }, vertexShader: "varying vec2 vP;void main(){vP=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: `uniform float time,open,red;varying vec2 vP;
    float cell(vec2 p){p*=7.;vec2 r=vec2(1.,1.732),h=r*.5,a=mod(p,r)-h,b=mod(p-h,r)-h;vec2 g=dot(a,a)<dot(b,b)?a:b;g=abs(g);return .5-max(dot(g,normalize(r)),g.x);}
    void main(){float r=length(vP),a=atan(vP.y,vP.x),e=smoothstep(.07,0.,cell(vP)),wave=sin(r*26.-time*5.)*.5+.5,hit=smoothstep(.16,0.,abs(r-(1.-red)*1.25))*red;
    float shut=(.3+.12*wave+e*.55+smoothstep(.72,1.,r)*.5),arms=pow(sin(a*5.+r*9.-time*7.)*.5+.5,3.),swirl=smoothstep(.3,1.,r)*(.35+arms*.8);
    vec3 cool=mix(vec3(.03,.13,.36),vec3(.42,.78,1.),e*.8+wave*.16),hot=mix(vec3(.45,.0,.06),vec3(1.,.25,.34),e+hit),c=mix(cool,hot,clamp(red*1.7,0.,1.));
    c=mix(c,mix(vec3(.12,.45,1.),vec3(.95,.99,1.),arms),open);gl_FragColor=vec4(c+hit*.6,mix(shut+hit,swirl,open));}` })); hoop.add(film);
  const sign = add(box(230, 72, 12), board("Gate", 230, 72, "#ffffff", "#0a1428"), 0, RING + 104, 0, gate); sign.rotation.y = -.62; for (const s of [-1, 1]) add(box(7, 44, 7), steel, s * 60, -52, 0, sign);
  const alarm = new T.PointLight("#ff2d46", 0, 1000, 1); alarm.position.set(-150, 260, 130); scene.add(alarm);

  /* ---- the courier's ship ---- */
  const van = new T.Group(), DOCK = [980, 128, -215]; van.position.set(...DOCK); van.rotation.y = -.3; scene.add(van);
  { const hull = new T.LatheGeometry([[0, -190], [48, -190], [66, -150], [78, -60], [78, 60], [62, 130], [34, 186], [0, 214]].map((p) => new T.Vector2(...p)), 48).rotateZ(-Math.PI / 2); add(hull, cream, 0, 40, 0, van);
    const nose = new T.LatheGeometry([[63.5, 128], [35.5, 186], [0, 216]].map((p) => new T.Vector2(...p)), 48).rotateZ(-Math.PI / 2); add(nose, red, 0, 40, 0, van); add(new T.TorusGeometry(79, 5, 12, 60).rotateY(Math.PI / 2), red, -62, 40, 0, van); add(new T.SphereGeometry(30, 28, 20), mat("#0b2a5c", { roughness: .08, metalness: .5 }), 104, 62, 44, van);
    for (const a of [0, 1, 2]) { const s = new T.Shape(); s.moveTo(-60, 0); s.lineTo(-210, 118); s.lineTo(-214, 60); s.lineTo(-170, 0); const f = add(new T.ExtrudeGeometry(s, { depth: 10, bevelSize: 2, bevelThickness: 2 }), red, 0, 40, 0, van); f.rotation.x = a * 2.094 + .5; f.translateY(58); }
    const plate = new T.Mesh(new T.PlaneGeometry(150, 52), new T.MeshBasicMaterial({ transparent: true, map: label(150, 52, (g2) => { g2.clearRect(0, 0, 150, 52); word(g2, "Courier", 150, 52, "#0a1428", 34); }) })); plate.position.set(14, 30, 80); van.add(plate); }
  const burn = [[40, 300, 0], [22, 190, 1]].map(([r, l, i]) => { const f = new T.Mesh(new T.ConeGeometry(r, l, 24, 1, true).rotateZ(Math.PI / 2).translate(-l / 2, 0, 0), flameMat[i]); f.position.set(-190, 40, 0); van.add(f); return f; });

  /* ---- requests ---- */
  const tickets = [], bits = [], cards = new Map(), coin = new T.CylinderGeometry(15, 15, 5, 26);
  const card = (text, paid, dye) => { const k = text + paid + dye; if (!cards.has(k)) cards.set(k, board(text, 176, 74, paid ? "#0057d9" : "#ffffff", paid ? "#ffffff" : "#0a1428")); return cards.get(k); };
  function ask(text, from, paid) {
    const o = new T.Group(), face2 = add(box(150, 63, 7), card(text, paid, DYES[from]), 0, 34, 0, o); face2.rotation.set(-.12, 0, 0); add(box(120, 7, 34), mat(DYES[from]), 0, 2, 0, o);
    o.position.set(SPOT[from], BELT + 190, -150); scene.add(o); const c = crew[CREW[from][0]]; c.hop = 1; tickets.push({ o, paid, t: 0, state: "drop", x: SPOT[from] });
  }
  const burst = (n, make) => { for (let i = 0; i < n; i++) { const b = make(i); scene.add(b.o); bits.push({ t: 0, life: 1.6, wx: (Math.random() - .5) * 14, wz: (Math.random() - .5) * 14, ...b }); } };
  let lift = 0, lifted = 0, hot = 0, green = 0, shake = 0, time = 0, wait = .4, act = 0, bounce = 0, load = 0, trip = 0; const queue = [];
  const refuse = () => { hot = 1; shake = 1; };
  const pay = () => { green = 1; lifted = 1.7; burst(9, (i) => { const o = new T.Mesh(coin, coinMat); o.castShadow = true; o.position.set(-60 - Math.random() * 60, 560 + i * 34, 40 + Math.random() * 60); return { o, vx: 10, vy: 0, vz: 20 - Math.random() * 40, life: 2 }; }); };

  function move(dt) {
    time += dt; if (cloth.map) cloth.map.offset.x = -time * SPEED / 300; for (const w of wheels) w.rotation.z -= dt * 8;
    if ((wait -= dt) < 0) { const [text, from, paid] = queue.shift() ?? ACTS[act++ % ACTS.length]; ask(text, from, paid); wait = queue.length ? .75 : 1.55; }
    lifted -= dt; lift += ((lifted > 0 ? 1 : 0) - lift) * Math.min(1, dt * 9); hot *= Math.exp(-dt * 1.9); green *= Math.exp(-dt * 1.4); shake *= Math.exp(-dt * 7); bounce *= Math.exp(-dt * 4);
    for (let i = tickets.length - 1; i >= 0; i--) {
      const k = tickets[i], o = k.o; k.t += dt;
      if (k.state === "drop") { const u = clamp(k.t / .55); o.position.set(k.x, BELT + 4 + (1 - u) * 60 + Math.sin(u * Math.PI) * 110, -150 + 150 * smooth(u)); o.scale.setScalar(.3 + .7 * smooth(u)); if (u === 1) k.state = "ride"; }
      else if (k.state === "ride") {
        // Keep a gap behind the ticket in front.
        const ahead = Math.min(...tickets.filter((n) => n !== k && n.state === "ride" && (n.o.position.x > o.position.x || (n.o.position.x === o.position.x && n.t > k.t))).map((n) => n.o.position.x)); o.position.x += clamp((ahead - 176 - o.position.x) / dt / SPEED) * SPEED * dt; o.position.y = BELT + 4 + Math.sin(k.t * 9) * 1.5; if (k.paid && !k.rang && o.position.x > -330) { k.rang = true; pay(); }
        if (!k.paid && o.position.x > -44) { k.state = "thrown"; k.t = 0; k.vy = 470; refuse(); burst(10, () => { const b = new T.Mesh(box(9, 9, 3), Math.random() < .5 ? cream : red); b.position.set(-40, BELT + 50 + Math.random() * 60, (Math.random() - .5) * 90); return { o: b, vx: -120 - Math.random() * 380, vy: 120 + Math.random() * 340, vz: Math.random() * 360 }; }); }
        if (k.paid && o.position.x > 0) { scene.remove(o); k.o = parcel(); k.o.scale.setScalar(.82); k.o.position.set(o.position.x, BELT + 37, 0); scene.add(k.o); k.state = "out"; }
      } else if (k.state === "thrown") { k.vy -= 1150 * dt; o.position.x -= 260 * dt; o.position.y += k.vy * dt; o.position.z += 330 * dt; o.rotation.x += 5 * dt; o.rotation.z += 4.4 * dt; if (o.position.y < -160) { scene.remove(o); tickets.splice(i, 1); } }
      else if (k.state === "out") { o.position.x += SPEED * dt; if (o.position.x > 790 && !trip) { k.state = "load"; k.t = 0; } else if (o.position.x > 1060) { scene.remove(o); tickets.splice(i, 1); } }
      else { const u = clamp(k.t / .6); o.position.set(790 + 170 * u, BELT + 37 + Math.sin(u * Math.PI) * 120 + 34 * u, -200 * u); o.rotation.y = u * 2.4; o.scale.setScalar(.82 * (1 - u * .55)); if (u === 1) { bounce = 1; load++; scene.remove(o); tickets.splice(i, 1); } }
    }
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i], o = b.o; b.t += dt; b.vy -= 1300 * dt; o.position.x += b.vx * dt; o.position.y += b.vy * dt; o.position.z += b.vz * dt; o.rotation.x += b.wx * dt; o.rotation.z += b.wz * dt; if (o.position.y < BELT + 8 && b.vy < 0 && Math.abs(o.position.z) < 80) { o.position.y = BELT + 8; b.vy *= -.4; } if (b.t > b.life) { scene.remove(o); bits.splice(i, 1); } }
  }
  const flight = (dt) => {
    if (load > 1 && !trip && bounce < .1) { trip = .001; load = 0; } if (trip) { trip += dt; if (trip > 4.2) trip = 0; }
    const out = trip && trip < 1.9 ? (trip / 1.9) ** 3 : 0, back = trip >= 1.9 ? 1 - (1 - smooth(clamp((trip - 1.9) / 2.3))) ** 1 : 1, away = trip >= 1.9 ? 1 - back : 0;
    van.position.set(DOCK[0] + out * 5200 - away * 2600, DOCK[1] + out * 900 + away * 900, DOCK[2] - out * 900 - away * 2200); van.rotation.z = out * .3 - away * .35; const power = trip && trip < 1.9 ? 1.2 + trip * 2 : .28 + away; burn.forEach((f, i) => f.scale.set(power * (.9 + .12 * Math.sin(time * (40 + i * 13))), .8 + power * .12, .8 + power * .12));
  };
  const eye = new T.Vector3(), aim = new T.Vector3(), redC = new T.Color("#ff3148"), greenC = new T.Color("#ffffff"), idle = new T.Color("#4aa8ff"); let at = 0, goal = 0, tall = false, px = 0, py = 0, gx = 0, gy = 0;
  function render(dt) {
    at += (goal - at) * (still ? 1 : Math.min(1, dt * 5)); px += (gx - px) * Math.min(1, dt * 4); py += (gy - py) * Math.min(1, dt * 4);
    const u = clamp(at); let i = 0; while (i < PATH.length - 2 && u > PATH[i + 1][0]) i++; const [t0, e0, a0] = PATH[i], [t1, e1, a1] = PATH[i + 1], f = smooth((u - t0) / (t1 - t0)), far = tall ? 1.32 : 1;
    const mix = (v, a, b, k) => v.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k); mix(aim, a0, a1, f); mix(eye, e0, e1, f); if (tall) { const near = Math.exp(-(((u - .74) / .09) ** 2)); eye.sub(aim).multiplyScalar(far - (far - 1) * near).add(aim); }
    camera.position.set(eye.x + px * 46 + Math.sin(time * 80) * shake * 5, eye.y - py * 26 + Math.cos(time * 70) * shake * 4, eye.z); camera.up.set(Math.sin(u * 6.2) * .07, 1, 0); camera.lookAt(aim); const through = Math.exp(-(((u - .74) / .055) ** 2));
    const opened = Math.max(lift, through); film.material.uniforms.open.value = opened; film.material.uniforms.red.value = hot * (1 - through); film.material.uniforms.time.value = time; lit.color.copy(idle).lerp(greenC, clamp(green * 1.4)).lerp(redC, clamp(hot * 1.6)); gate.rotation.z = shake * Math.sin(time * 60) * .012;
    spin.forEach((s, n) => { s.rotation.z += dt * (n ? -1 : 1) * (.18 + opened * 2.6 + hot * .6); }); alarm.color.copy(hot > green ? redC : greenC); alarm.intensity = Math.max(hot, green) * 420; planet.turn(dt, time, still); flight(dt); { const s = Math.max(.001, 1 - smooth(clamp((u - .2) / .12))); sign.scale.setScalar(s); }
    for (const f of flames) f.scale.y = still ? 1 : .8 + .22 * Math.sin(time * 34 + f.userData.k);
    CREW.forEach(([id], n) => { const c = crew[id]; c.hop *= Math.exp(-dt * 3); c.g.position.y = Math.abs(Math.sin(c.hop * 6)) * 15 * c.hop + Math.sin(time * 1.1 + n * 1.7) * 7; c.g.rotation.z = Math.sin(time * .8 + n) * .014; c.sign.rotation.z = Math.sin(time * 1.6 + n) * .025 + Math.sin(c.hop * 12) * .1 * c.hop; c.glowing.intensity = c.hop * 160; });
    van.position.y += Math.sin(time * 1.3) * 5 - Math.abs(Math.sin(bounce * 7)) * 10 * bounce; gl.render(scene, camera);
  }
  let sharp = 2, wide = 0;
  function measure() { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; wide = w; tall = w / h < 1; gl.setPixelRatio(Math.min(devicePixelRatio || 1, sharp)); gl.setSize(w, h, false); camera.aspect = w / h; camera.fov = tall ? 50 : w / h > 2.2 ? 38 : 40; camera.updateProjectionMatrix(); paint(); }
  function paint() { if (still && wide) render(1); }
  let seen = false, last = 0; const pace = pacer((pixels, plain) => { sharp = pixels; measure(); gloss(gl, scene, !plain); });
  dress("New York"); new ResizeObserver(measure).observe(view); new IntersectionObserver(([e]) => { seen = e.isIntersecting; }, { rootMargin: "-2px" }).observe(view);
  if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { gx = (e.clientX / innerWidth) * 2 - 1; gy = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  if (still) { for (let i = 0; i < 400; i++) { move(1 / 60); } hot = shake = 0; paint(); }
  else requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop); const gap = (t - last) / 1000; last = t; if (!seen || document.hidden || !wide) return; const raw = pace.due(gap); if (!raw) return; const dt = Math.min(raw, .05); move(dt); render(dt);
    pace(raw);
  });
  prepare(gl, scene, camera).then(() => { if (wide) render(0); });
  return {
    dress,
    /** How far the visitor has scrolled through the scene, from 0 to 1. */
    walk(p) { goal = clamp(p); paint(); },
    /** Something that really happened in the visitor's own shop. */
    event(text, from, paid) { if (still || queue.length > 5) return; queue.push([text, Math.max(0, CREW.findIndex(([id]) => id === from)), paid]); wait = Math.min(wait, .3); },
  };
}
