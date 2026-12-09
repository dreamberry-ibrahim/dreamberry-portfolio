# StockSage — Agentic Stock Research on Base

**StockSage is an AI research agent for tokenized stocks on Base.** It reads live
Chainlink NAV feeds and on-chain supply for Coinbase-issued tokenized stocks on
Base mainnet, scores every name with a transparent, deterministic rulebook, and
builds a model portfolio in which **every pick — and every rejection — is
explained in plain English**.

Built for the **Base Stocks Maxxing Season**, *Agentic Stock Finance* track,
by DreamBerry ([@DreamBerryHQ](https://x.com/DreamBerryHQ)).

🔗 **Live demo:** https://dreamberry-ibrahim.github.io/dreamberry-portfolio/stocksage/

## What it does

1. **Research** — The universe is the 12 most relevant Coinbase-issued tokenized
   stocks on Base (AAPLc, MSFTc, NVDAc, INTCc, AMZNc, GOOGLc, METAc, TSLAc,
   MSTRc, CRCLc, SPCXc, ANTc), sourced from the official
   [Base Tokenized Stocks API](https://docs.base.org/sdks/tokenized-stocks/overview).
   Prices are each token's **Chainlink NAV feed on Base mainnet**, read live in
   the browser via public JSON-RPC; on-chain footprint = total supply × NAV.
2. **Score** — Four transparent factors (0–10 each): Momentum (3-month return),
   Stability (30-day volatility, inverted), Range (position in the 52-week
   range), and Footprint (on-chain size, log-scaled).
3. **Constrain** — The user's risk profile (Conservative / Balanced / Bold)
   sets factor weights, the equity vs. test-USDC split, a per-position cap, a
   volatility ceiling, and a minimum score. Private companies without public
   price history (SpaceX, Anthropic) are excluded from Conservative plans and
   hard-capped elsewhere.
4. **Explain** — Every holding and every rejection gets a written reason
   generated from its own numbers. The full reasoning trace is shown live.
5. **Anchor (optional)** — The finished plan's SHA-256 fingerprint can be
   anchored on **Base Sepolia testnet** from a visitor's own wallet as a
   timestamped record. It moves no funds and buys nothing.

## What it deliberately does NOT do

- **No trading.** StockSage never buys, sells, routes, or executes anything.
  (This also keeps it clear of the Quest's exclusion for projects that enable
  trading for US users.)
- **No custody, no wallet required** to run the agent.
- **No financial advice.** Outputs are hypothetical research models,
  denominated in test USDC.

## Data honesty

- Live values are badged **LIVE**; anything the browser could not refresh is
  badged **SNAP** and comes from the bundled snapshot (`data.js`) pulled on
  **Dec 9, 2026** from the Tokenized Stocks API + Chainlink feeds, with market
  history (momentum / volatility / 52-week range) from Yahoo Finance daily
  closes through Dec 8, 2026.
- NAV is a Chainlink **reference value**, not a bid/ask or execution price,
  and can be stale outside market hours — the app shows feed timestamps in
  its data layer and never presents NAV as a tradable quote.
- One universe candidate (SNDKc) was **dropped during the build** because its
  Chainlink NAV (~$693) could not be reconciled with SanDisk's public market
  price (~$90) — unverifiable data does not ship.

## Tech

Zero-dependency static web app (HTML/CSS/vanilla JS). JSON-RPC reads against
`mainnet.base.org` with a PublicNode fallback. Runs from any static host —
this repo is plain files; open `index.html` via any static server.

## Files

- `index.html`, `styles.css`, `app.js` — the app
- `data.js` — the Dec 9, 2026 data snapshot (real API/RPC values)
- `contracts/ANCHOR.md` — how the Base Sepolia fingerprint anchor works

## Disclaimer

Educational demo for a builder competition. Not financial advice, not an
offer or solicitation, and not affiliated with or endorsed by Base, Coinbase,
Chainlink, Yahoo, or any issuer named. Tokenized stocks are Coinbase-issued
tokens on Base; a token does not by itself grant shareholder rights in the
underlying company — see each token's prospectus via the Tokenized Stocks API.

## License

MIT — see `LICENSE`.
