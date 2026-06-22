#!/usr/bin/env node
"use strict";

/*
 * derive-safe.js — Print the counterfactual Polymarket Gnosis Safe address for an
 * owner EOA. Pure offline computation (no RPC, no key). The address is identical on
 * Polygon and Amoy because the factory + master copy are the same on both.
 *
 * Usage:
 *   node src/derive-safe.js <owner-eoa-address>
 *   npm run derive -- <owner-eoa-address>
 */

const { isAddress, getAddress } = require("viem");
const { deriveSafe, fail } = require("./config");

const input = process.argv[2];
if (!input) {
  console.error("Usage: node src/derive-safe.js <owner-eoa-address>");
  console.error("Example: node src/derive-safe.js 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  process.exit(1);
}
if (!isAddress(input)) fail("invalid Ethereum address format");

console.log(deriveSafe(getAddress(input)));
