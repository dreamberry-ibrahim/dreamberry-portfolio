# The Base Sepolia fingerprint anchor

StockSage's optional anchor lets any visitor timestamp a finished model
portfolio on-chain — without moving funds, without a custom contract, and
without StockSage ever touching a key.

## How it works

1. When a plan is generated, the app computes a **SHA-256 fingerprint** of the
   canonical plan JSON (risk profile, goal, horizon, holdings + weights,
   reserve) using `crypto.subtle`.
2. Pressing **“Anchor on Base Sepolia (testnet)”** asks the visitor's wallet
   to switch to Base Sepolia (chain id 84532).
3. The app sends a **0-value transaction from the visitor's address to
   itself** whose calldata is the UTF-8 hex of `STOCKSAGE:<fingerprint>`.
4. The resulting transaction hash is displayed with a link to
   `sepolia.basescan.org`, where anyone can decode the input data and verify
   the fingerprint and its block timestamp.

## Why testnet, why self-transfer

- The portfolio itself is a research model over **mainnet** data; anchoring is
  a rehearsal of the record-keeping step, so it belongs on the free testnet.
- A self-transfer needs no deployed contract, no approvals, and no token
  allowances — the smallest possible on-chain footprint for a timestamp.
- Test ETH for Base Sepolia is free from public faucets, so the feature costs
  visitors nothing and StockSage needs no funded wallet of its own.

## Verification

Given a plan JSON (the app's “Copy portfolio JSON” button), recompute its
SHA-256 over the canonical string the app uses, then compare it with the
calldata of the anchor transaction on Sepolia Basescan. If they match, the
plan existed, unchanged, no later than that block.
