import type { ReactNode } from "react";
import { AlertTriangle, Check, Circle, CircleDashed, Copy, Info, LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { Level } from "@/lib/api";

const TONE: Record<string, string> = { ok: "text-ok", warn: "text-warn", fail: "text-fail", info: "text-muted-foreground", live: "text-live", idle: "text-muted-foreground", done: "text-muted-foreground" };
const ICON = { ok: Check, warn: AlertTriangle, fail: X, info: Info, live: LoaderCircle, idle: CircleDashed, done: Check };
// A state is always a word and a shape as well as a colour. "done" is for lists of runs, where nearly all of them are:
// it stays quiet, so the one that failed is the one seen.
export const State = ({ level, children, className }: { level: keyof typeof ICON; children: ReactNode; className?: string }) => {
  const I = ICON[level]; return <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap", TONE[level], className)}><I className={cn("size-3.5 shrink-0", level === "live" && "animate-spin")} strokeWidth={2.25} />{children}</span>;
};
// Once the film is up, a check it failed or a change since is for another upload. A run that broke off still says so.
export const stageUp = (s: string, up: boolean) => (up && (s === "check failed" || s === "stale") ? "up" : s);
export const stageLevel = (s: string): keyof typeof ICON => (s === "done" || s === "before log" || s === "up" ? "ok" : s === "stale" ? "warn" : s === "failed" || s === "check failed" ? "fail" : "idle");
export const stageWord = (s: string) => ({ done: "Done", "before log": "Done", stale: "Out of date", failed: "Failed", "check failed": "Needs fixing", "not run": "Not started", up: "On YouTube" })[s] ?? s;

export const Notes = ({ list }: { list: { level: Level; text: string }[] }) => list.length ? <ul className="space-y-1.5">{list.map((n, i) => { const I = ICON[n.level] ?? Circle; return <li key={i} className="flex gap-2 text-[13px] leading-snug"><I className={cn("mt-0.5 size-3.5 shrink-0", TONE[n.level])} /><span className="min-w-0 break-words">{n.text}</span></li>; })}</ul> : null;

export const Page = ({ title, children, actions, note, wide }: { title: ReactNode; children: ReactNode; actions?: ReactNode; note?: ReactNode; wide?: boolean }) => (
  <div className={cn("mx-auto w-full px-8 pt-7 pb-12 max-md:px-4", wide ? "max-w-none" : "max-w-[1180px]")}>
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3"><div className="min-w-72 flex-1"><h1>{title}</h1>{note && <p className="mt-1 max-w-[76ch] text-pretty text-muted-foreground">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</header>
    {children}
  </div>
);
// Parts are declared out here, never inside another part: one made anew on every redraw loses what was typed into it.
export const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h3 className="mb-2 font-medium">{title}</h3>{children}</section>;
export const Tab = ({ on, pick, label, n }: { on: boolean; pick: () => void; label: string; n: number }) => <button onClick={pick} aria-pressed={on} className={cn("rounded-md px-2.5 py-1 text-[13px] max-md:py-2", on ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{label} {n}</button>;
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="rounded-lg border border-dashed px-8 py-14 text-center"><h2>{title}</h2>{children && <p className="mx-auto mt-1.5 max-w-[56ch] text-muted-foreground">{children}</p>}{action && <div className="mt-5 flex justify-center gap-2">{action}</div>}</div>
);
export const Oops = ({ error, retry }: { error: Error; retry?: () => void }) => (
  <div className="m-8"><Empty title="This could not be loaded" action={retry && <Button variant="outline" onClick={retry}>Try again</Button>}>{error.message}</Empty></div>
);
// A page that is not on this Mac or encrypted, as on a phone, may not use the clipboard directly: then the older way.
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const a = document.createElement("textarea"); a.value = text; a.readOnly = true; a.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px"; document.body.append(a); a.select(); const ok = document.execCommand("copy"); a.remove(); if (!ok) throw new Error("It could not be copied here. Press and hold the text instead");
}
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, set] = useState(false);
  return <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={async () => { try { await copy(text); } catch (e) { return void toast.error((e as Error).message); } set(true); setTimeout(() => set(false), 1500); }}>{done ? <Check /> : <Copy />}{done ? "Copied" : label}</Button>;
}
export const Loading = () => <div className="p-8" aria-busy="true" aria-label="Loading"><div className="h-7 w-64 animate-pulse rounded bg-muted" /><div className="mt-8 grid gap-3">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-muted/60" />)}</div></div>;
