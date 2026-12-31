// Verified on Solana Devnet:
// - Wrapped SOL native mint: SPL Token docs / NATIVE_MINT
// - Devnet USDC: Circle USDC contract addresses (Solana Devnet)
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const DEMO_WALLET = "GVJJ7rdGiXr5xaYbRwRbjfaJL7fmwRygFi1H6aGqDveb";

export const KNOWN_MINTS = {
  [WRAPPED_SOL_MINT]: "Wrapped SOL",
  [DEVNET_USDC_MINT]: "Devnet USDC",
};

export function mintLabel(mint) {
  if (!mint) return "Unlisted token";
  return KNOWN_MINTS[mint] || "Unlisted token";
}

export function isKnownMint(mint) {
  return Boolean(mint && KNOWN_MINTS[mint]);
}
