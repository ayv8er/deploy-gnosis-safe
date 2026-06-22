# safe-deployer

Deploy and derive **Polymarket Gnosis Safe** proxy wallets by talking to the on-chain
`SafeProxyFactory` directly — **no Polymarket SDK / client**. Uses [viem](https://viem.sh)
only.

This is the legacy web3-wallet path (Polymarket has since moved new users to `POLY_1271`
"deposit wallets"), but the factory is still live and a Safe deployed this way still derives
to the address the CLOB validates as `POLY_GNOSIS_SAFE`.

## How it works

Source of truth: [`Polymarket/proxy-factories` → `SafeProxyFactory.sol`](https://github.com/Polymarket/proxy-factories/blob/main/packages/safe-factory/contracts/SafeProxyFactory.sol).

- `createProxy(...)` recovers the **owner from an EIP-712 signature** — *not* `msg.sender`.
  So the Safe is owned by whoever signs; anyone can submit the tx and pay gas.
- `salt = keccak256(abi.encode(owner))`, and the address is
  `CREATE2(factory, salt, initCodeHash)`.
- The deployed wallet is a **1-of-1 Gnosis Safe** owned by the signer.

## Addresses (Polygon `137` & Amoy `80002` — identical on both)

| | Address |
|---|---|
| SafeProxyFactory | `0xaacFeEa03eb1561C4e67d661e40682Bd20E3541b` |
| Safe master copy | `0xE51abdf814f8854941b9Fe8e3A4F65CAB4e7A4a8` |
| init-code hash | `0x2bce2127ff07fb632d16c8347c4ebf501f4841168bed00d9e6ef715ddb6fcecf` |

## Setup

```bash
npm install
cp .env.example .env   # then edit .env
```

## Usage

**Derive** a Safe address for an owner EOA (offline, no key/RPC needed):

```bash
npm run derive -- 0xYourOwnerEOA
# or: node src/derive-safe.js 0xYourOwnerEOA
```

**Deploy** (reads `.env`; `--dry-run` signs + preflights without broadcasting):

```bash
npm run deploy -- --dry-run   # safe preview
npm run deploy                # broadcast
```

### Environment (`.env`)

| Var | Required | Default | Notes |
|---|---|---|---|
| `RPC_URL` | yes | — | Polygon/Amoy RPC endpoint |
| `PRIVATE_KEY` | yes | — | EOA that will **own** the Safe (signs `CreateProxy`) |
| `SUBMITTER_PRIVATE_KEY` | no | `PRIVATE_KEY` | Gas payer. Set to deploy on someone else's behalf |
| `CHAIN_ID` | no | `137` | `137` = Polygon, `80002` = Amoy testnet |

## Notes

- **Owner = the signer** (`PRIVATE_KEY`), not the submitter. To deploy *for* someone, have
  them set `PRIVATE_KEY`; you set `SUBMITTER_PRIVATE_KEY` to pay gas.
- **Idempotent**: if the Safe already exists the script reports and exits (a real re-submit
  reverts with `create2 call failed`).
- The deploy script cross-checks its offline address against the factory's on-chain
  `computeProxyAddress` and aborts on any mismatch.
- Private keys are read from **env, not argv**, so they don't leak into shell history.
- `payment` / `paymentReceiver` are zeroed (self-funded). They exist so a gasless relayer can
  be reimbursed from the new Safe — not needed when you pay your own gas.
