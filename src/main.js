import "./style.css";
import {
  fetchAccount,
  fetchPulse,
  fetchRecentSignatures,
  fetchTransaction,
  fetchWalletTokens,
  RpcError,
} from "./rpc.js";
import { mintLabel } from "./tokens.js";
import { summarizeTransaction } from "./tx.js";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

const KNOWN_PROGRAMS = {
  [SYSTEM_PROGRAM]: "System Program",
  [TOKEN_PROGRAM]: "Token Program",
  [TOKEN_2022_PROGRAM]: "Token-2022 Program",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token Program",
  BPFLoaderUpgradeab1e11111111111111111111111: "BPF Upgradeable Loader",
  BPFLoader2111111111111111111111111111111111: "BPF Loader",
  NativeLoader1111111111111111111111111111111: "Native Loader",
  ComputeBudget111111111111111111111111111111: "Compute Budget Program",
};

const els = {
  pulseDot: document.getElementById("pulse-dot"),
  pulseLabel: document.getElementById("pulse-label"),
  pulseSlot: document.getElementById("pulse-slot"),
  pulseEpoch: document.getElementById("pulse-epoch"),
  pulseProgress: document.getElementById("pulse-progress"),
  pulseBar: document.getElementById("pulse-bar"),
  pulseLatency: document.getElementById("pulse-latency"),
  pulseError: document.getElementById("pulse-error"),
  pulseRefresh: document.getElementById("pulse-refresh"),
  tabLookup: document.getElementById("tab-lookup"),
  tabGuide: document.getElementById("tab-guide"),
  panelLookup: document.getElementById("panel-lookup"),
  panelGuide: document.getElementById("panel-guide"),
  form: document.getElementById("lookup-form"),
  query: document.getElementById("query"),
  lookupStatus: document.getElementById("lookup-status"),
  result: document.getElementById("result"),
};

let pulseTimer = 0;
let lookupBusy = false;
let lastPulseOk = false;
const txDetailCache = new Map();
const txDetailInflight = new Map();

function setBanner(el, text, kind = "") {
  if (!text) {
    el.className = "banner hidden";
    el.textContent = "";
    return;
  }
  el.className = `banner${kind ? ` ${kind}` : ""}`;
  el.textContent = text;
}

function setPulseState(state, label) {
  els.pulseDot.className = `dot ${state}`;
  els.pulseLabel.textContent = label;
}

function formatInt(value) {
  return Number(value).toLocaleString("en-US");
}

function formatSol(lamports) {
  const sol = Number(lamports) / 1_000_000_000;
  return `${sol.toLocaleString("en-US", { maximumFractionDigits: 9 })} SOL`;
}

function formatUnits(raw, decimals) {
  const negative = String(raw ?? "0").startsWith("-");
  const digits = String(raw ?? "0").replace(/^-/, "");
  const places = Number(decimals) || 0;
  let formatted = digits;
  if (places > 0) {
    const padded = digits.padStart(places + 1, "0");
    const whole = padded.slice(0, -places);
    const frac = padded.slice(-places).replace(/0+$/, "");
    formatted = frac ? `${whole}.${frac}` : whole;
  }
  return negative ? `-${formatted}` : formatted;
}

function formatSignedUnits(raw, decimals) {
  const value = BigInt(raw ?? "0");
  if (value > 0n) return `+${formatUnits(value.toString(), decimals)}`;
  if (value < 0n) return `−${formatUnits((-value).toString(), decimals)}`;
  return formatUnits("0", decimals);
}

function formatSignedSol(lamports) {
  const value = Number(lamports) || 0;
  const abs = formatSol(Math.abs(value));
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

function shortAddr(value) {
  if (!value || value.length < 12) return value || "—";
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

function programLabel(address) {
  if (!address) return "—";
  if (!KNOWN_PROGRAMS[address]) return address;
  return el("span", {}, [
    `${KNOWN_PROGRAMS[address]} `,
    el("span", { class: "mono", text: address }),
  ]);
}

function relativeTime(unixSeconds) {
  if (!unixSeconds) return "time unknown";
  const delta = Math.max(0, Math.floor(Date.now() / 1000 - unixSeconds));
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86400)}d ago`;
}

function explorerAddress(address) {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

function explorerTx(signature) {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

function isAddress(value) {
  return BASE58_RE.test(value);
}

function classifyAccount(address, info) {
  if (!info) return "Missing";
  if (info.executable) return "Program";
  const parsed = info.data && typeof info.data === "object" ? info.data.parsed : null;
  const program = info.data && typeof info.data === "object" ? info.data.program : null;
  if (parsed?.type === "mint") return "SPL Token Mint";
  if (parsed?.type === "account" && (program === "spl-token" || program === "spl-token-2022")) {
    return "SPL Token Account";
  }
  if (info.owner === SYSTEM_PROGRAM) return "Wallet";
  return "Account";
}

function dataSize(info) {
  if (!info) return 0;
  if (typeof info.space === "number") return info.space;
  if (Array.isArray(info.data) && typeof info.data[0] === "string") {
    return Math.floor((info.data[0].length * 3) / 4);
  }
  return 0;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function kv(label, value) {
  return el("div", {}, [el("dt", { text: label }), el("dd", {}, [value?.nodeType ? value : String(value ?? "—")])]);
}

function link(href, text) {
  return el("a", { href, target: "_blank", rel: "noopener noreferrer", text });
}

async function refreshPulse({ manual = false } = {}) {
  els.pulseRefresh.disabled = true;
  setPulseState("busy", manual ? "Refreshing Devnet pulse…" : "Reading live Devnet pulse…");
  setBanner(els.pulseError, "");

  try {
    const pulse = await fetchPulse(({ attempt, retries, error }) => {
      setPulseState("busy", `${error.message} Retry ${attempt}/${retries}…`);
    });
    const info = pulse.epoch || {};
    const progress = info.slotsInEpoch ? (info.slotIndex / info.slotsInEpoch) * 100 : 0;

    els.pulseSlot.textContent = formatInt(pulse.slot);
    els.pulseEpoch.textContent = formatInt(info.epoch);
    els.pulseProgress.textContent = `${progress.toFixed(1)}%`;
    els.pulseBar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    els.pulseLatency.textContent = `${pulse.latencyMs} ms`;
    lastPulseOk = true;
    setPulseState("live", "Live from api.devnet.solana.com");
  } catch (error) {
    const message = error instanceof RpcError ? error.message : "Could not reach Devnet RPC.";
    setPulseState("down", "Devnet RPC unavailable");
    if (lastPulseOk) {
      setBanner(
        els.pulseError,
        `${message} Numbers below are the last successful live reading, not a new RPC result.`,
        "error",
      );
    } else {
      els.pulseSlot.textContent = "—";
      els.pulseEpoch.textContent = "—";
      els.pulseProgress.textContent = "—";
      els.pulseBar.style.width = "0";
      els.pulseLatency.textContent = "—";
      setBanner(els.pulseError, `${message} Slot, epoch, and latency stay blank until a real RPC response arrives.`, "error");
    }
  } finally {
    els.pulseRefresh.disabled = false;
  }
}

function renderMissing(address) {
  els.result.hidden = false;
  els.result.replaceChildren(
    el("article", { class: "result-card" }, [
      el("span", { class: "badge", text: "Not found" }),
      el("code", { class: "addr", text: address }),
      el("p", {
        text: "Devnet RPC returned no account for this address. It may be unused, or it may exist only on another cluster.",
      }),
      el("p", { class: "meta" }, [link(explorerAddress(address), "Open on Solana Explorer")]),
    ]),
  );
}

function renderAccount(address, info, extras = {}) {
  const type = classifyAccount(address, info);
  const parsed = info.data && typeof info.data === "object" ? info.data.parsed : null;
  const mint = parsed?.type === "mint" ? parsed.info : null;
  const tokenAccount = parsed?.type === "account" ? parsed.info : null;

  const facts = el("dl", { class: "kv" }, [
    kv("Account type", type),
    kv("SOL balance", `${formatSol(info.lamports)} · ${formatInt(info.lamports)} lamports`),
    kv("Owner program", programLabel(info.owner)),
    kv("Executable", info.executable ? "Yes" : "No"),
    kv("Data size", `${formatInt(dataSize(info))} bytes`),
  ]);

  if (mint) {
    facts.append(
      kv("Token name", mintLabel(address)),
      kv("Decimals", String(mint.decimals)),
      kv("Live supply", `${formatUnits(mint.supply, mint.decimals)} · raw ${mint.supply}`),
      kv("Mint authority", mint.mintAuthority || "None (fixed supply)"),
      kv("Freeze authority", mint.freezeAuthority || "None"),
    );
  }

  if (tokenAccount) {
    facts.append(
      kv("Token name", mintLabel(tokenAccount.mint)),
      kv("Token mint", tokenAccount.mint),
      kv("Token owner", tokenAccount.owner),
      kv(
        "Token amount",
        `${tokenAccount.tokenAmount?.uiAmountString ?? formatUnits(tokenAccount.tokenAmount?.amount, tokenAccount.tokenAmount?.decimals)} `,
      ),
    );
  }

  const cards = [
    el("article", { class: "result-card" }, [
      el("div", { class: "row-between" }, [
        el("span", { class: "badge", text: type }),
        link(explorerAddress(address), "Explorer"),
      ]),
      el("code", { class: "addr", text: address }),
      facts,
    ]),
  ];

  if (type === "Wallet") {
    cards.push(renderTokens(extras.tokens, extras.tokenError));
    cards.push(renderTransactions(extras.signatures, extras.sigError, address));
  }

  els.result.hidden = false;
  els.result.replaceChildren(...cards);
}

function renderTokens(tokens, error) {
  const card = el("article", { class: "result-card" }, [el("p", { class: "section-title", text: "SPL token accounts" })]);
  if (error) {
    card.append(el("p", { class: "banner error", text: error }));
    return card;
  }
  if (!tokens?.length) {
    card.append(el("p", { class: "muted", text: "No SPL token accounts on Devnet for this wallet." }));
    return card;
  }
  for (const item of tokens) {
    const info = item.account?.data?.parsed?.info;
    const amount = info?.tokenAmount;
    const mint = info?.mint || "";
    card.append(
      el("div", { class: "token-row" }, [
        el("div", {}, [
          el("div", { class: "token-name", text: mintLabel(mint) }),
          el("div", { class: "mono", text: mint || "Unknown mint" }),
          el("div", { class: "muted", text: `ATA ${shortAddr(item.pubkey)}` }),
        ]),
        el("strong", { text: amount?.uiAmountString ?? formatUnits(amount?.amount, amount?.decimals) }),
      ]),
    );
  }
  return card;
}

function renderTokenChangeList(changes, emptyText) {
  if (!changes.length) {
    return el("p", { class: "muted", text: emptyText });
  }
  const list = el("div", { class: "change-list" });
  for (const change of changes) {
    const deltaClass = BigInt(change.delta) > 0n ? "ok" : BigInt(change.delta) < 0n ? "fail" : "";
    list.append(
      el("div", { class: "change-row" }, [
        el("div", {}, [
          el("div", { class: "token-name", text: mintLabel(change.mint) }),
          el("div", { class: "mono", text: change.mint }),
          el("div", { class: "muted mono", text: change.owner }),
        ]),
        el("div", { class: "change-amt" }, [
          el("strong", {
            class: deltaClass,
            text: formatSignedUnits(change.delta, change.decimals),
          }),
          el("div", {
            class: "muted",
            text: `${formatUnits(change.preAmount, change.decimals)} → ${formatUnits(change.postAmount, change.decimals)}`,
          }),
        ]),
      ]),
    );
  }
  return list;
}

function renderTxDetails(summary, wallet) {
  if (summary.missing) {
    return el("p", {
      class: "banner error",
      text: "Devnet RPC returned no transaction details for this signature.",
    });
  }

  const wrap = el("div", { class: "tx-details" });
  const feeText =
    summary.fee == null
      ? "—"
      : `${formatInt(summary.fee)} lamports · ${formatSol(summary.fee)}`;
  const payer = summary.feePayer || "—";
  const payerNote = summary.feePaidByWallet ? "this wallet" : "another account";

  wrap.append(
    el("dl", { class: "kv" }, [
      kv("Fee", feeText),
      kv(
        "Fee payer",
        el("span", {}, [
          el("span", { class: "mono", text: payer }),
          el("span", { class: "muted", text: ` · ${payerNote}` }),
        ]),
      ),
    ]),
  );

  if (summary.sol) {
    wrap.append(
      el("dl", { class: "kv" }, [
        kv("SOL before", `${formatSol(summary.sol.pre)} · ${formatInt(summary.sol.pre)} lamports`),
        kv("SOL after", `${formatSol(summary.sol.post)} · ${formatInt(summary.sol.post)} lamports`),
        kv("SOL change", `${formatSignedSol(summary.sol.delta)} · ${formatInt(summary.sol.delta)} lamports`),
      ]),
    );
  } else {
    wrap.append(
      el("p", {
        class: "muted",
        text: "This wallet is not in the transaction account list, so a SOL balance change is unavailable.",
      }),
    );
  }

  wrap.append(
    el("p", { class: "section-title", text: "Token changes · this wallet" }),
    renderTokenChangeList(
      summary.walletTokenChanges,
      "No token balance change for this wallet.",
    ),
    el("p", { class: "section-title", text: "Token changes · other wallets" }),
    renderTokenChangeList(
      summary.otherTokenChanges,
      "No token balance change for other wallets.",
    ),
  );

  if (summary.err) {
    wrap.append(el("p", { class: "banner error", text: "This transaction failed on Devnet." }));
  }

  wrap.dataset.wallet = wallet;
  return wrap;
}

async function loadTransactionDetails(signature) {
  if (txDetailCache.has(signature)) return txDetailCache.get(signature);
  if (txDetailInflight.has(signature)) return txDetailInflight.get(signature);

  const pending = fetchTransaction(signature)
    .then((tx) => {
      txDetailCache.set(signature, tx);
      txDetailInflight.delete(signature);
      return tx;
    })
    .catch((error) => {
      txDetailInflight.delete(signature);
      throw error;
    });
  txDetailInflight.set(signature, pending);
  return pending;
}

function renderTransactions(signatures, error, wallet) {
  const card = el("article", { class: "result-card" }, [
    el("p", { class: "section-title", text: "Recent Devnet transactions" }),
  ]);
  if (error) {
    card.append(el("p", { class: "banner error", text: error }));
    return card;
  }
  if (!signatures?.length) {
    card.append(el("p", { class: "muted", text: "No recent signatures for this address on Devnet." }));
    return card;
  }
  for (const item of signatures) {
    const ok = !item.err;
    const sig = item.signature;
    const details = el("div", { class: "tx-detail-panel hidden" });
    const toggle = el("button", {
      class: "btn ghost tx-toggle",
      type: "button",
      text: "Show details",
    });

    toggle.addEventListener("click", async () => {
      const open = details.classList.contains("hidden");
      if (!open) {
        details.classList.add("hidden");
        toggle.textContent = "Show details";
        return;
      }

      details.classList.remove("hidden");
      toggle.textContent = "Hide details";
      details.replaceChildren(el("p", { class: "muted", text: "Loading transaction from Devnet RPC…" }));

      try {
        const tx = await loadTransactionDetails(sig);
        details.replaceChildren(renderTxDetails(summarizeTransaction(tx, wallet), wallet));
      } catch (err) {
        const message =
          err instanceof RpcError ? err.message : "Could not load transaction details from Devnet RPC.";
        details.replaceChildren(el("p", { class: "banner error", text: message }));
      }
    });

    const row = el("div", { class: "tx-item" }, [
      el("div", { class: "tx-row" }, [
        el("div", {}, [
          SIG_RE.test(sig)
            ? link(explorerTx(sig), shortAddr(sig))
            : el("span", { class: "mono", text: sig || "unknown signature" }),
          el("div", { class: "muted", text: `${relativeTime(item.blockTime)} · slot ${formatInt(item.slot)}` }),
        ]),
        el("strong", { class: ok ? "ok" : "fail", text: ok ? "Success" : "Failed" }),
      ]),
      toggle,
      details,
    ]);
    card.append(row);
  }
  return card;
}

async function inspect(rawAddress) {
  const address = rawAddress.trim();
  els.query.value = address;
  els.result.hidden = true;
  els.result.replaceChildren();

  if (!address) {
    setBanner(els.lookupStatus, "Paste a Base58 address or tap a preset chip.", "warn");
    return;
  }
  if (!isAddress(address)) {
    setBanner(els.lookupStatus, "That is not a valid Solana Base58 address. EVM 0x addresses will not work here.", "error");
    return;
  }

  lookupBusy = true;
  els.form.querySelector("button").disabled = true;
  setBanner(els.lookupStatus, "Querying live Devnet RPC…");

  try {
    const account = await fetchAccount(address, ({ attempt, retries, error }) => {
      setBanner(els.lookupStatus, `${error.message} Retry ${attempt}/${retries}…`, "warn");
    });
    const info = account.result?.value;
    if (!info) {
      setBanner(els.lookupStatus, "");
      renderMissing(address);
      return;
    }

    const extras = {};
    if (classifyAccount(address, info) === "Wallet") {
      const [tokens, signatures] = await Promise.allSettled([
        fetchWalletTokens(address),
        fetchRecentSignatures(address),
      ]);
      if (tokens.status === "fulfilled") extras.tokens = tokens.value;
      else extras.tokenError = tokens.reason?.message || "Could not load SPL token accounts.";
      if (signatures.status === "fulfilled") extras.signatures = signatures.value;
      else extras.sigError = signatures.reason?.message || "Could not load recent transactions.";
    }

    setBanner(els.lookupStatus, "");
    renderAccount(address, info, extras);
  } catch (error) {
    const message = error instanceof RpcError ? error.message : "Lookup failed because Devnet RPC did not respond.";
    setBanner(els.lookupStatus, message, "error");
  } finally {
    lookupBusy = false;
    els.form.querySelector("button").disabled = false;
  }
}

function showTab(which) {
  const lookup = which === "lookup";
  els.tabLookup.classList.toggle("active", lookup);
  els.tabGuide.classList.toggle("active", !lookup);
  els.tabLookup.setAttribute("aria-selected", String(lookup));
  els.tabGuide.setAttribute("aria-selected", String(!lookup));
  els.panelLookup.classList.toggle("hidden", !lookup);
  els.panelGuide.classList.toggle("hidden", lookup);
}

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!lookupBusy) inspect(els.query.value);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => inspect(chip.dataset.address));
});

els.pulseRefresh.addEventListener("click", () => refreshPulse({ manual: true }));
els.tabLookup.addEventListener("click", () => showTab("lookup"));
els.tabGuide.addEventListener("click", () => showTab("guide"));

refreshPulse();
pulseTimer = window.setInterval(() => {
  if (document.visibilityState === "visible") refreshPulse();
}, 15000);

window.addEventListener("beforeunload", () => window.clearInterval(pulseTimer));
