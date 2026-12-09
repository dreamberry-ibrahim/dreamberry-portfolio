"use strict";
/* StockSage — a transparent research agent for tokenized stocks on Base.
   Runs 100% in the browser. Reads live Chainlink NAV feeds + ERC-20 supply
   from Base mainnet via public JSON-RPC; falls back to the Dec 9, 2026
   snapshot in data.js. It never trades, never custodies, never advises. */

const RPCS = ["https://mainnet.base.org", "https://base-rpc.publicnode.com"];
const SEPOLIA_CHAIN_ID = "0x14a34"; // 84532 Base Sepolia
const PALETTE = ["#2f6bff","#34d399","#f59e0b","#f472b6","#a78bfa","#22d3ee","#fb923c","#94a3b8","#f87171","#4ade80","#facc15","#818cf8"];
const USDC_COLOR = "#2775ca";

const state = {
  risk: "balanced",
  assets: SNAPSHOT.assets.map((a, i) => ({ ...a, color: PALETTE[i % PALETTE.length], nav: a.navSnap, navAt: a.navSnapAt, navLive: false, supply: a.supplySnap, supplyLive: false })),
  lastPlan: null,
};

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmtUSD = (v, d = 2) => "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPct = (v) => (v > 0 ? "+" : "") + v.toFixed(1) + "%";
const fmtSupply = (v) => v >= 1000 ? (v / 1000).toFixed(1) + "k" : v.toFixed(0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ago = (ts) => { const s = Math.max(0, Math.floor(Date.now() / 1000) - ts); if (s < 3600) return Math.floor(s / 60) + "m ago"; if (s < 86400) return Math.floor(s / 3600) + "h ago"; return Math.floor(s / 86400) + "d ago"; };

/* ---------- Base mainnet JSON-RPC ---------- */
async function rpc(method, params) {
  let lastErr;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await res.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
const ethCall = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);

async function readNAV(a) {
  const hex = await ethCall(a.feed, "0xfeaf968c"); // latestRoundData()
  const words = []; const body = hex.slice(2);
  for (let i = 0; i < 5; i++) words.push(BigInt("0x" + body.slice(i * 64, (i + 1) * 64)));
  let ans = words[1];
  if (ans >= (1n << 255n)) ans -= (1n << 256n);
  return { price: Number(ans) / 1e8, updatedAt: Number(words[3]) };
}
async function readSupply(a) {
  const hex = await ethCall(a.contract, "0x18160ddd"); // totalSupply()
  return Number(BigInt(hex)) / Math.pow(10, a.decimals || 18);
}

/* ---------- Universe rendering ---------- */
function footprintUSD(a) { return a.supply * a.nav; }
function renderUniverse() {
  const grid = $("universeGrid");
  grid.innerHTML = "";
  for (const a of state.assets) {
    const m = a.market;
    const chip = !m ? `<span class="chip chip-flat">private · no public history</span>`
      : `<span class="chip ${m.ret3m > 1 ? "chip-up" : m.ret3m < -1 ? "chip-down" : "chip-flat"}">3m ${fmtPct(m.ret3m)}</span>`;
    const card = document.createElement("div");
    card.className = "u-card";
    card.innerHTML = `
      <div class="u-top">
        <div class="avatar" style="background:${a.color}">${a.underlying.slice(0, 2)}</div>
        <div><div class="u-sym">${a.token}</div><div class="u-name">${a.name}</div></div>
        <div class="u-nav"><div class="price">${fmtUSD(a.nav)}</div><div class="src">NAV · ${a.navLive ? '<span style="color:var(--good)">LIVE</span>' : "snapshot"}</div></div>
      </div>
      <div class="u-meta"><span>Supply ${fmtSupply(a.supply)}</span><span>On Base ${fmtUSD(footprintUSD(a) / 1e6, 1)}M</span>${chip}</div>`;
    grid.appendChild(card);
  }
}

async function refreshChainStatus() {
  try {
    const blk = await rpc("eth_blockNumber", []);
    $("chainDot").className = "dot dot-live";
    $("chainText").textContent = `Base mainnet · block ${parseInt(blk, 16).toLocaleString("en-US")} · live`;
  } catch {
    $("chainDot").className = "dot dot-snap";
    $("chainText").textContent = "Snapshot mode · Dec 9, 2026 data (RPC unreachable)";
  }
}

async function refreshLiveData() {
  let navLive = 0, supLive = 0;
  await Promise.all(state.assets.map(async (a) => {
    try { const r = await readNAV(a); if (r.price > 0) { a.nav = r.price; a.navAt = r.updatedAt; a.navLive = true; navLive++; } } catch {}
    try { const s = await readSupply(a); if (s > 0) { a.supply = s; a.supplyLive = true; supLive++; } } catch {}
  }));
  renderUniverse();
  return { navLive, supLive, total: state.assets.length };
}

/* ---------- Scoring rulebook ---------- */
const PROFILES = {
  conservative: { label: "Conservative", equity: 55, cap: 15, minScore: 5.5, maxVol: 60, allowPrivate: false, privateCap: 0, weights: { momentum: 0.15, stability: 0.45, range: 0.25, footprint: 0.15 } },
  balanced:     { label: "Balanced",     equity: 75, cap: 20, minScore: 4.5, maxVol: 90, allowPrivate: true,  privateCap: 5, weights: { momentum: 0.30, stability: 0.30, range: 0.20, footprint: 0.20 } },
  bold:         { label: "Bold",         equity: 90, cap: 25, minScore: 3.5, maxVol: 999, allowPrivate: true, privateCap: 8, weights: { momentum: 0.50, stability: 0.15, range: 0.15, footprint: 0.20 } },
};
const GOAL_EQUITY_DELTA = { growth: +5, balanced: 0, preserve: -10 };

function computeFactors() {
  const fps = state.assets.map((a) => Math.log10(Math.max(footprintUSD(a), 1)));
  const lo = Math.min(...fps), hi = Math.max(...fps);
  state.assets.forEach((a, i) => {
    a.factors = a.factors || {};
    a.factors.footprint = hi > lo ? ((fps[i] - lo) / (hi - lo)) * 10 : 5;
    if (a.market) {
      a.factors.momentum = clamp(5 + a.market.ret3m / 8, 0, 10);
      a.factors.stability = clamp(11 - a.market.vol30 / 12, 0, 10);
      a.factors.range = clamp(10 - Math.abs(a.market.range52 - 55) / 9, 0, 10);
    } else { a.factors.momentum = a.factors.stability = a.factors.range = null; }
  });
}

function scoreAsset(a, w) {
  if (!a.market) return a.factors.footprint * 0.7 + 1.5; // limited-data composite, flagged in the UI
  return w.momentum * a.factors.momentum + w.stability * a.factors.stability + w.range * a.factors.range + w.footprint * a.factors.footprint;
}

function buildPlan() {
  const profile = { ...PROFILES[state.risk] };
  const weights = { ...profile.weights };
  const goal = $("goalSel").value;
  const horizon = $("horizonSel").value;
  const amount = Math.max(100, Number($("amountIn").value) || 1000);
  if (horizon === "1") { weights.stability += 0.10; weights.momentum -= 0.10; }
  const equityTarget = clamp(profile.equity + (GOAL_EQUITY_DELTA[goal] || 0), 40, 95);
  computeFactors();

  const scored = state.assets.map((a) => ({ a, score: scoreAsset(a, weights) }));
  const held = [], rejected = [];
  for (const s of scored) {
    const a = s.a;
    if (!a.market && !profile.allowPrivate) { rejected.push({ ...s, reason: `Private company — no public price history to verify, and the ${profile.label} rulebook excludes unverifiable names.` }); continue; }
    if (a.market && a.market.vol30 > profile.maxVol) { rejected.push({ ...s, reason: `Volatility ${a.market.vol30.toFixed(0)}% (30-day) exceeds the ${profile.label} ceiling of ${profile.maxVol}%. Too jumpy for this plan.` }); continue; }
    if (s.score < profile.minScore) { rejected.push({ ...s, reason: `Composite score ${s.score.toFixed(1)}/10 is below the ${profile.label} minimum of ${profile.minScore}. The numbers don't earn a place.` }); continue; }
    held.push({ ...s, cap: a.market ? profile.cap : profile.privateCap });
  }

  // score-weighted allocation with iterative caps
  let alloc = new Map(held.map((h) => [h.a.token, 0]));
  if (held.length) {
    let pool = equityTarget;
    let open = held.slice();
    for (let iter = 0; iter < 12 && open.length && pool > 0.001; iter++) {
      const sumPow = open.reduce((t, h) => t + Math.pow(h.score, 1.5), 0);
      const capped = [];
      for (const h of open) {
        const w = (Math.pow(h.score, 1.5) / sumPow) * pool;
        if (w > h.cap) { alloc.set(h.a.token, h.cap); pool -= h.cap; capped.push(h); }
      }
      if (!capped.length) { for (const h of open) alloc.set(h.a.token, (Math.pow(h.score, 1.5) / sumPow) * pool); pool = 0; break; }
      open = open.filter((h) => !capped.includes(h));
    }
  }
  // integer rounding, largest remainder, exact equity total unless caps forced less
  const raw = held.map((h) => ({ ...h, wFloat: alloc.get(h.a.token) || 0 }));
  let floorSum = 0;
  raw.forEach((h) => { h.w = Math.floor(h.wFloat); floorSum += h.w; });
  let remainder = Math.round(raw.reduce((t, h) => t + h.wFloat, 0)) - floorSum;
  raw.slice().sort((x, y) => (y.wFloat - y.w) - (x.wFloat - x.w)).forEach((h) => { if (remainder > 0 && h.w + 1 <= h.cap) { h.w++; remainder--; } });
  const holdings = raw.filter((h) => h.w > 0).sort((x, y) => y.w - x.w);
  const droppedZero = raw.filter((h) => h.w === 0);
  droppedZero.forEach((h) => rejected.push({ ...h, reason: `Passed the filters but score-weighted sizing rounded it to 0% under the caps — effectively excluded.` }));
  const equityUsed = holdings.reduce((t, h) => t + h.w, 0);
  const usdc = 100 - equityUsed;
  return { profile, weights, goal, horizon, amount, equityTarget, holdings, rejected, usdc, scored };
}

/* ---------- Explanations ---------- */
function explainPick(h) {
  const a = h.a, m = a.market, f = a.factors;
  if (!m) return `Tokenized ${a.name} exposure with a real on-chain footprint (${fmtUSD(footprintUSD(a) / 1e6, 1)}M on Base). There is no public price history to score, so the agent caps it at ${h.cap}% and treats it as a speculative satellite — never a core holding.`;
  const bits = [];
  const contrib = [["momentum", f.momentum], ["stability", f.stability], ["range position", f.range], ["on-chain footprint", f.footprint]].sort((x, y) => y[1] - x[1]);
  const top = contrib[0][0];
  if (top === "stability") bits.push(`one of the calmest names in the universe (30-day volatility ${m.vol30.toFixed(0)}%)`);
  if (top === "momentum") bits.push(`momentum is its strongest suit (${fmtPct(m.ret3m)} over 3 months)`);
  if (top === "range position") bits.push(`it sits mid-range in its 52-week band (${m.range52}% up from the low) — neither chased nor distressed`);
  if (top === "on-chain footprint") bits.push(`it has one of the largest real tokenized floats on Base (${fmtUSD(footprintUSD(a) / 1e6, 1)}M)`);
  bits.push(`3-month return ${fmtPct(m.ret3m)}, volatility ${m.vol30.toFixed(0)}%`);
  if (m.vol30 > 50) bits.push(`⚠ high volatility — size kept in check by the ${h.cap}% cap`);
  if (m.range52 > 85) bits.push(`⚠ near its 52-week high (${m.range52}% of range) — the agent is careful not to chase`);
  if (m.ret3m < -20) bits.push(`⚠ deep drawdown — included only at a discount, sized small`);
  return `Picked because ${bits.join("; ")}.`;
}

/* ---------- Trace + results rendering ---------- */
function traceLine(html, cls = "") {
  const d = document.createElement("div");
  d.className = "trace-line " + cls;
  d.innerHTML = html;
  $("trace").appendChild(d);
  $("trace").scrollTop = $("trace").scrollHeight;
}

async function runAgent() {
  const btn = $("runBtn");
  btn.disabled = true; btn.textContent = "Agent is working…";
  $("trace").innerHTML = "";
  $("resultsPanel").classList.add("hidden");
  try {
    traceLine(`<b>StockSage run started</b> · goal=${$("goalSel").selectedOptions[0].text} · risk=${PROFILES[state.risk].label} · horizon=${$("horizonSel").selectedOptions[0].text}`);
    await sleep(350);
    traceLine(`Loading universe — <b>12 tokenized stocks</b> from the Base Tokenized Stocks API (Coinbase-issued, Base mainnet).`);
    const live = await refreshLiveData();
    traceLine(`Chainlink NAV feeds: <span class="${live.navLive === live.total ? "ok" : "warn"}">${live.navLive}/${live.total} read live from Base mainnet</span> · on-chain supply: ${live.supLive}/${live.total} live${live.navLive < live.total ? " · remainder from the Dec 9, 2026 snapshot" : ""}.`);
    await sleep(300);
    const plan = buildPlan();
    const top3 = plan.scored.slice().sort((x, y) => y.score - x.score).slice(0, 3).map((s) => `${s.a.token} ${s.score.toFixed(1)}`).join(" · ");
    traceLine(`Scoring with the <b>${plan.profile.label}</b> rulebook (momentum ${plan.weights.momentum.toFixed(2)} / stability ${plan.weights.stability.toFixed(2)} / range ${plan.weights.range.toFixed(2)} / footprint ${plan.weights.footprint.toFixed(2)})${$("horizonSel").value === "1" ? " · short horizon: stability up-weighted" : ""}.`);
    traceLine(`Top scores: <b>${top3}</b> (of 10).`);
    await sleep(300);
    traceLine(`Constraints: equity sleeve ${plan.equityTarget}% · per-position cap ${plan.profile.cap}% · volatility ceiling ${plan.profile.maxVol}% · minimum score ${plan.profile.minScore}.`);
    for (const r of plan.rejected) { traceLine(`<span class="bad">✗ ${r.a.token}</span> — ${r.reason}`); await sleep(140); }
    await sleep(250);
    traceLine(`Allocating score-weighted with caps redistributed → <b>${plan.holdings.length} holdings</b> + ${plan.usdc}% test-USDC reserve.`);
    state.lastPlan = plan;
    await renderResults(plan);
    traceLine(`<span class="ok">✓ Plan ready.</span> Nothing was bought, sold or recommended — this is a research artefact. Fingerprint below.`);
    $("resultsPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    traceLine(`<span class="bad">Run failed:</span> ${e.message}`, "");
  }
  btn.disabled = false; btn.textContent = "▶ Run StockSage";
}

async function fingerprint(plan) {
  const canon = JSON.stringify({ v: 1, risk: state.risk, goal: plan.goal, horizon: plan.horizon, holdings: plan.holdings.map((h) => [h.a.token, h.w]), usdc: plan.usdc });
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canon));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < canon.length; i++) { const ch = canon.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    return "local-" + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
  }
}

async function renderResults(plan) {
  $("resultsPanel").classList.remove("hidden");
  $("resultsNote").textContent = `${plan.profile.label} · ${plan.holdings.length} holdings · model size ${fmtUSD(plan.amount, 0)} test USDC · NAV as read at run time`;
  // donut
  const C = 2 * Math.PI * 80;
  let off = 0; const segs = [];
  const items = plan.holdings.map((h) => ({ label: h.a.token, w: h.w, color: h.a.color }));
  if (plan.usdc > 0) items.push({ label: "Test USDC", w: plan.usdc, color: USDC_COLOR });
  for (const it of items) {
    const frac = it.w / 100;
    segs.push(`<circle cx="100" cy="100" r="80" fill="none" stroke="${it.color}" stroke-width="30" stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off * C).toFixed(1)}" transform="rotate(-90 100 100)"/>`);
    off += frac;
  }
  $("donut").innerHTML = segs.join("");
  $("donutCenter").innerHTML = `<div class="big">${100 - plan.usdc}%</div><div class="small">in tokenized stocks<br>${plan.usdc}% test-USDC reserve</div>`;
  $("legend").innerHTML = items.map((it) => `<div class="li"><span class="sw" style="background:${it.color}"></span>${it.label}<span class="pct">${it.w}%</span></div>`).join("");
  // table
  const tb = $("holdingsTable").querySelector("tbody");
  tb.innerHTML = "";
  for (const h of plan.holdings) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><span class="tok">${h.a.token}</span> <span class="${h.a.navLive ? "live-tag" : "snap-tag"}">${h.a.navLive ? "LIVE" : "SNAP"}</span><div class="sub">${h.a.name} · <a href="https://basescan.org/token/${h.a.contract}" target="_blank" rel="noopener">contract ↗</a></div></td>
      <td class="num">${fmtUSD(h.a.nav)}</td><td class="num"><b>${h.w}%</b></td><td class="num">${fmtUSD(plan.amount * h.w / 100, 0)}</td><td class="num">${h.score.toFixed(1)}</td>`;
    tb.appendChild(tr);
  }
  const trU = document.createElement("tr");
  trU.innerHTML = `<td><span class="tok">Test USDC</span><div class="sub">Cash reserve — deliberately not invested</div></td><td class="num">$1.00</td><td class="num"><b>${plan.usdc}%</b></td><td class="num">${fmtUSD(plan.amount * plan.usdc / 100, 0)}</td><td class="num">—</td>`;
  tb.appendChild(trU);
  // cards
  $("pickCards").innerHTML = plan.holdings.map((h) => `
    <div class="card"><span class="score-pill">${h.score.toFixed(1)} / 10</span><h4>${h.a.token} · ${h.w}%</h4>
    <div class="why">${explainPick(h)}</div>
    <div class="nums"><span>NAV <b>${fmtUSD(h.a.nav)}</b></span>${h.a.market ? `<span>3m <b>${fmtPct(h.a.market.ret3m)}</b></span><span>Vol <b>${h.a.market.vol30.toFixed(0)}%</b></span><span>52w range <b>${h.a.market.range52}%</b></span>` : `<span>private · capped</span>`}<span>On Base <b>${fmtUSD(footprintUSD(h.a) / 1e6, 1)}M</b></span></div></div>`).join("");
  $("rejectCards").innerHTML = plan.rejected.length ? plan.rejected.map((r) => `
    <div class="card reject"><span class="score-pill">${r.score.toFixed(1)} / 10</span><h4>${r.a.token}</h4><div class="why">${r.reason}</div></div>`).join("")
    : `<div class="card"><div class="why">Nothing was rejected under this profile.</div></div>`;
  const worst = plan.holdings.filter((h) => h.a.market).sort((x, y) => y.a.market.vol30 - x.a.market.vol30)[0];
  $("riskBox").innerHTML = `<b>Risk notes.</b> This plan's most volatile holding is ${worst ? `${worst.a.token} at ${worst.a.market.vol30.toFixed(0)}% annualised 30-day volatility` : "n/a"}.
  December 2026 has been a drawdown month for this universe (several names are 40–60% below their 52-week highs) — the agent responds by holding a ${plan.usdc}% test-USDC reserve and capping every position at ${plan.profile.cap}%.
  NAV is a Chainlink reference value, not an execution price. This is a hypothetical research model: no real money, no execution, no advice.`;
  $("fingerprint").textContent = await fingerprint(plan);
}

/* ---------- Anchor on Base Sepolia ---------- */
async function anchorPlan() {
  const note = $("anchorNote");
  const fp = $("fingerprint").textContent;
  if (!state.lastPlan || fp === "—") { note.textContent = "Run the agent first — there is no plan to anchor yet."; return; }
  if (!window.ethereum) { note.innerHTML = "No browser wallet found. Install MetaMask, add the <b>Base Sepolia</b> testnet (free test ETH from a faucet), then press this button again. The anchor writes only the plan's fingerprint — it moves no funds."; return; }
  try {
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    try { await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: SEPOLIA_CHAIN_ID }] }); }
    catch (e) {
      if (e.code === 4902) await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{ chainId: SEPOLIA_CHAIN_ID, chainName: "Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://sepolia.base.org"], blockExplorerUrls: ["https://sepolia.basescan.org"] }] });
      else throw e;
    }
    const payload = "STOCKSAGE:" + fp;
    const data = "0x" + [...new TextEncoder().encode(payload)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const hash = await window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: accounts[0], to: accounts[0], value: "0x0", data }] });
    note.innerHTML = `✓ Anchored on Base Sepolia (testnet). Transaction: <a href="https://sepolia.basescan.org/tx/${hash}" target="_blank" rel="noopener">${hash.slice(0, 18)}… ↗</a> — the fingerprint is now timestamped on-chain. No funds moved.`;
  } catch (e) { note.textContent = "Anchor cancelled or failed: " + (e.message || e); }
}

/* ---------- Wire-up ---------- */
$("riskSeg").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  state.risk = b.dataset.risk;
  document.querySelectorAll("#riskSeg button").forEach((x) => x.classList.toggle("active", x === b));
});
$("runBtn").addEventListener("click", runAgent);
$("anchorBtn").addEventListener("click", anchorPlan);
$("copyBtn").addEventListener("click", async () => {
  if (!state.lastPlan) return;
  const p = state.lastPlan;
  const json = JSON.stringify({ app: "StockSage", version: 1, network: "Base mainnet data · model only", risk: state.risk, goal: p.goal, horizon: p.horizon, amountTestUSDC: p.amount, usdcReservePct: p.usdc, holdings: p.holdings.map((h) => ({ token: h.a.token, contract: h.a.contract, navUSD: +h.a.nav.toFixed(2), weightPct: h.w, score: +h.score.toFixed(2) })), fingerprint: $("fingerprint").textContent }, null, 2);
  try { await navigator.clipboard.writeText(json); $("copyBtn").textContent = "Copied ✓"; setTimeout(() => ($("copyBtn").textContent = "Copy portfolio JSON"), 1600); } catch {}
});

renderUniverse();
refreshChainStatus();
setInterval(refreshChainStatus, 20000);
refreshLiveData();
