// The owner signs payouts in the Gully Labs marketing Safe. Tendra has no payout rail to outside wallets today, so an
// approved batch becomes a file for the Safe app's Transaction Builder: one USDC transfer on Base per member. The
// portal never holds a key and never sends anything.
import { BASE_CHAIN_ID, BASE_USDC, usdcUnits } from './chain.mjs'

export function safeBatchFile(batch) {
  return {
    version: '1.0',
    chainId: String(BASE_CHAIN_ID),
    createdAt: batch.createdAt,
    meta: { name: `Gully Labs ambassador payouts, batch ${batch.id}`, description: `${batch.items.length} USDC transfers, $${(batch.totalCents / 100).toFixed(2)} in total. From the Gully Labs marketing Safe only.`, txBuilderVersion: '1.16.5', createdFromSafeAddress: batch.safe },
    transactions: batch.items.map((p) => ({
      to: BASE_USDC,
      value: '0',
      data: null,
      contractMethod: { inputs: [{ internalType: 'address', name: 'to', type: 'address' }, { internalType: 'uint256', name: 'amount', type: 'uint256' }], name: 'transfer', payable: false },
      contractInputsValues: { to: p.wallet, amount: usdcUnits(p.cents).toString() },
    })),
  }
}
