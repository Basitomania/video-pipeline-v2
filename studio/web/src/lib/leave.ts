// Changes that are not saved yet, and the ways out of the page they are on. The menu, the film strip, a link and a message
// all go through the router, so one question here covers them; the browser's Back button and closing the tab are caught below.
import { useEffect } from "react";
import type { AroundNavHandler } from "wouter";

let ask: string | null = null, here = location.href;
const stay = () => { if (!ask) return false; if (!confirm(ask)) return true; ask = null; return false; };

// While `changed`, leaving asks `question` first. Saving calls settled(), so that what follows does not ask.
export function useUnsaved(changed: boolean, question: string) { useEffect(() => { if (!changed) return; ask = question; return () => { ask = null; }; }, [changed, question]); }
export const settled = () => { ask = null; };

export const guarded: AroundNavHandler = (go, to, options) => { if (new URL(to, location.href).pathname !== location.pathname && stay()) return; go(to, options); here = location.href; };
// Registered before the router's own listener (main.tsx loads this first), so a "stay" never reaches it.
addEventListener("popstate", (e) => { if (new URL(here).pathname !== location.pathname && stay()) { e.stopImmediatePropagation(); history.pushState(null, "", here); } else here = location.href; });
addEventListener("beforeunload", (e) => { if (ask) e.preventDefault(); });
