# NusaSol

Free, read-only **Solana Devnet Explorer** and **EVM → Solana** learning companion.

NusaSol is for a zero-budget builder moving from EVM testnets (NusaPump on GIWA Sepolia) to Solana Devnet. It needs no API keys, no wallet connect, and no paid RPC plan. Every number on screen comes from a live public RPC response. If that response fails, the UI shows the real error instead of mock chain data.

## Live Solana Devnet RPC

The browser talks directly to Solana’s public Devnet JSON-RPC endpoint:

```text
https://api.devnet.solana.com
```

That endpoint is free, CORS-enabled, and requires no key. NusaSol uses it for:

- **Devnet Pulse:** `getSlot` and `getEpochInfo`, plus the measured round-trip latency in milliseconds
- **Account lookup:** `getAccountInfo` with `jsonParsed` encoding
- **Recent activity:** `getSignaturesForAddress` (latest 8)
- **Transaction details:** `getTransaction` with `jsonParsed` encoding and `maxSupportedTransactionVersion: 0`, fetched only after **Show details** is opened
- **Wallet token accounts:** parsed SPL token accounts for the Token Program and Token-2022

Requests retry on network errors, HTTP 5xx, and HTTP 429 rate limits. The Pulse bar and lookup panel report those real statuses. Slot, balance, supply, and latency stay blank until a successful RPC reply arrives.

## Wallet token accounts: `getParsedTokenAccountsByOwner` → `getTokenAccountsByOwner`

Solana docs often show this wallet lookup:

```json
{
  "method": "getParsedTokenAccountsByOwner",
  "params": [
    "<wallet>",
    { "programId": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
    { "encoding": "jsonParsed" }
  ]
}
```

On the public Devnet endpoint, that method currently returns:

```json
{ "error": { "code": -32601, "message": "Method not found" } }
```

The same parsed account data is available from `getTokenAccountsByOwner` when the request asks for `jsonParsed` encoding:

```json
{
  "method": "getTokenAccountsByOwner",
  "params": [
    "<wallet>",
    { "programId": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
    { "encoding": "jsonParsed" }
  ]
}
```

NusaSol tries `getParsedTokenAccountsByOwner` first. If the public RPC says the method is missing, it falls back to `getTokenAccountsByOwner` + `jsonParsed` and still shows live mint addresses and token amounts. The lesson: a documented RPC method can be absent on a free public node, so a read-only explorer should detect that real error and use the equivalent method the node actually serves.

## What the app shows

- Live Pulse header: slot, epoch, epoch progress %, RPC latency, Refresh
- One-tap lookup for a Base58 wallet, SPL mint, or program ID
- Account type, SOL balance in SOL and lamports, owner program, executable flag, data size
- SPL mint details: decimals, live supply, mint authority, freeze authority
- Wallet details: SPL token accounts with readable names for known Devnet mints, plus the latest 8 Devnet signatures, with Explorer links
- Transaction details, loaded on demand: SOL change for the inspected wallet, token balance changes split into this wallet vs other wallets, fee, and fee payer
- An **EVM → Solana** cheat sheet for addresses, units, tokens, and execution

Known token labels:

- Wrapped SOL `So11111111111111111111111111111111111111112`
- Devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
- Any other mint is shown as **Unlisted token**, with the mint address still visible

Fetched transaction details stay in memory for the rest of the page session, so reopening **Show details** does not call the public RPC again.

## Presets

- Demo wallet `GVJJ7rdGiXr5xaYbRwRbjfaJL7fmwRygFi1H6aGqDveb`
- Wrapped SOL mint `So11111111111111111111111111111111111111112`
- Token Program `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`
- Devnet USDC mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
- System Program `11111111111111111111111111111111`

## Run locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

```bash
npm run build
npm run preview
```

NusaSol is read-only. It never asks for a private key, never signs a transaction, and never sends funds.
