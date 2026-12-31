const RPC_URL = "https://api.devnet.solana.com";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export class RpcError extends Error {
  constructor(message, { status = 0, retryable = false, rateLimited = false } = {}) {
    super(message);
    this.name = "RpcError";
    this.status = status;
    this.retryable = retryable;
    this.rateLimited = rateLimited;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function rpcCall(method, params = [], { retries = 3, onRetry } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const started = performance.now();
    try {
      const response = await fetch(RPC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const latencyMs = Math.round(performance.now() - started);

      if (response.status === 429) {
        lastError = new RpcError("Devnet RPC rate-limited this request (HTTP 429).", {
          status: 429,
          retryable: true,
          rateLimited: true,
        });
        if (attempt < retries) {
          onRetry?.({ attempt, retries, error: lastError });
          await sleep(700 * attempt);
          continue;
        }
        throw lastError;
      }

      if (!response.ok) {
        lastError = new RpcError(`Devnet RPC returned HTTP ${response.status}.`, {
          status: response.status,
          retryable: response.status >= 500,
        });
        if (lastError.retryable && attempt < retries) {
          onRetry?.({ attempt, retries, error: lastError });
          await sleep(500 * attempt);
          continue;
        }
        throw lastError;
      }

      const payload = await response.json();
      if (payload.error) {
        const message = payload.error.message || "Unknown JSON-RPC error";
        const code = payload.error.code;
        throw new RpcError(`RPC ${method} failed: ${message}${code != null ? ` (${code})` : ""}`, {
          status: response.status,
        });
      }

      return { result: payload.result, latencyMs };
    } catch (error) {
      if (error instanceof RpcError && !error.retryable) throw error;
      lastError =
        error instanceof RpcError
          ? error
          : new RpcError(error?.message ? `Network error: ${error.message}` : "Network error talking to Devnet RPC.", {
              retryable: true,
            });
      if (attempt < retries) {
        onRetry?.({ attempt, retries, error: lastError });
        await sleep(500 * attempt);
        continue;
      }
    }
  }

  throw lastError;
}

export async function fetchPulse(onRetry) {
  const started = performance.now();
  const [slot, epoch] = await Promise.all([
    rpcCall("getSlot", [], { onRetry }),
    rpcCall("getEpochInfo", [], { onRetry }),
  ]);
  return {
    slot: slot.result,
    epoch: epoch.result,
    latencyMs: Math.round(performance.now() - started),
  };
}

export async function fetchAccount(address, onRetry) {
  return rpcCall("getAccountInfo", [address, { encoding: "jsonParsed", commitment: "confirmed" }], { onRetry });
}

let parsedTokenAccountsSupported = true;

export async function fetchWalletTokens(owner, onRetry) {
  const programs = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM];
  const accounts = [];

  for (const programId of programs) {
    if (parsedTokenAccountsSupported) {
      try {
        const parsed = await rpcCall(
          "getParsedTokenAccountsByOwner",
          [owner, { programId }, { encoding: "jsonParsed" }],
          { retries: 1, onRetry },
        );
        accounts.push(...(parsed.result?.value || []));
        continue;
      } catch (error) {
        const missingMethod = /method not found/i.test(error.message || "");
        if (!missingMethod) throw error;
        parsedTokenAccountsSupported = false;
      }
    }

    const fallback = await rpcCall(
      "getTokenAccountsByOwner",
      [owner, { programId }, { encoding: "jsonParsed" }],
      { onRetry },
    );
    accounts.push(...(fallback.result?.value || []));
  }

  return accounts;
}

export async function fetchRecentSignatures(address, onRetry) {
  const { result } = await rpcCall("getSignaturesForAddress", [address, { limit: 8 }], { onRetry });
  return result || [];
}

export async function fetchTransaction(signature, onRetry) {
  const { result } = await rpcCall(
    "getTransaction",
    [
      signature,
      {
        encoding: "jsonParsed",
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      },
    ],
    { onRetry },
  );
  return result;
}

export { RPC_URL, TOKEN_PROGRAM, TOKEN_2022_PROGRAM };
