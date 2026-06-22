#!/usr/bin/env node
"use strict";

/*
 * deploy-safe.js — Deploy a Polymarket Gnosis Safe directly via the on-chain
 * SafeProxyFactory, with NO Polymarket SDK/client (viem only).
 *
 * Flow: derive address -> cross-check vs on-chain computeProxyAddress -> owner signs
 * EIP-712 CreateProxy -> submit createProxy -> verify code at the Safe address.
 *
 * Config comes from env (see .env.example). Pass private keys via env, not argv.
 *
 * Usage:
 *   npm run deploy              # broadcast
 *   npm run deploy -- --dry-run # sign + preflight only, no broadcast
 */

const {
  createWalletClient,
  createPublicClient,
  http,
  zeroAddress,
  formatEther,
} = require("viem");
const { privateKeyToAccount } = require("viem/accounts");
const {
  FACTORY,
  CHAINS,
  FACTORY_ABI,
  EIP712_DOMAIN_NAME,
  CREATE_PROXY_TYPES,
  deriveSafe,
  getCodeAt,
  fail,
} = require("./config");

function normalizeKey(k) {
  return k.startsWith("0x") ? k : `0x${k}`;
}

async function main() {
  const dryRun = process.argv.slice(2).includes("--dry-run");

  const RPC_URL = process.env.RPC_URL;
  const OWNER_PK = process.env.PRIVATE_KEY;
  const SUBMITTER_PK = process.env.SUBMITTER_PRIVATE_KEY || OWNER_PK;
  const CHAIN_ID = Number(process.env.CHAIN_ID || 137);

  if (!RPC_URL) fail("set RPC_URL (a Polygon/Amoy RPC endpoint)");
  if (!OWNER_PK) fail("set PRIVATE_KEY (the EOA that will own the Safe)");
  const chain = CHAINS[CHAIN_ID];
  if (!chain) fail(`unsupported CHAIN_ID ${CHAIN_ID} (use 137 = Polygon, 80002 = Amoy)`);

  const owner = privateKeyToAccount(normalizeKey(OWNER_PK));
  const submitter = privateKeyToAccount(normalizeKey(SUBMITTER_PK));
  const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

  // Sanity: the RPC must actually be on the chain we think it is.
  const rpcChainId = await publicClient.getChainId();
  if (rpcChainId !== CHAIN_ID)
    fail(`RPC chainId ${rpcChainId} != CHAIN_ID ${CHAIN_ID} — point RPC_URL at the right network`);

  // 1) Derive offline, then cross-check against the live factory.
  const safe = deriveSafe(owner.address);
  const onchain = await publicClient.readContract({
    address: FACTORY,
    abi: FACTORY_ABI,
    functionName: "computeProxyAddress",
    args: [owner.address],
  });
  if (onchain.toLowerCase() !== safe.toLowerCase())
    fail(`derived ${safe} != on-chain computeProxyAddress ${onchain} — wrong factory/init-code for this chain`);

  console.log(`Chain:      ${chain.name} (${CHAIN_ID})`);
  console.log(`Factory:    ${FACTORY}`);
  console.log(`Owner EOA:  ${owner.address}`);
  console.log(
    `Submitter:  ${submitter.address}${
      submitter.address === owner.address ? "  (= owner)" : "  (paying gas for owner)"
    }`
  );
  console.log(`Safe addr:  ${safe}  (verified vs on-chain ✓)`);

  // CREATE2 is idempotent — bail early if already deployed.
  const existing = await getCodeAt(publicClient, safe);
  if (existing && existing !== "0x") {
    console.log("\nAlready deployed ✓ — nothing to do.");
    return;
  }

  // 2) Owner signs the EIP-712 CreateProxy message.
  //    Zero payment/receiver = self-funded deploy (no relayer reimbursement).
  const domain = { name: EIP712_DOMAIN_NAME, chainId: CHAIN_ID, verifyingContract: FACTORY };
  const message = { paymentToken: zeroAddress, payment: 0n, paymentReceiver: zeroAddress };
  const sig = await owner.signTypedData({
    domain,
    types: CREATE_PROXY_TYPES,
    primaryType: "CreateProxy",
    message,
  });
  const r = `0x${sig.slice(2, 66)}`;
  const s = `0x${sig.slice(66, 130)}`;
  let v = parseInt(sig.slice(130, 132), 16);
  if (v < 27) v += 27;

  if (dryRun) {
    console.log("\n[dry-run] would call createProxy(0x0, 0, 0x0, {v,r,s}) — not broadcasting.");
    console.log(`  v=${v}\n  r=${r}\n  s=${s}`);
    return;
  }

  // Preflight: the submitter needs gas.
  const bal = await publicClient.getBalance({ address: submitter.address });
  console.log(`Submitter balance: ${formatEther(bal)} ${chain.nativeCurrency.symbol}`);
  if (bal === 0n)
    fail(`submitter ${submitter.address} has 0 ${chain.nativeCurrency.symbol} — fund it for gas`);

  // 3) Submit createProxy from the submitter account.
  const wallet = createWalletClient({ account: submitter, chain, transport: http(RPC_URL) });
  console.log("\nSubmitting createProxy ...");
  let hash;
  try {
    hash = await wallet.writeContract({
      address: FACTORY,
      abi: FACTORY_ABI,
      functionName: "createProxy",
      args: [zeroAddress, 0n, zeroAddress, { v, r, s }],
    });
  } catch (e) {
    fail(`createProxy reverted: ${e.shortMessage || e.message}`);
  }
  console.log(`tx: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`status: ${receipt.status}  block: ${receipt.blockNumber}  gasUsed: ${receipt.gasUsed}`);
  if (receipt.status !== "success") fail("transaction reverted on-chain");

  const after = await getCodeAt(publicClient, safe);
  if (after && after !== "0x") {
    console.log(`\n✅ Safe deployed at ${safe} (owner: ${owner.address})`);
  } else {
    fail("tx mined but no code at the Safe address — investigate the receipt");
  }
}

main().catch((e) => fail(e.stack || String(e)));
