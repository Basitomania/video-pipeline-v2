// USD per million tokens (Claude Opus 5.5) and per web search. Kept apart from lib.mjs so tools that only
// price a ledger (tools/status.mjs) need no API client.
export const PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2, search: 0.01 };
export function costOf(u) {
  return (u.input * PRICE.input + u.output * PRICE.output + u.cacheWrite * PRICE.cacheWrite
    + u.cacheRead * PRICE.cacheRead) / 1e6 + u.searches * PRICE.search;
}
