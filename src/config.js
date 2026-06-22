"use strict";

/*
 * Shared constants + helpers for deploying/deriving Polymarket Gnosis Safe
 * proxy wallets via the on-chain SafeProxyFactory.
 *
 * Source of truth: Polymarket/proxy-factories -> packages/safe-factory/contracts/SafeProxyFactory.sol
 *   - createProxy() recovers the OWNER from an EIP-712 signature (not msg.sender).
 *   - salt = keccak256(abi.encode(owner)); address = CREATE2(factory, salt, initCodeHash).
 *   - The deployed wallet is a 1-of-1 Gnosis Safe owned by the signer.
 */

const {
  parseAbi,
  encodeAbiParameters,
  keccak256,
  getCreate2Address,
} = require("viem");
const { polygon, polygonAmoy } = require("viem/chains");

// Polymarket SafeProxyFactory — same address on Polygon (137) and Amoy (80002).
const FACTORY = "0xaacFeEa03eb1561C4e67d661e40682Bd20E3541b";

// keccak256( GnosisSafeProxy.creationCode ++ abi.encode(masterCopy) ) — constant for the
// production master copy. Used for OFFLINE derivation; deploy.js also cross-checks on-chain.
const SAFE_INIT_CODE_HASH =
  "0x2bce2127ff07fb632d16c8347c4ebf501f4841168bed00d9e6ef715ddb6fcecf";

// Supported chains (factory + master copy are identical across both).
const CHAINS = { 137: polygon, 80002: polygonAmoy };

const FACTORY_ABI = parseAbi([
  "function createProxy(address paymentToken,uint256 payment,address paymentReceiver,(uint8 v,bytes32 r,bytes32 s) createSig)",
  "function computeProxyAddress(address user) view returns (address)",
  "function masterCopy() view returns (address)",
  "function fallbackHandler() view returns (address)",
]);

// EIP-712 typed data for createProxy.
// NOTE: the domain has NO `version` field — this matches the contract's DOMAIN_TYPEHASH:
//   EIP712Domain(string name,uint256 chainId,address verifyingContract)
const EIP712_DOMAIN_NAME = "Polymarket Contract Proxy Factory";
const CREATE_PROXY_TYPES = {
  CreateProxy: [
    { name: "paymentToken", type: "address" },
    { name: "payment", type: "uint256" },
    { name: "paymentReceiver", type: "address" },
  ],
};

// Offline counterfactual Safe address: salt = keccak256(abi.encode(owner)).
// Identical to the SDK's deriveSafe() and the factory's computeProxyAddress().
function deriveSafe(owner) {
  const salt = keccak256(encodeAbiParameters([{ type: "address" }], [owner]));
  return getCreate2Address({ from: FACTORY, salt, bytecodeHash: SAFE_INIT_CODE_HASH });
}

// viem renamed getBytecode -> getCode; support whichever this version exposes.
async function getCodeAt(client, address) {
  const fn = typeof client.getCode === "function" ? "getCode" : "getBytecode";
  return client[fn]({ address });
}

function fail(msg) {
  console.error(`\nError: ${msg}`);
  process.exit(1);
}

module.exports = {
  FACTORY,
  SAFE_INIT_CODE_HASH,
  CHAINS,
  FACTORY_ABI,
  EIP712_DOMAIN_NAME,
  CREATE_PROXY_TYPES,
  deriveSafe,
  getCodeAt,
  fail,
};
