# team/server/vendor/evm-sig.mjs

A one-file bundle of `team/scripts/evm-sig-entry.mjs` with @noble/curves 1.9.1 and @noble/hashes 1.8.0 (MIT, Paul Miller),
so the portal stays dependency-free. Rebuild from the website repo root (its node_modules hold both packages):

    node -e "require('esbuild').build({ entryPoints: ['team/scripts/evm-sig-entry.mjs'], bundle: true, format: 'esm', platform: 'node', target: 'node22', legalComments: 'inline', outfile: 'team/server/vendor/evm-sig.mjs' })"

test-pay.mjs checks the recovery against a signature made by viem (fixed vector) and against its own signer.
