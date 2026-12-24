/** Why the stock page has no price for a $100 buy, in plain words. `code` is the router's own error code, null when it did not answer. */
export const noPriceText = (code: string | null, ticker: string, chainName: string) =>
  code === 'NO_ROUTE' ? `No exchange on ${chainName} can fill a $100 buy of ${ticker} right now.` : 'The price did not load.'
