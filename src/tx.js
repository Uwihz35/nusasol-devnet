function accountKey(entry) {
  if (!entry) return "";
  if (typeof entry === "string") return entry;
  return entry.pubkey || "";
}

export function transactionAccountKeys(tx) {
  const message = tx?.transaction?.message || {};
  const staticKeys = (message.accountKeys || []).map(accountKey);
  const loaded = tx?.meta?.loadedAddresses || {};
  return [
    ...staticKeys,
    ...(loaded.writable || []).map(accountKey),
    ...(loaded.readonly || []).map(accountKey),
  ];
}

export function feePayerAddress(tx) {
  const keys = transactionAccountKeys(tx);
  return keys[0] || "";
}

function tokenAmountRaw(row) {
  const raw = row?.uiTokenAmount?.amount;
  if (raw == null || raw === "") return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

function collectOwnerMintBalances(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const owner = row?.owner || "";
    const mint = row?.mint || "";
    if (!owner || !mint) continue;
    const key = `${owner}\0${mint}`;
    const current = map.get(key) || {
      owner,
      mint,
      amount: 0n,
      decimals: Number(row?.uiTokenAmount?.decimals) || 0,
    };
    current.amount += tokenAmountRaw(row);
    if (row?.uiTokenAmount?.decimals != null) {
      current.decimals = Number(row.uiTokenAmount.decimals) || 0;
    }
    map.set(key, current);
  }
  return map;
}

export function matchTokenBalanceChanges(preRows, postRows) {
  const pre = collectOwnerMintBalances(preRows);
  const post = collectOwnerMintBalances(postRows);
  const keys = new Set([...pre.keys(), ...post.keys()]);
  const changes = [];

  for (const key of keys) {
    const before = pre.get(key);
    const after = post.get(key);
    const owner = (after || before).owner;
    const mint = (after || before).mint;
    const decimals = (after || before).decimals;
    const preAmount = before?.amount ?? 0n;
    const postAmount = after?.amount ?? 0n;
    if (preAmount === postAmount) continue;
    changes.push({
      owner,
      mint,
      decimals,
      preAmount: preAmount.toString(),
      postAmount: postAmount.toString(),
      delta: (postAmount - preAmount).toString(),
    });
  }

  changes.sort((a, b) => {
    const mintCmp = a.mint.localeCompare(b.mint);
    if (mintCmp) return mintCmp;
    return a.owner.localeCompare(b.owner);
  });
  return changes;
}

export function summarizeTransaction(tx, wallet) {
  if (!tx) {
    return { missing: true };
  }

  const keys = transactionAccountKeys(tx);
  const meta = tx.meta || {};
  const feePayer = keys[0] || "";
  const walletIndex = wallet ? keys.indexOf(wallet) : -1;
  const preBalances = meta.preBalances || [];
  const postBalances = meta.postBalances || [];

  let sol = null;
  if (walletIndex >= 0 && walletIndex < preBalances.length && walletIndex < postBalances.length) {
    const pre = Number(preBalances[walletIndex]);
    const post = Number(postBalances[walletIndex]);
    sol = {
      pre,
      post,
      delta: post - pre,
    };
  }

  const tokenChanges = matchTokenBalanceChanges(meta.preTokenBalances, meta.postTokenBalances);
  const walletTokenChanges = tokenChanges.filter((change) => change.owner === wallet);
  const otherTokenChanges = tokenChanges.filter((change) => change.owner !== wallet);

  return {
    missing: false,
    slot: tx.slot ?? null,
    blockTime: tx.blockTime ?? null,
    err: meta.err ?? null,
    fee: meta.fee ?? null,
    feePayer,
    feePaidByWallet: Boolean(wallet && feePayer === wallet),
    sol,
    walletTokenChanges,
    otherTokenChanges,
  };
}
