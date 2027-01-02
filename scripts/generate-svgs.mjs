#!/usr/bin/env node
/**
 * AUXUWA GitHub Profile Hardware Telemetry Rack SVG Generator (Dark Lab Edition)
 * Zero dependencies · Node 20+ native fetch
 *
 * Generates:
 *   - assets/rack-metrics.svg (900x184 dark-only 19" instrument rack module
 *     visually matched to the pixelcore CRT oscilloscope bench loop above it)
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/generate-svgs.mjs
 *   (In GitHub Actions, GITHUB_TOKEN is injected automatically.)
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ASSETS = resolve(ROOT, 'assets');
mkdirSync(ASSETS, { recursive: true });

const LOGIN = process.env.GITHUB_USER || 'AUXUWA';
const TOKEN = process.env.GITHUB_TOKEN || '';

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/* ============================================================================
   1. Fetch Live GitHub Telemetry (Public Repos + 52-Week Calendar)
   ============================================================================ */

async function fetchStats() {
  if (!TOKEN) {
    throw new Error('GITHUB_TOKEN is required to fetch live GraphQL metrics.');
  }
  const query = `
    query($login: String!) {
      user(login: $login) {
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          totalCount
          nodes {
            name
            stargazerCount
            languages(first: 8, orderBy: {field: SIZE, direction: DESC}) {
              edges {
                size
                node { name color }
              }
            }
          }
        }
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'AUXUWA-profile-generator',
    },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  if (!res.ok) {
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data.user;
  const repos = user.repositories.nodes;
  const publicRepos = user.repositories.totalCount;
  const totalStars = repos.reduce((acc, r) => acc + (r.stargazerCount || 0), 0);

  const calendar = user.contributionsCollection.contributionCalendar;
  const totalContributions = calendar.totalContributions;
  const days = calendar.weeks.flatMap((w) => w.contributionDays);
  const activeDays = days.filter((d) => d.contributionCount > 0).length;

  let longestStreak = 0;
  let curStreak = 0;
  for (const d of days) {
    if (d.contributionCount > 0) {
      curStreak += 1;
      if (curStreak > longestStreak) longestStreak = curStreak;
    } else {
      curStreak = 0;
    }
  }

  // Last 52 weekly totals
  const rawWeeks = calendar.weeks.slice(-52);
  const weeklyTotals = rawWeeks.map((w) => ({
    total: w.contributionDays.reduce((s, d) => s + d.contributionCount, 0),
    start: w.contributionDays[0]?.date || '',
  }));

  // Log-normalized language weighting per repo so vendored STM32 HAL/LVGL C blobs
  // and startup Assembly files don't drown out Verilog / Rust / Dart / Python / JS.
  const IGNORE_LANGS = new Set([
    'Makefile',
    'Linker Script',
    'Batchfile',
    'FreeMarker',
    'PowerShell',
    'Shell',
    'CMake',
    'HTML',
    'Assembly',
  ]);
  const langScore = new Map();
  for (const repo of repos) {
    if (repo.name === LOGIN) continue;
    const edges = repo.languages?.edges || [];
    for (const e of edges) {
      const name = e.node?.name;
      if (!name || IGNORE_LANGS.has(name) || e.size < 400) continue;
      const weight = Math.log10(e.size + 10);
      langScore.set(name, (langScore.get(name) || 0) + weight);
    }
  }

  // Unified Hardware Lab LED Palette (matching crt-bench.gif P31 / Cyan / Tungsten Amber)
  const LANG_LED = {
    C: { on: '#38b6ec', hi: '#7cd8ff', dim: '#0d2633' },
    Python: { on: '#34d9a3', hi: '#6df2c4', dim: '#0b261e' },
    Dart: { on: '#56c4f5', hi: '#a3e4ff', dim: '#0f2836' },
    JavaScript: { on: '#f7ae54', hi: '#ffe1a8', dim: '#2e1d0a' },
    Rust: { on: '#e0822d', hi: '#f7ae54', dim: '#2c1708' },
    Verilog: { on: '#2dd4bf', hi: '#99f6e4', dim: '#0a2925' },
    'C++': { on: '#7cd8ff', hi: '#c9f0ff', dim: '#112a36' },
  };

  const sortedLangs = [...langScore.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const sumScore = sortedLangs.reduce((s, [, v]) => s + v, 0) || 1;
  const languages = sortedLangs.map(([name, val]) => ({
    name,
    pct: (val / sumScore) * 100,
    led: LANG_LED[name] || { on: '#34d9a3', hi: '#6df2c4', dim: '#0c261f' },
  }));

  const latestDate = days.at(-1)?.date || new Date().toISOString().slice(0, 10);

  return {
    publicRepos,
    totalStars,
    totalContributions,
    activeDays,
    longestStreak,
    weeklyTotals,
    languages,
    latestDate,
  };
}

/* ============================================================================
   2. Render Unified Dark Hardware Lab Instrument Rack (900 x 184)
      Matches pixelcore crt-bench.gif palette, bevels, phosphor glass & amber LEDs
   ============================================================================ */

function renderScrew(cx, cy) {
  return `
    <rect x="${cx - 4}" y="${cy - 4}" width="8" height="8" fill="#0d1116" shape-rendering="crispEdges"/>
    <rect x="${cx - 3}" y="${cy - 3}" width="6" height="6" fill="#2a3542" shape-rendering="crispEdges"/>
    <rect x="${cx - 3}" y="${cy - 3}" width="5" height="1" fill="#4f6176" shape-rendering="crispEdges"/>
    <rect x="${cx - 2}" y="${cy}" width="4" height="1" fill="#10161d" shape-rendering="crispEdges"/>
  `;
}

function renderRackMetrics(stats) {
  const W = 900;
  const H = 184;
  const MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

  // ---- Bay 2: 52-Week CRT Spectrum Analyzer Bars ----
  const weeks = stats.weeklyTotals;
  const maxWeek = Math.max(...weeks.map((w) => w.total), 1);
  let peakIdx = 0;
  for (let i = 0; i < weeks.length; i++) {
    if (weeks[i].total >= weeks[peakIdx].total) peakIdx = i;
  }
  const peakWeek = weeks[peakIdx] || { total: 0, start: '' };
  const peakLabel = peakWeek.start ? peakWeek.start.slice(0, 7) : 'PEAK';

  const specX = 324;
  const specY = 48;
  const specW = 286;
  const specH = 92;
  const barStep = 5.5;
  const barW = 4;

  // Etched CRT graticule inside Spectrum Analyzer
  let specGraticule = '';
  for (let gy = specY + 18; gy < specY + specH; gy += 18) {
    specGraticule += `<line x1="${specX + 2}" y1="${gy}" x2="${specX + specW - 2}" y2="${gy}" stroke="#0f2b23" stroke-width="1" stroke-dasharray="2 3" shape-rendering="crispEdges"/>`;
  }
  for (let gx = specX + 36; gx < specX + specW - 4; gx += 36) {
    specGraticule += `<line x1="${gx}" y1="${specY + 2}" x2="${gx}" y2="${specY + specH - 2}" stroke="#0f2b23" stroke-width="1" stroke-dasharray="2 3" shape-rendering="crispEdges"/>`;
  }

  let specBars = '';
  weeks.forEach((w, i) => {
    const x = Math.round(specX + 4 + i * barStep);
    const ratio = w.total > 0 ? Math.pow(w.total / maxWeek, 0.58) : 0;
    const h = w.total > 0 ? Math.max(4, Math.round(ratio * (specH - 18))) : 2;
    const y = specY + specH - 4 - h;
    const isPeak = i === peakIdx && w.total > 0;

    if (w.total === 0) {
      specBars += `<rect x="${x}" y="${specY + specH - 6}" width="${barW}" height="2" fill="#102b23" shape-rendering="crispEdges"/>`;
    } else if (isPeak) {
      // Peak week highlighted in warm tungsten amber (matching 3.3V PSU & TRIG LED)
      specBars += `
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="#e0822d" shape-rendering="crispEdges"/>
        <rect x="${x}" y="${y}" width="${barW}" height="3" fill="#ffe1a8" shape-rendering="crispEdges"/>
      `;
    } else {
      const fill = ratio > 0.55 ? '#34d9a3' : ratio > 0.25 ? '#209973' : '#14664d';
      const cap = ratio > 0.55 ? '#bfffdf' : '#6df2c4';
      specBars += `
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${fill}" shape-rendering="crispEdges"/>
        <rect x="${x}" y="${y}" width="${barW}" height="2" fill="${cap}" shape-rendering="crispEdges"/>
      `;
    }
  });

  // ---- Bay 3: Segmented LED Logic Bus Language Meters ----
  const busX = 648;
  const busY = 50;
  const segCount = 16;
  const segW = 5;
  const segGap = 2;
  const segStartX = busX + 74;

  const langRows = stats.languages
    .map((l, idx) => {
      const ry = busY + idx * 17;
      const pctText = `${Math.round(l.pct)}%`;
      const litSegs = Math.max(1, Math.round((l.pct / 50) * segCount));
      const clampedLit = Math.min(segCount, litSegs);

      let segs = '';
      for (let s = 0; s < segCount; s++) {
        const sx = segStartX + s * (segW + segGap);
        const active = s < clampedLit;
        const fill = active ? (s === clampedLit - 1 ? l.led.hi : l.led.on) : l.led.dim;
        segs += `<rect x="${sx}" y="${ry + 2}" width="${segW}" height="7" fill="${fill}" shape-rendering="crispEdges"/>`;
      }

      return `
        <text x="${busX + 6}" y="${ry + 9}" fill="#9eb4c9" font-family="${MONO}" font-size="10" font-weight="600">${esc(l.name)}</text>
        ${segs}
        <text x="${busX + 216}" y="${ry + 9}" text-anchor="end" fill="#6df2c4" font-family="${MONO}" font-size="10" font-weight="600">${pctText}</text>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="AUXUWA Hardware Lab Telemetry Rack — ${stats.totalContributions} commits, ${stats.publicRepos} repos, ${stats.totalStars} stars">
  <defs>
    <!-- Unified dark brushed steel rack faceplate with subtle cool-left CRT / warm-right lamp ambient spill -->
    <linearGradient id="rackChassis" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#19232c"/>
      <stop offset="48%" stop-color="#1c242e"/>
      <stop offset="100%" stop-color="#25211c"/>
    </linearGradient>
    <linearGradient id="rackTopBevel" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#314c4a"/>
      <stop offset="55%" stop-color="#3b4958"/>
      <stop offset="100%" stop-color="#5e4b35"/>
    </linearGradient>
    <linearGradient id="crtGlass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#050e0c"/>
      <stop offset="100%" stop-color="#081713"/>
    </linearGradient>
    <filter id="p31Glow" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="1.4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <filter id="amberGlow" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="1.3" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>

  <!-- Bench Dark Surround -->
  <rect width="${W}" height="${H}" fill="#0c1014" shape-rendering="crispEdges"/>

  <!-- 19-Inch Rack-Mount Cast Steel Outer Chassis -->
  <rect x="2" y="2" width="${W - 4}" height="${H - 4}" fill="url(#rackChassis)" stroke="#2e3b49" stroke-width="2" shape-rendering="crispEdges"/>
  <!-- Top Lit Metallic Bevel (catches CRT green left + tungsten lamp warm right) -->
  <rect x="4" y="4" width="${W - 8}" height="2" fill="url(#rackTopBevel)" shape-rendering="crispEdges"/>
  <!-- Bottom Shadow Lip -->
  <rect x="4" y="${H - 6}" width="${W - 8}" height="2" fill="#0d1218" shape-rendering="crispEdges"/>

  <!-- Left & Right Rack Ears with Mounting Slots -->
  <rect x="4" y="6" width="14" height="${H - 12}" fill="#141b23" shape-rendering="crispEdges"/>
  <rect x="${W - 18}" y="6" width="14" height="${H - 12}" fill="#1b1916" shape-rendering="crispEdges"/>
  <line x1="18" y1="6" x2="18" y2="${H - 6}" stroke="#0d1218" stroke-width="2" shape-rendering="crispEdges"/>
  <line x1="${W - 18}" y1="6" x2="${W - 18}" y2="${H - 6}" stroke="#0d1218" stroke-width="2" shape-rendering="crispEdges"/>
  ${renderScrew(11, 22)}
  ${renderScrew(11, H - 22)}
  ${renderScrew(W - 11, 22)}
  ${renderScrew(W - 11, H - 22)}

  <!-- Subtle Horizontal Brushed Titanium Scanlines on Faceplate -->
  <line x1="20" y1="28" x2="${W - 20}" y2="28" stroke="#25313e" stroke-width="1" shape-rendering="crispEdges"/>
  <line x1="20" y1="29" x2="${W - 20}" y2="29" stroke="#10161d" stroke-width="1" shape-rendering="crispEdges"/>

  <!-- ========================================================================
       BAY 1: UNIT-02 // COUNTER (Live Digital Telemetry Readout)
       ======================================================================== -->
  <g>
    <!-- Silkscreen Header & Status LEDs -->
    <rect x="30" y="13" width="6" height="6" fill="#34d9a3" filter="url(#p31Glow)" shape-rendering="crispEdges"/>
    <rect x="40" y="13" width="6" height="6" fill="#f7ae54" filter="url(#amberGlow)" shape-rendering="crispEdges"/>
    <text x="54" y="19" fill="#9fb5cc" font-family="${MONO}" font-size="10" font-weight="700" letter-spacing="1.2">UNIT-02 // COUNTER</text>
    <text x="298" y="19" text-anchor="end" fill="#5e748b" font-family="${MONO}" font-size="9" font-weight="600">12M PUBLIC</text>

    <!-- Recessed Phosphor Glass Bezel -->
    <rect x="28" y="38" width="272" height="114" fill="#0d141b" stroke="#27393b" stroke-width="1" shape-rendering="crispEdges"/>
    <rect x="31" y="41" width="266" height="108" fill="url(#crtGlass)" stroke="#174036" stroke-width="1" shape-rendering="crispEdges"/>
    <!-- Inner 2x2 Graticule Crosshair -->
    <line x1="164" y1="44" x2="164" y2="146" stroke="#0f2b23" stroke-width="1" stroke-dasharray="2 3" shape-rendering="crispEdges"/>
    <line x1="34" y1="95" x2="294" y2="95" stroke="#0f2b23" stroke-width="1" stroke-dasharray="2 3" shape-rendering="crispEdges"/>

    <!-- Cell 1: Commits (12M) -->
    <text x="42" y="57" fill="#469e82" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">COMMITS · 12M</text>
    <text x="42" y="84" fill="#6df2c4" font-family="${MONO}" font-size="25" font-weight="700" filter="url(#p31Glow)">${stats.totalContributions}</text>

    <!-- Cell 2: Public Repos -->
    <text x="176" y="57" fill="#469e82" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">PUBLIC REPOS</text>
    <text x="176" y="84" fill="#bfffdf" font-family="${MONO}" font-size="25" font-weight="700" filter="url(#p31Glow)">${stats.publicRepos}</text>

    <!-- Cell 3: Total Stars (Warm Tungsten Amber Readout) -->
    <text x="42" y="111" fill="#b37738" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">TOTAL STARS</text>
    <text x="42" y="138" fill="#f7ae54" font-family="${MONO}" font-size="25" font-weight="700" filter="url(#amberGlow)">${stats.totalStars}</text>

    <!-- Cell 4: Active Days & Streak (Oscilloscope Cyan Readout) -->
    <text x="176" y="111" fill="#3a8eb5" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">ACTIVE / STREAK</text>
    <text x="176" y="138" fill="#7cd8ff" font-family="${MONO}" font-size="21" font-weight="700">${stats.activeDays}d<tspan fill="#38b6ec" font-size="13"> / ${stats.longestStreak}d</tspan></text>
  </g>

  <!-- Vertical Module Divider 1 -->
  <line x1="310" y1="34" x2="310" y2="${H - 12}" stroke="#0d1218" stroke-width="2" shape-rendering="crispEdges"/>
  <line x1="312" y1="34" x2="312" y2="${H - 12}" stroke="#283542" stroke-width="1" shape-rendering="crispEdges"/>

  <!-- ========================================================================
       BAY 2: SPEC // 52W ACTIVITY (Mini Phosphor CRT Spectrum Analyzer)
       ======================================================================== -->
  <g>
    <rect x="322" y="13" width="6" height="6" fill="#34d9a3" filter="url(#p31Glow)" shape-rendering="crispEdges"/>
    <text x="336" y="19" fill="#9fb5cc" font-family="${MONO}" font-size="10" font-weight="700" letter-spacing="1.2">SPEC // 52W ACTIVITY</text>
    <text x="614" y="19" text-anchor="end" fill="#f7ae54" font-family="${MONO}" font-size="9" font-weight="700">PEAK ${esc(peakLabel)} · ${peakWeek.total}</text>

    <!-- Recessed Spectrum CRT Glass -->
    <rect x="320" y="38" width="296" height="114" fill="#0d141b" stroke="#27393b" stroke-width="1" shape-rendering="crispEdges"/>
    <rect x="323" y="41" width="290" height="108" fill="url(#crtGlass)" stroke="#174036" stroke-width="1" shape-rendering="crispEdges"/>
    <!-- Subtle top-left CRT glass reflection hairline -->
    <line x1="326" y1="43" x2="378" y2="43" stroke="#6df2c4" stroke-opacity="0.22" stroke-width="1" shape-rendering="crispEdges"/>
    ${specGraticule}
    ${specBars}
    <!-- Baseline & Axis Readout -->
    <line x1="326" y1="${specY + specH - 3}" x2="${specX + specW - 2}" y2="${specY + specH - 3}" stroke="#1c4f41" stroke-width="1" shape-rendering="crispEdges"/>
    <text x="328" y="146" fill="#397a65" font-family="${MONO}" font-size="8" font-weight="600">-52W</text>
    <text x="468" y="146" text-anchor="middle" fill="#397a65" font-family="${MONO}" font-size="8" font-weight="600">-26W</text>
    <text x="608" y="146" text-anchor="end" fill="#6df2c4" font-family="${MONO}" font-size="8" font-weight="600">NOW</text>
  </g>

  <!-- Vertical Module Divider 2 -->
  <line x1="628" y1="34" x2="628" y2="${H - 12}" stroke="#0d1218" stroke-width="2" shape-rendering="crispEdges"/>
  <line x1="630" y1="34" x2="630" y2="${H - 12}" stroke="#3a332a" stroke-width="1" shape-rendering="crispEdges"/>

  <!-- ========================================================================
       BAY 3: BUS // LANG STACK (Recessed Segmented LED Logic Meters)
       ======================================================================== -->
  <g>
    <rect x="642" y="13" width="6" height="6" fill="#38b6ec" shape-rendering="crispEdges"/>
    <text x="656" y="19" fill="#b4a798" font-family="${MONO}" font-size="10" font-weight="700" letter-spacing="1.2">BUS // STACK</text>
    <text x="870" y="19" text-anchor="end" fill="#827769" font-family="${MONO}" font-size="9" font-weight="600">LOG-WEIGHTED</text>

    <!-- Recessed Logic Meter Bay -->
    <rect x="640" y="38" width="232" height="114" fill="#10151b" stroke="#36322b" stroke-width="1" shape-rendering="crispEdges"/>
    <rect x="643" y="41" width="226" height="108" fill="#090f14" stroke="#1e2730" stroke-width="1" shape-rendering="crispEdges"/>
    ${langRows}
  </g>

  <!-- Bottom Silkscreen Telemetry Footer Strip -->
  <text x="30" y="169" fill="#52677c" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">CH1: 4-OP FM · CH2: TELEMETRY BUS · GITHUB ACTIONS AUTO-SYNC</text>
  <text x="870" y="169" text-anchor="end" fill="#7d7263" font-family="${MONO}" font-size="9" font-weight="600" letter-spacing="0.8">SYNCED ${esc(stats.latestDate)}</text>
</svg>
`;
}

/* ============================================================================
   3. Main
   ============================================================================ */

const stats = await fetchStats();
const rackSvg = renderRackMetrics(stats);
writeFileSync(resolve(ASSETS, 'rack-metrics.svg'), rackSvg, 'utf8');

console.log(
  `Generated assets/rack-metrics.svg for ${LOGIN}: ` +
    `${stats.totalContributions} contributions, ${stats.publicRepos} public repos, ${stats.totalStars} stars, ` +
    `top langs: ${stats.languages.map((l) => `${l.name} ${Math.round(l.pct)}%`).join(', ')}`
);
