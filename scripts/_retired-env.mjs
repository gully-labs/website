// Test-only: the Gully Chain testnet hosts are retired and no longer defaults (server/hub*.mjs, gully-chain.mjs). Tests that
// exercise the reading logic name them through the env, the same way production would name a replacement host. Import
// first, before the modules under test.
process.env.GULLY_INDEXER ??= 'https://indexer.gullychain.xyz'
process.env.GULLY_RPC_485590 ??= 'https://testnet-rpc.gullychain.xyz'
process.env.GULLY_SENTRY_URL ??= 'https://sentry.gullychain.xyz'
