// A hard limit on what one run may spend with Claude (--max-usd). Checked before every request: a request starts only if
// what is already spent, what the requests now running are expected to cost, and what this one is expected to cost all
// fit. A request's real price is known only when it ends, so the last ones can pass the limit by as much as they cost
// more than expected; none starts after that.
//
//   setLimit(25);                       // dollars for this run; null for none
//   const done = hold("write-C3");      // throws BudgetStop if it does not fit
//   spend(0.41); done();
let limit = null, spent = 0, held = 0, stopped = null;

export class BudgetStop extends Error { constructor(m) { super(m); this.name = "BudgetStop"; } }

// What one request of each kind usually costs, from measured runs (Dec 2026, chapters of about 500 words). The story and
// on-screen checks, the Shorts, the ideas and the news check are estimates.
const USUAL = [[/^research/, 1.9], [/^gaps-/, 0.5], [/^facts/, 0.6], [/^outline/, 0.5], [/^write-/, 0.4], [/^check-/, 1.1], [/^recheck-/, 0.35], [/^revise-/, 0.25],
  [/^polish-check-/, 0.3], [/^polish-/, 0.4], [/^scenes-/, 0.3], [/^story-research/, 0.6], [/^story-fix-/, 0.35], [/^story-check-/, 0.35], [/^story-/, 0.15], [/^film-read/, 0.2], [/^film/, 0.1], [/^continuity/, 0.15], [/^board/, 0.3], [/^target/, 0.35], [/^onscreen/, 0.15], [/^lines-/, 0.6], [/^package/, 0.15], [/^shorts-check/, 0.15], [/^shorts/, 0.2],
  [/^ideas/, 1.2], [/^news/, 0.6], [/^editor-look/, 0.5], [/^editor-cut/, 0.3]];
export const usual = (stage) => USUAL.find(([re]) => re.test(stage))?.[1] ?? 0.3;

export const parseLimit = (v) => { const n = Number(v); if (v === true || !(n > 0)) throw new Error("--max-usd takes an amount in dollars, e.g. --max-usd 25"); return n; };
export const setLimit = (usd) => { limit = usd; };
export const spend = (usd) => { spent += usd; };

const money = (n) => `$${n.toFixed(2)}`;
function stop(stage, why) {
  stopped ??= new BudgetStop(`Stopped before ${stage}: ${why}`);
  throw stopped;
}
// `expect`: what it should cost. 0 for a short request that finishes work already paid for: it only needs the limit not to
// be reached yet.
export function hold(stage, expect = usual(stage)) {
  if (limit !== null) {
    if (stopped && expect) throw stopped;
    if (!limit) stop(stage, "this run may not ask the model anything, and that stage was never finished. Run it without --from report first.");
    if (spent >= limit) stop(stage, `${money(spent)} is spent and the limit is ${money(limit)}.`);
    if (expect && spent + held + expect > limit) stop(stage, `it usually costs about ${money(expect)}, with ${money(spent)} spent${held ? ` and about ${money(held)} running` : ""}, and the limit is ${money(limit)}.`);
  }
  held += expect; let open = true;
  return () => { if (open) { open = false; held -= expect; } };
}
