// Turns the last year of GitHub contributions into a swarm: every day is one pixel, and the
// pixels fly from the contribution graph into a name, a code tag, a shuttlecock and a rocket.
// Usage: GITHUB_TOKEN=... node scripts/living-contributions.mjs <username> <output.svg>
// No dependencies: needs Node 18+.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const [user, out = "dist/living-contributions.svg"] = process.argv.slice(2);
if (!user) throw new Error("Pass a GitHub username");
const NAME = "SIDDHARTH"; // 9 letters x 5 columns + 8 gaps = 53 columns: exactly one year of weeks

// ───────────────────────── data ─────────────────────────
async function loadDays() {
  // DAYS_FILE lets you preview locally without a token: [{ "date": "2026-01-01", "count": 3 }, ...]
  if (process.env.DAYS_FILE) return JSON.parse(await readFile(process.env.DAYS_FILE, "utf8"));
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
        weeks{contributionDays{date contributionCount}}}}}}`,
      variables: { login: user },
    }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
  return json.data.user.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));
}

const days = await loadDays();
const max = Math.max(1, ...days.map((d) => d.count));
const total = days.reduce((s, d) => s + d.count, 0);

// ───────────────────────── helpers ──────────────────────
const W = 900, H = 400, CX = W / 2, CY = 182;
const CELL = 15.4, SIZE = 12;
const N = days.length;
const n = (x) => +x.toFixed(1);
let seed = 1651; // repeatable "random", so the picture only changes when the data does
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mix = (a, b, t) =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
const ramp = (t) => (t < 0.5 ? mix("#a03cff", "#5b5bff", t * 2) : mix("#5b5bff", "#22d9ff", t * 2 - 1));
const inPoly = (poly) => (x, y) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const nearLine = (pts, r) => (x, y) =>
  pts.slice(1).some(([bx, by], i) => {
    const [ax, ay] = pts[i], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy) < r;
  });

// Fill a shape with N pixels: the tightest lattice that needs no more than N; spares double up.
function fill(paint) {
  for (let step = 6; ; step += 0.05) {
    const pts = [];
    for (let y = -170; y <= 170; y += step)
      for (let x = -Math.floor(400 / step) * step; x <= 400; x += step) {
        const c = paint(x, y);
        if (c) pts.push({ x: CX + x, y: CY + y, c });
      }
    if (pts.length > N) continue;
    for (let i = 0, k = pts.length; pts.length < N; i++) pts.push({ ...pts[(i * 7) % k] });
    return { scale: Math.min(1.15, step / CELL), pts };
  }
}

// ───────────────────────── shapes ───────────────────────
const firstDow = new Date(days[0].date + "T00:00Z").getUTCDay();
const cellAt = (i) => [Math.floor(i / 7), i % 7];
const COLS = cellAt(N - 1 + firstDow)[0] + 1;
const spot = (col, row, cols) => ({ x: CX + (col - (cols - 1) / 2) * CELL, y: CY + (row - 3) * CELL });
const LEVELS = ["#1b1b34", "#5a2bc4", "#8e2de2", "#4f7bff", "#22d9ff"];
const level = (c) => (c ? Math.min(4, 1 + Math.floor(Math.sqrt(c / max) * 4)) : 0);

const graph = { scale: 1, pts: days.map((d, i) => ({ ...spot(...cellAt(i + firstDow), COLS), c: LEVELS[level(d.count)] })) };

const FONT = {
  S: "01111 10000 10000 01110 00001 00001 11110", I: "11111 00100 00100 00100 00100 00100 11111",
  D: "11110 10001 10001 10001 10001 10001 11110", H: "10001 10001 10001 11111 10001 10001 10001",
  A: "01110 10001 10001 11111 10001 10001 10001", R: "11110 10001 10001 11110 10100 10010 10001",
  T: "11111 00100 00100 00100 00100 00100 00100",
};
function nameShape() {
  const lit = [], dim = [], cols = NAME.length * 6 - 1;
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < 7; row++) {
      const on = col % 6 < 5 && FONT[NAME[Math.floor(col / 6)]].split(" ")[row][col % 6] === "1";
      (on ? lit : dim).push({ ...spot(col, row, cols), c: on ? ramp(col / (cols - 1)) : LEVELS[0], on });
    }
  const pts = [...lit, ...dim].slice(0, N);
  while (pts.length < N) pts.push({ ...lit[pts.length % lit.length] });
  return { scale: 1, pts };
}

const lt = nearLine([[-125, -92], [-225, 0], [-125, 92]], 19), gt = nearLine([[125, -92], [225, 0], [125, 92]], 19), sl = nearLine([[42, -118], [-42, 118]], 19);
const code = fill((x, y) => (sl(x, y) ? "#f1f3ff" : lt(x, y) ? "#a03cff" : gt(x, y) ? "#22d9ff" : null));

const tilt = 0.62;
const shuttlecock = fill((px, py) => {
  const x = px * Math.cos(tilt) + py * Math.sin(tilt), y = -px * Math.sin(tilt) + py * Math.cos(tilt);
  if (y > 78 && Math.hypot(x, (y - 84) * 0.95) < 40) return "#ffffff";
  if (y > 62 && y <= 78 && Math.abs(x) < 42) return "#22d9ff";
  const half = 40 + (62 - y) * 0.46;
  if (y > 56 || y < -142 + 16 * Math.abs(Math.sin((x / half) * Math.PI * 2.5)) || Math.abs(x) > half) return null;
  if (Math.abs(y + 28) < 8) return "#8e2de2";
  const k = (x / half + 1) * 2.5; // five feathers
  return Math.abs(k - Math.round(k)) * half < 11 && Math.round(k) > 0 && Math.round(k) < 5 ? null : mix("#d9ddff", "#8f8bff", Math.abs(x) / half);
});

const fins = [inPoly([[-40, 22], [-84, 82], [-84, 112], [-36, 86]]), inPoly([[40, 22], [84, 82], [84, 112], [36, 86]])];
const rocket = fill((x, y) => {
  const half = y < -40 ? 46 * Math.sqrt(Math.max(0, 1 - ((y + 40) / 112) ** 2)) : 46 - Math.max(0, y - 40) * 0.2;
  if (y > -152 && y < 88 && Math.abs(x) < half) {
    const r = Math.hypot(x, y + 34);
    return r < 17 ? "#22d9ff" : r < 27 ? null : y < -98 ? "#a03cff" : mix("#ffffff", "#9d9bff", (x + 46) / 92);
  }
  if (fins.some((f) => f(x, y))) return "#8e2de2";
  const f = (y - 98) / 64;
  if (f > 0 && f < 1 && Math.abs(x) < 30 * (1 - f)) return Math.abs(x) < 13 * (1 - f) ? "#ffffff" : "#ffb020";
  return null;
});

const shapes = [graph, nameShape(), code, shuttlecock, rocket];
const captions = [
  `${total} contributions, one pixel per day`,
  "53 weeks × 7 days: exactly enough to spell my name",
  "what I build with",
  "where I go when I'm not coding",
  "from idea to deployed product",
];

// ─────────────── who flies where ───────────────
// Pixels keep a loose left-to-right order, so the swarm streams instead of scrambling.
const paths = days.map((d) => ({ d, at: [] }));
shapes.forEach((shape, k) => {
  if (!k) return paths.forEach((p, i) => (p.at[0] = shape.pts[i]));
  const loose = (o, by) => o.map((v) => [v, by(v) + rnd() * 170]).sort((a, b) => a[1] - b[1]).map((v) => v[0]);
  const from = loose(paths, (p) => p.at[k - 1].x), to = loose(shape.pts, (q) => q.x);
  from.forEach((p, i) => (p.at[k] = to[i]));
});

// ───────────────────────── motion ───────────────────────
const K = shapes.length, STEP = 4.6, DUR = K * STEP, FLY = 0.36; // FLY: share of a step spent flying
const pc = (k, f) => n(((k + f) / K) * 100) + "%";
let frames = "", body = "";
for (let k = 0; k < K; k++) {
  const s = n(shapes[k].scale * 100) / 100, s2 = (shapes[k].scale + shapes[(k + 1) % K].scale) / 2;
  frames +=
    `${pc(k, 0)}{transform:translate(var(--p${k})) scale(${s});fill:var(--c${k})}` +
    `${pc(k, 1 - FLY)}{transform:translate(var(--p${k})) scale(${s});fill:var(--c${k});animation-timing-function:cubic-bezier(.55,0,.9,.6)}` +
    `${pc(k, 1 - FLY / 2)}{transform:translate(var(--m${k})) scale(${n(s2 * 0.55 * 10) / 10});animation-timing-function:cubic-bezier(.1,.4,.25,1)}`;
}
frames += `100%{transform:translate(var(--p0)) scale(1);fill:var(--c0)}`;

for (const p of paths) {
  let style = "";
  p.at.forEach((q, k) => {
    const next = p.at[(k + 1) % K];
    const dx = (q.x + next.x) / 2 - CX, dy = (q.y + next.y) / 2 - CY;
    const a = (k % 2 ? -1 : 1) * (0.7 + rnd() * 0.5), g = 1.05 + rnd() * 0.35;
    const mx = CX + (dx * Math.cos(a) - dy * Math.sin(a) * 1.6) * g + (rnd() - 0.5) * 90;
    const my = CY + (dx * Math.sin(a) * 0.45 + dy * Math.cos(a)) * g + (rnd() - 0.5) * 110;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    style += `--p${k}:${n(q.x)}px,${n(q.y)}px;--m${k}:${n(clamp(mx, 14, W - 14))}px,${n(clamp(my, 14, 340))}px;--c${k}:${q.c};`;
  });
  body += `<use href="#d" style="${style}animation-delay:${((p.at[0].x / W) * 0.5 + rnd() * 0.15).toFixed(2)}s"/>`;
}

const h1 = pc(0, 1 - FLY), h2 = pc(0, 1 - FLY / 2);
const caps = captions
  .map((c, k) => `<text x="${CX}" y="374" class="cap" style="animation-delay:${n((k - (k ? 0 : K)) * STEP + 0.3)}s"${k ? ' opacity="0"' : ""}>${c}</text>`)
  .join("");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="ti de">
<title id="ti">Living contributions of ${user}</title>
<desc id="de">${total} contributions in the past year. Each day is one pixel; the pixels fly from the contribution graph into the name ${NAME}, a code tag, a shuttlecock and a rocket, then back.</desc>
<defs><rect id="d" x="${-SIZE / 2}" y="${-SIZE / 2}" width="${SIZE}" height="${SIZE}" rx="2.6"/></defs>
<style>
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:15px;fill:#aeb4e6;text-anchor:middle}
use{transform:translate(var(--p0));fill:var(--c0);animation:fly ${DUR}s ease-in-out infinite both}
.cap{animation:cap ${DUR}s linear infinite}
.all{transform-origin:${CX}px ${CY}px;animation:all ${DUR}s ease-in-out infinite}
@keyframes fly{${frames}}
@keyframes cap{0%{opacity:0}3%,${h1}{opacity:1}${h2},100%{opacity:0}}
@keyframes all{0%,${pc(3, 0)}{transform:none}${pc(3, 0.22)}{transform:rotate(-7deg)}${pc(3, 0.44)}{transform:rotate(6deg)}${pc(3, 0.64)},${pc(4, 0)}{transform:none}${pc(4, 0.12)}{transform:translateY(5px)}${pc(4, 0.6)}{transform:translateY(-14px)}${pc(4, 0.85)},100%{transform:none}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<rect width="${W}" height="${H}" rx="16" fill="#0a0a18"/>
<g class="all">${body}</g>
${caps}
</svg>
`;

await mkdir(dirname(out), { recursive: true });
await writeFile(out, svg);
console.log(`${out}: ${N} days, ${total} contributions, ${(svg.length / 1024).toFixed(0)} KB`);
