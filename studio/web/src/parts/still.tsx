import { useState, type ReactNode } from "react";
import { Check, LoaderCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, refresh, type News } from "@/lib/api";
import { ago } from "@/lib/format";

const say = async (slug: string, id: string, body: object, done: string) => { try { await api(`/projects/${slug}/news/${encodeURIComponent(id)}/right`, "POST", body); await refresh(slug); toast.success(done); return true; } catch (e) { toast.error((e as Error).message); return false; } };

// The news check could not confirm a line, or took it for changed, and you know better: it is still so, how you know, and where
// you read it. The answer holds until the words change or a source says it is no longer so. `children`: other buttons beside it.
export function StillTrue({ slug, id, children }: { slug: string; id: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [url, setUrl] = useState(""), [busy, setBusy] = useState(false), at = `still-${id.replace(/\W+/g, "-")}`;
  if (!open) return <div className="mt-1.5 flex flex-wrap gap-2"><Button variant="outline" size="xs" aria-label={`Still true: ${id}`} onClick={() => setOpen(true)}><Check />Still true</Button>{children}</div>;
  return <form className="mt-2 max-w-[76ch]" onSubmit={async (e) => { e.preventDefault(); if (busy || why.trim().length < 3) return; setBusy(true); if (await say(slug, id, { why, url }, `${id}: still true`)) setOpen(false); setBusy(false); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
    <label htmlFor={at} className="text-muted-foreground">How do you know it is still so?</label><Input id={at} autoFocus value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} className="mt-1" />
    <label htmlFor={`${at}-url`} className="mt-2 block text-muted-foreground">Where you read it (optional)</label><Input id={`${at}-url`} type="url" value={url} maxLength={600} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className="mt-1" />
    <div className="mt-2 flex gap-2"><Button type="submit" size="xs" disabled={busy || why.trim().length < 3}>{busy && <LoaderCircle className="animate-spin" />}Save</Button><Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>Cancel</Button></div></form>;
}

// What you answered, with a way to take it back.
export const StillSaid = ({ slug, items }: { slug: string; items: NonNullable<News>["items"] }) => <ul className="mt-3 space-y-3">{items.filter((i) => i.said).map((i) => <li key={i.id} className="flex items-start gap-2 text-[13px] leading-snug"><Check className="mt-0.5 size-3.5 shrink-0 text-ok" /><div className="min-w-0 flex-1 break-words"><p><b className="font-medium">{i.id}</b> Still true: {i.said!.why}</p><p className="text-muted-foreground">{i.said!.url && <><a href={i.said!.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">{new URL(i.said!.url).hostname.replace(/^www\./, "")}</a> · </>}{ago(i.said!.at)}</p></div>
  <Button variant="ghost" size="xs" aria-label={`Take back: ${i.id} is still true`} onClick={() => void say(slug, i.id, { back: true }, `${i.id}: the note is back`)}><Undo2 />Undo</Button></li>)}</ul>;
