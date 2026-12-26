/**
 * Two curtains on a rail, simulated as hanging cloth and drawn with WebGL.
 * open(0..1) slides them apart; hit() punches them. No libraries.
 */
const COLS = 15, ROWS = 17, STEP = 1 / 60;

const S = 512;
const sheet = (ground) => { const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"); g.fillStyle = ground; g.fillRect(0, 0, S, S); return [c, g]; };
const petals = (g, x, y, n, len, wide, colour, turn = 0) => {
  g.fillStyle = colour;
  for (let k = 0; k < n; k++) { g.save(); g.translate(x, y); g.rotate(turn + (k * 2 * Math.PI) / n); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * .3, -wide, len * .9, -wide, len, 0); g.bezierCurveTo(len * .9, wide, len * .3, wide, 0, 0); g.fill(); g.restore(); }
};
const disc = (g, x, y, r, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
/** Draw something at a point and at its wrapped copies, so the cloth repeats without a seam. */
const wrapped = (x, y, draw) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) draw(x + dx, y + dy); };

/** New York: a star quilt, pieced from triangles, with its stitching showing. */
function quilt() {
  const [c, g] = sheet("#f3e6cd"), B = S / 2, q = B / 4, navy = "#1e2a78", brick = "#b5342c", sky = "#7f9bd1";
  const tri = (p, colour) => { g.fillStyle = colour; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); };
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * B, y = j * B, flip = (i + j) % 2, star = flip ? brick : navy, mid = flip ? navy : brick;
    g.fillStyle = flip ? "#f3e6cd" : "#dfe6f7"; g.fillRect(x, y, B, B);
    g.fillStyle = mid; g.fillRect(x + q, y + q, 2 * q, 2 * q);
    tri([[x + q, y + 2 * q], [x + 2 * q, y + q], [x + 3 * q, y + 2 * q], [x + 2 * q, y + 3 * q]], sky);
    for (let k = 0; k < 4; k++) { g.save(); g.translate(x + B / 2, y + B / 2); g.rotate((k * Math.PI) / 2); tri([[-q, -q], [-q, -2 * q], [0, -q]], star); tri([[q, -q], [q, -2 * q], [0, -q]], star); g.fillStyle = mid; g.fillRect(-2 * q, -2 * q, q * .5, q * .5); g.restore(); }
  }
  g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 1.6; g.setLineDash([6, 5]);
  for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(k * q + 5, 0); g.lineTo(k * q + 5, S); g.moveTo(0, k * q + 5); g.lineTo(S, k * q + 5); g.stroke(); }
  return c;
}
/** Mumbai: hand-block-printed flowers on madder red. */
function blockPrint() {
  const [c, g] = sheet("#a3222f"), T = S / 4;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) {
    const x = (i + (j % 2 ? .5 : 0)) * T, y = (j + .5) * (T / 2);
    if (j % 2) wrapped(x, y, (a, b) => { petals(g, a, b, 5, 13, 5, "#f6dfb4", -Math.PI / 2); disc(g, a, b, 3, "#e9a21f"); });
    else wrapped(x, y, (a, b) => {
      g.strokeStyle = "#f6dfb4"; g.lineWidth = 2.4; g.beginPath(); g.moveTo(a, b + 30); g.quadraticCurveTo(a + 5, b + 14, a, b); g.stroke();
      petals(g, a, b + 17, 2, 17, 5, "#e9a21f", -.5); petals(g, a, b - 6, 7, 21, 6, "#f6dfb4", -Math.PI / 2); petals(g, a, b - 6, 7, 11, 3, "#a3222f", -Math.PI / 2); disc(g, a, b - 6, 4.5, "#e9a21f");
    });
  }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if ((i + j) % 2) disc(g, (i + .5) * 32, (j + .5) * 32, 1.5, "rgba(246,223,180,.55)");
  return c;
}
/** São Paulo: chita, the big loud flowers of Brazilian cotton. */
function chita() {
  const [c, g] = sheet("#0b6a55");
  const flower = (x, y, R, outer, inner) => wrapped(x, y, (a, b) => {
    petals(g, a, b, 5, R * 1.5, R * .3, "#7fc26b", .5); petals(g, a, b, 8, R, R * .36, outer); petals(g, a, b, 8, R * .66, R * .2, inner, .39); disc(g, a, b, R * .2, "#f4b223"); disc(g, a, b, R * .09, "#7a2338");
  });
  for (const [x, y] of [[250, 20], [30, 250], [262, 262], [480, 470], [20, 470]]) wrapped(x, y, (a, b) => { petals(g, a, b, 6, 20, 7, "#fff3d6"); disc(g, a, b, 5, "#e8542f"); });
  flower(120, 120, 78, "#e63f77", "#ffc2d3"); flower(385, 140, 66, "#f4b223", "#fff0c2"); flower(140, 385, 66, "#e8542f", "#ffd0b0"); flower(385, 385, 80, "#e63f77", "#ffc2d3");
  return c;
}
/** Lagos: adire, cotton resist-dyed with indigo. */
function adire() {
  const [c, g] = sheet("#1e2a78"), T = S / 4;
  // Uneven dye, the way hand-dipped cloth takes it.
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) { const x = r() * S, y = r() * S, R = 20 + r() * 70, d = g.createRadialGradient(x, y, 0, x, y, R); d.addColorStop(0, r() > .5 ? "rgba(12,18,70,.28)" : "rgba(70,92,190,.2)"); d.addColorStop(1, "transparent"); g.fillStyle = d; g.fillRect(0, 0, S, S); }
  g.strokeStyle = g.fillStyle = "#cdd8fb"; g.lineCap = "round";
  const dots = (x, y, R, n, s) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * R + (r() - .5), y + Math.sin(a) * R + (r() - .5), s * (.8 + r() * .4), 0, 7); g.fill(); } };
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = (i + .5) * T, y = (j + .5) * T;
    if ((i + j) % 2) { dots(x, y, 7, 6, 2.2); dots(x, y, 20, 15, 2.4); dots(x, y, 33, 24, 2.4); dots(x, y, 46, 34, 2.2); }
    else {
      g.lineWidth = 2.6; for (let k = 0; k < 8; k++) { g.save(); g.translate(x, y); g.rotate((k * Math.PI) / 4); g.beginPath(); g.moveTo(8, 0); g.quadraticCurveTo(26, -13, 45, 0); g.quadraticCurveTo(26, 13, 8, 0); g.stroke(); g.beginPath(); g.arc(27, 0, 2.2, 0, 7); g.fill(); g.restore(); }
      dots(x, y, 3, 1, 4);
    }
    g.lineWidth = 2; for (const [dx, dy] of [[0, 0], [T, 0], [0, T], [T, T]]) dots(i * T + dx, j * T + dy, 5, 5, 1.8);
  }
  return c;
}
const CLOTHS = { "New York": quilt, Lagos: adire, Mumbai: blockPrint, "São Paulo": chita };

const VS = `attribute vec3 p;attribute vec3 n;attribute vec2 t;uniform vec2 r;varying vec3 N;varying vec2 T;
void main(){N=n;T=t;float w=1.0+p.z/900.0;vec2 q=(p.xy-r*.5)*w+r*.5;gl_Position=vec4(q.x/r.x*2.-1.,1.-q.y/r.y*2.,-p.z/2000.,1.);}`;
const FS = `precision mediump float;varying vec3 N;varying vec2 T;uniform sampler2D s;uniform float heat;
void main(){vec3 n=normalize(N);if(n.z<0.)n=-n;float d=clamp(dot(n,normalize(vec3(-.45,-.5,.8))),0.,1.);float sheen=pow(clamp(dot(n,normalize(vec3(-.3,-.35,1.))),0.,1.),24.);
vec3 c=texture2D(s,T).rgb*(.32+.86*d)+sheen*.07;c=mix(c,vec3(.72,.06,.2)*(.5+.7*d),heat*.55);gl_FragColor=vec4(c,1.);}`;

export function makeCloth(canvas, still) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); 
  let worn = null;
  const dress = (city) => { if (city === worn) return false; worn = city; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, (CLOTHS[city] ?? quilt)()); gl.generateMipmap(gl.TEXTURE_2D); return true; };
  dress("New York");
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.enable(gl.DEPTH_TEST);
  const U = (n) => gl.getUniformLocation(pr, n), A = (n) => gl.getAttribLocation(pr, n);
  const N = COLS * ROWS, idx = [];
  for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) { const a = j * COLS + i; idx.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (const [name, size, off] of [["p", 3, 0], ["n", 3, 12], ["t", 2, 24]]) { const a = A(name); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, size, gl.FLOAT, false, 32, off); }

  let W = 0, H = 0, target = 1, amount = 1, heat = 0, time = 0, sides = [];
  const railX = (side, i) => { // Rings bunch up towards the edge as the curtain opens.
    const full = W * .56, width = full * (1 - amount * .8), x = (i / (COLS - 1)) * width;
    return side === 0 ? x - 8 : W + 8 - x;
  };
  function build() {
    const d = Math.min(devicePixelRatio || 1, 2); W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * d; canvas.height = H * d; gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(U("r"), W, H);
    sides = [0, 1].map((side) => {
      const p = new Float32Array(N * 3), q = new Float32Array(N * 3);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const k = (j * COLS + i) * 3; p[k] = railX(side, i); p[k + 1] = (j / (ROWS - 1)) * H * .97 + 4; p[k + 2] = Math.sin(i * 1.7) * 14; }
      q.set(p); return { side, p, q };
    });
    for (let i = 0; i < 90; i++) step();
    draw();
  }
  function step() {
    time += STEP; amount += (target - amount) * .045; heat *= .95;
    const restX = (W * .56) / (COLS - 1), restY = (H * .97) / (ROWS - 1);
    for (const { side, p, q } of sides) {
      for (let k = 0, n = 0; n < N; n++, k += 3) {
        const j = (n / COLS) | 0; if (!j) continue;
        const breeze = Math.sin(time * 1.3 + p[k] * .012 + j * .22) * .035 * (j / ROWS);
        for (let a = 0; a < 3; a++) { const v = (p[k + a] - q[k + a]) * .975; q[k + a] = p[k + a]; p[k + a] += v + (a === 1 ? .32 : a === 2 ? breeze : 0); }
        // However hard it is hit, the cloth ripples but never lifts off the goods.
        const low = 6 + restY * j * .955; if (p[k + 1] < low) p[k + 1] = low;
        p[k + 2] = Math.max(-45, Math.min(45, p[k + 2]));
        const home = railX(side, n % COLS); p[k] = Math.max(home - 6, Math.min(home + 6, p[k]));
      }
      const link = (a, b, rest, slack) => {
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.hypot(dx, dy, dz) || 1e-4;
        if (slack && d < rest) return;
        const m = ((d - rest) / d) * .5; p[a] += dx * m; p[a + 1] += dy * m; p[a + 2] += dz * m; p[b] -= dx * m; p[b + 1] -= dy * m; p[b + 2] -= dz * m;
      };
      for (let it = 0; it < 5; it++) {
        for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const k = (j * COLS + i) * 3; if (i < COLS - 1) link(k, k + 3, restX, false); if (j < ROWS - 1) link(k, k + COLS * 3, restY, true); }
        for (let i = 0; i < COLS; i++) { const k = i * 3; p[k] = railX(side, i); p[k + 1] = 6; p[k + 2] = (i % 2 ? 1 : -1) * (6 + amount * 15); }
      }
    }
  }
  const buf = new Float32Array(N * 8);
  function draw() {
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniform1f(U("heat"), heat);
    for (const { side, p } of sides) {
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const n = j * COLS + i, k = n * 3, l = (i ? n - 1 : n) * 3, r = (i < COLS - 1 ? n + 1 : n) * 3, u = (j ? n - COLS : n) * 3, d = (j < ROWS - 1 ? n + COLS : n) * 3;
        const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], bx = p[d] - p[u], by = p[d + 1] - p[u + 1], bz = p[d + 2] - p[u + 2];
        buf.set([p[k], p[k + 1], p[k + 2], ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx, ((side ? COLS - 1 - i : i) / (COLS - 1)) * (W * .56) / 420, (j / (ROWS - 1)) * H / 420], n * 8);
      }
      gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW); gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    }
  }
  let visible = true, last = 0, debt = 0;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  new ResizeObserver(() => { if (canvas.clientWidth !== W || canvas.clientHeight !== H) build(); }).observe(canvas);
  if (!still) requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop);
    if (!visible || document.hidden || !W) { last = t; return; }
    debt = Math.min(debt + (t - last) / 1000, .05); last = t;
    let moved = false; while (debt >= STEP) { step(); debt -= STEP; moved = true; }
    if (moved) draw();
  });
  return {
    /** Hang the cloth of another city, with a gust so the change is felt. */
    dress(city) { if (dress(city)) { if (still) build(); else for (const { q } of sides) for (let k = 2; k < N * 3; k += 3) q[k] -= 7; } },
    open(v) { target = v; if (still) { amount = v; build(); } },
    /** Punch the cloth at a point given as fractions of its size. */
    hit(fx, fy) {
      if (still) return; heat = 1;
      const x = fx * W, y = fy * H;
      for (const { p } of sides) for (let k = 0; k < N * 3; k += 3) { const d = Math.hypot(p[k] - x, p[k + 1] - y), f = Math.exp(-(d * d) / 5200); p[k + 2] -= f * 26; p[k] += (p[k] - x) * f * .05; }
    },
  };
}
