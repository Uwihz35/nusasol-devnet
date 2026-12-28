# NusaSol

Free, read-only **Solana Devnet Explorer** and **EVM → Solana** learning companion.

Built for a zero-budget builder moving from EVM testnets (NusaPump on GIWA Sepolia) to Solana Devnet. No API keys, no wallet connect, no mock chain data.

## What it does

- Talks directly to the public Devnet RPC: `https://api.devnet.solana.com`
- Live **Devnet Pulse**: slot, epoch progress, and real RPC latency
- One-tap lookup for wallets, SPL mints, and programs (Base58)
- Wallet view: SOL balance, SPL token accounts, latest 8 signatures
- Cheat sheet comparing EVM habits with Solana accounts, units, tokens, and fees

If the public RPC fails or rate-limits, NusaSol shows the real error. It never invents slot, balance, or supply numbers.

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

## Presets

- Wrapped SOL mint `So11111111111111111111111111111111111111112`
- Token Program `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`
- Devnet USDC mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
- System Program `11111111111111111111111111111111`

## Notes

The public Devnet endpoint currently returns `Method not found` for `getParsedTokenAccountsByOwner`. NusaSol tries that method first, then loads the same parsed token accounts with `getTokenAccountsByOwner` + `jsonParsed`.
