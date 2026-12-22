// Draws the last year of GitHub contributions as an animated night city (one tower per day).
// Usage: GITHUB_TOKEN=... node scripts/contribution-city.mjs <username> <output.svg>
// No dependencies: needs Node 18+.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const [user, out = "dist/contribution-city.svg"] = process.argv.slice(2);
if (!user) throw new Error("Pass a GitHub username");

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
const active = days.filter((d) => d.count).length;
let streak = 0, run = 0;
for (const d of days) streak = Math.max(streak, (run = d.count ? run + 1 : 0));
const best = days.reduce((a, b) => (b.count > a.count ? b : a));

// ───────────────────────── geometry ─────────────────────
const W = 900, H = 480;
const U = [14.2, 3.6];  // one week, on screen
const V = [-10, 5.6];   // one day, on screen
const O = [112, 190];   // corner of the first day
const PAD = 0.1;        // street width between towers
const n = (x) => +x.toFixed(2);
const at = (w, d) => [O[0] + w * U[0] + d * V[0], O[1] + w * U[1] + d * V[1]];
const pts = (...p) => p.map((q) => q.map(n).join(",")).join(" ");
const s = 1 - 2 * PAD;
const u = U.map((x) => x * s), v = V.map((x) => x * s);
const roof = pts([0, 0], u, [u[0] + v[0], u[1] + v[1]], v);

const firstDow = new Date(days[0].date + "T00:00Z").getUTCDay();
const cells = days.map((d, i) => ({ ...d, w: Math.floor((i + firstDow) / 7), d: (i + firstDow) % 7 }));
const weeks = cells.at(-1).w + 1;
const level = (c) => Math.min(3, Math.floor(Math.sqrt(c / max) * 4));
const height = (c) => 7 + 88 * Math.pow(c / max, 0.7);
const ROOFS = ["#7c4dff", "#a855f7", "#4f8cff", "#5ff0ff"];

// Repeatable "random", so the picture only changes when the data does
let seed = 1651;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ───────────────────────── city ─────────────────────────
let plots = "", towers = "";
for (const c of cells) {
  const [x, y] = at(c.w + PAD, c.d + PAD);
  if (!c.count) {
    plots += `<polygon points="${roof}" transform="translate(${n(x)} ${n(y)})"/>`;
    continue;
  }
  const h = n(height(c.count)), l = level(c.count);
  let lights = "";
  for (let r = 5; r < h - 4; r += 6)
    for (const k of [0.16, 0.44, 0.72])
      if (rnd() > 0.45) lights += `<rect x="${k}" y="${n(-r - 2.4)}" width=".14" height="2.4"${rnd() > 0.8 ? ' class="b"' : ""}/>`;
  towers +=
    `<g transform="translate(${n(x)} ${n(y)})" style="--h:${-h}px;--c:${ROOFS[l]};--d:${n(c.w * 0.045 + c.d * 0.05)}s">` +
    `<g transform="matrix(${n(u[0])} ${n(u[1])} 0 1 ${n(v[0])} ${n(v[1])})"><g class="s"><rect y="${-h}" width="1" height="${h}" fill="url(#f${l})"/><g fill="#ffe9a8">${lights}</g></g></g>` +
    `<g transform="matrix(${n(v[0])} ${n(v[1])} 0 1 ${n(u[0])} ${n(u[1])})"><rect class="s" y="${-h}" width="1" height="${h}" fill="url(#r${l})"/></g>` +
    `<polygon class="t" points="${roof}"/></g>`;
}

const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
const slope = U[1] / U[0];
let months = "";
for (const c of cells) {
  if (!c.date.endsWith("-01") || c.w > weeks - 3) continue;
  const [x, y] = at(c.w, 7.9);
  months += `<text transform="matrix(1 ${n(slope)} 0 1 ${n(x)} ${n(y + 9)})">${MONTHS[+c.date.slice(5, 7) - 1]}</text>`;
}

const slab = [at(-0.4, -0.4), at(weeks + 0.4, -0.4), at(weeks + 0.4, 7.4), at(-0.4, 7.4)];
const drop = ([x, y]) => [x, y + 9];

// Beacon above the busiest day
const bc = cells.find((c) => c.date === best.date);
const [bx, by] = at(bc.w + 0.5, bc.d + 0.5);
const bestLabel = `${+best.date.slice(8)} ${MONTHS[+best.date.slice(5, 7) - 1]}`;
const beacon = !best.count ? "" :
  `<g class="late"><rect class="beam" x="${n(bx - 3)}" y="0" width="6" height="${n(by)}" fill="url(#beam)"/></g>`;

// ───────────────────────── sky ──────────────────────────
let stars = "";
for (let i = 0; i < 90; i++) {
  const x = rnd() * W, y = rnd() * (150 + x * 0.12);
  if (x > 100 && x < 395 && y > 24 && y < 74) continue; // keep the title clear
  stars += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(0.4 + rnd() * 0.9)}"${rnd() > 0.5 ? ` class="k" style="animation-delay:-${n(rnd() * 5)}s"` : ` opacity="${n(0.25 + rnd() * 0.5)}"`}/>`;
}

// ─────────────────── badminton rally ────────────────────
const RALLY = 5.2; // seconds, there and back
const A = [62, 150], B = [846, 236];
const splines = `calcMode="spline" keySplines=".12 .5 .6 .92;0 0 1 1"`;
const loop = `dur="${RALLY}s" repeatCount="indefinite"`;
const shuttle =
  `<path d="M-1-2.6L-14-7Q-16 0-14 7L-1 2.6Z" fill="#f4f7ff" opacity=".95"/><path d="M-2-1.3L-14-3.4M-2 0H-15M-2 1.3L-14 3.4M-8.5-5V5" stroke="#8f9bd6" stroke-width=".7" fill="none"/>` +
  `<path d="M-1.5-3Q5-3 5 0T-1.5 3Z" fill="#fff"/><path d="M-1.5-3v6" stroke="#00c9ff" stroke-width="1.6"/>`;
const leg = (path, begin) =>
  `<g opacity="0"><animate attributeName="opacity" values="1;0" keyTimes="0;.5" calcMode="discrete" ${loop} begin="${begin}s"/>` +
  `<path d="${path}" pathLength="100" fill="none" stroke="url(#trail)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="16 300" stroke-dashoffset="16"><animate attributeName="stroke-dashoffset" values="16;-83;-83" keyTimes="0;.5;1" ${splines} ${loop} begin="${begin}s"/></path>` +
  `<g>${shuttle}<animateMotion path="${path}" rotate="auto" keyPoints="0;1;1" keyTimes="0;.5;1" ${splines} ${loop} begin="${begin}s"/></g></g>`;
const racket = ([x, y], flip, begin) =>
  `<g transform="translate(${x} ${y}) scale(${flip} 1)"><circle r="5" fill="none" stroke="#5ff0ff" stroke-width="1.5" opacity="0"><animate attributeName="r" values="4;30;30" keyTimes="0;.12;1" ${loop} begin="${begin}s"/><animate attributeName="opacity" values=".9;0;0" keyTimes="0;.12;1" ${loop} begin="${begin}s"/></circle>` +
  `<g transform="translate(-22 46)"><g><animateTransform attributeName="transform" type="rotate" values="8;34;-26;-26;8" keyTimes="0;.06;.3;.92;1" ${loop} begin="${begin}s"/>` +
  `<path d="M0 0V-24" stroke="#c9d2ff" stroke-width="2"/><path d="M0 10V-3" stroke="#a855f7" stroke-width="4.5" stroke-linecap="round"/>` +
  `<ellipse cy="-39" rx="11.5" ry="15" fill="#8e2de2" fill-opacity=".18" stroke="#5ff0ff" stroke-width="2"/>` +
  `<path d="M-6-51V-27M0-54V-24M6-51V-27M-10-46H10M-11-39H11M-10-32H10" stroke="#c9d2ff" stroke-width=".6" opacity=".7"/></g></g></g>`;
const rally =
  leg(`M${A}Q470 -75 ${B}`, 0) + leg(`M${B}Q430 5 ${A}`, RALLY / 2) + racket(A, 1, 0) + racket(B, -1, RALLY / 2);

// ───────────────────────── text ─────────────────────────
const stat = (x, value, label) =>
  `<g transform="translate(${x} 428)"><text class="num">${value}</text><text class="lab" y="18">${label}</text></g>`;

const face = (id, a, b) =>
  `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="ti de">
<title id="ti">Contribution city for ${user}</title>
<desc id="de">${total} contributions in the last year, drawn as a night city with one tower per active day, while a shuttlecock is rallied across the sky.</desc>
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#070817"/><stop offset=".55" stop-color="#150d3a"/><stop offset="1" stop-color="#0a0b1e"/></linearGradient>
<radialGradient id="haze"><stop stop-color="#8e2de2" stop-opacity=".5"/><stop offset="1" stop-color="#4a00e0" stop-opacity="0"/></radialGradient>
<radialGradient id="moon" cx=".38" cy=".35"><stop stop-color="#fff"/><stop offset="1" stop-color="#b9b4f5"/></radialGradient>
<linearGradient id="beam" x2="0" y2="1"><stop stop-color="#5ff0ff" stop-opacity="0"/><stop offset="1" stop-color="#5ff0ff" stop-opacity=".85"/></linearGradient>
<linearGradient id="trail" gradientUnits="userSpaceOnUse" x2="${W}"><stop stop-color="#a855f7"/><stop offset="1" stop-color="#5ff0ff"/></linearGradient>
<linearGradient id="edge" x2="1"><stop stop-color="#8e2de2"/><stop offset="1" stop-color="#00c9ff"/></linearGradient>
${face("f0", "#4b2bb8", "#1c1250")}${face("f1", "#7426c9", "#241052")}${face("f2", "#2456d6", "#1a1560")}${face("f3", "#00a6dc", "#1d1a78")}
${face("r0", "#2d1a7a", "#110b35")}${face("r1", "#48158a", "#160a38")}${face("r2", "#16368f", "#100d40")}${face("r3", "#006a9e", "#120f4c")}
<clipPath id="card"><rect width="${W}" height="${H}" rx="16"/></clipPath>
</defs>
<style>
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;fill:#c9d2ff}
.h{font-size:19px;font-weight:700;letter-spacing:4px;fill:#fff}.sub{font-size:12px;fill:#a5a9dc}
.num{font-size:26px;font-weight:700;fill:#fff}.lab{font-size:11px;fill:#a5a9dc}.m text{font-size:9px;letter-spacing:1px;fill:#8b8fc9}
.t{fill:var(--c);transform:translateY(var(--h));animation:rt 1.1s var(--d) cubic-bezier(.2,1.3,.4,1) backwards,wt 9s calc(var(--d) + 3s) ease-in-out infinite}
.s{animation:rs 1.1s var(--d) cubic-bezier(.2,1.3,.4,1) backwards,ws 9s calc(var(--d) + 3s) ease-in-out infinite}
@keyframes rt{from{transform:translateY(0)}}
@keyframes rs{from{transform:scaleY(0)}}
@keyframes wt{0%,26%,100%{transform:translateY(var(--h));fill:var(--c)}8%{transform:translateY(calc(var(--h)*.5))}16%{transform:translateY(calc(var(--h)*1.18));fill:#fff}}
@keyframes ws{0%,26%,100%{transform:scaleY(1)}8%{transform:scaleY(.5)}16%{transform:scaleY(1.18)}}
.k{animation:tw 5s ease-in-out infinite}@keyframes tw{0%,100%{opacity:.9}50%{opacity:.15}}
.b{animation:tw 3.5s steps(2) infinite}
.beam{animation:bm 3s ease-in-out infinite}@keyframes bm{50%{opacity:.35}}
.late{animation:in 1s 3.6s backwards}@keyframes in{from{opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.r{display:none}}
</style>
<g clip-path="url(#card)">
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<g fill="#fff">${stars}</g>
<ellipse cx="560" cy="300" rx="480" ry="190" fill="url(#haze)"/>
<circle cx="640" cy="92" r="62" fill="#b9b4f5" opacity=".08"/><circle cx="640" cy="92" r="44" fill="#b9b4f5" opacity=".1"/>
<circle cx="640" cy="92" r="30" fill="url(#moon)"/><g fill="#8f88dc" opacity=".35"><circle cx="630" cy="84" r="5"/><circle cx="649" cy="99" r="7"/><circle cx="634" cy="106" r="3"/></g>
<polygon points="${pts(slab[3], slab[2], drop(slab[2]), drop(slab[3]))}" fill="#1b1450"/>
<polygon points="${pts(slab[1], slab[2], drop(slab[2]), drop(slab[1]))}" fill="#120d38"/>
<polygon points="${pts(...slab)}" fill="#0f0c2c"/>
<polyline points="${pts(slab[3], slab[2], slab[1])}" fill="none" stroke="url(#edge)" stroke-width="1.5"/>
<g fill="#1d1847">${plots}</g>
<g class="m">${months}</g>
${beacon}${towers}
<g class="r">${rally}</g>
<text class="h" x="110" y="46">CONTRIBUTION CITY</text><text class="sub" x="110" y="66">each tower is one day of contributions</text>
${stat(36, total, "past year")}${stat(136, active, "active days")}${stat(246, streak, "longest streak")}${stat(376, best.count, `best day, ${bestLabel}`)}
</g>
<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="15.5" fill="none" stroke="url(#edge)" stroke-opacity=".55" stroke-width="1.5"/>
</svg>
`;

await mkdir(dirname(out), { recursive: true });
await writeFile(out, svg);
console.log(`${out}: ${days.length} days, ${total} contributions, ${(svg.length / 1024).toFixed(0)} KB`);
