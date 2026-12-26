/** The four shop cloths, drawn on canvas for this project. Each one repeats without a seam. */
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
export const CLOTHS = { "New York": quilt, Lagos: adire, Mumbai: blockPrint, "São Paulo": chita };
