import { useEffect, useState } from "react";
import { LoaderCircle, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, qc, usePhones, type Phones, type Way } from "@/lib/api";
import { ago } from "@/lib/format";
import { Loading, Notes, Oops, Page, State } from "@/parts/bits";

const ask = async (url: string, method: string, body?: unknown) => { try { await api(`/phone${url}`, method, body); await qc.invalidateQueries({ queryKey: ["phone"] }); } catch (e) { toast.error((e as Error).message); } };
type Mac = Extract<Phones, { here: "mac" }>;

// Dark on white whatever the page's colours are, with the quiet edge a camera needs.
function Code({ rows }: { rows: string[] }) {
  const n = rows.length + 8; return <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code for your phone’s camera" shapeRendering="crispEdges" className="w-full max-w-60 rounded-lg"><rect width={n} height={n} fill="#fff" /><path fill="#000" d={rows.map((r, y) => [...r].map((c, x) => (c === "1" ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("")} /></svg>;
}

function Pair({ d, code }: { d: Mac; code: NonNullable<Mac["code"]> }) {
  const ways = ([["name", "By name"], ["number", "By number"], ["tail", "Tailscale"]] as const).filter(([k]) => d.ways[k]), [pick, setPick] = useState<(typeof ways)[number][0]>(ways[0]?.[0] ?? "number"), way: Way = d.ways[pick] ?? d.ways[ways[0]?.[0] ?? "number"], [left, setLeft] = useState(0);
  useEffect(() => { const tell = () => { const s = Math.round((code.until - Date.now()) / 1000); setLeft(Math.max(0, s)); if (s <= 0) void qc.invalidateQueries({ queryKey: ["phone"] }); }; tell(); const t = setInterval(tell, 1000); return () => clearInterval(t); }, [code.until]);
  if (!way?.qr) return null;
  return <section aria-label="Pair a phone" className="grid gap-x-7 gap-y-5 rounded-lg bg-card p-5 sm:grid-cols-[15rem_minmax(0,1fr)]"><Code rows={way.qr} />
    <div className="min-w-0"><h2>Point the phone’s camera at this</h2><p className="mt-1 text-muted-foreground">Open the link it shows and press “Pair this phone”. The phone has to be on the same {pick === "tail" ? "Tailscale network" : "Wi-Fi as this Mac"}.</p>
      <dl className="mt-4 grid gap-3"><div><dt className="text-[13px] text-muted-foreground">Or type this address on the phone</dt><dd className="font-medium break-all">{way.url}</dd></div><div><dt className="text-[13px] text-muted-foreground">and this code</dt><dd className="font-mono text-lg font-medium tracking-widest">{code.value.slice(0, 4)} {code.value.slice(4)}</dd></div></dl>
      <p className="mt-3 text-[13px] text-muted-foreground">For one phone, for another {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.</p>
      {ways.length > 1 && <div className="mt-4 border-t pt-3"><div className="flex flex-wrap gap-1.5" role="group" aria-label="Which address">{ways.map(([k, label]) => <Button key={k} size="xs" variant={pick === k ? "secondary" : "ghost"} aria-pressed={pick === k} onClick={() => setPick(k)}>{label}</Button>)}</div><p className="mt-1.5 text-[13px] text-muted-foreground">{pick === "name" ? "The name stays the same on every network. If the phone cannot find it, use the number." : pick === "number" ? "The router can give this Mac another number one day. Then the phone has to be paired again." : "This one also works away from home, and is encrypted."}</p></div>}</div></section>;
}

export function Phone() {
  const q = usePhones(), [busy, setBusy] = useState(false); useEffect(() => { document.title = "On your phone"; }, []);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const d = q.data, act = async (what: string) => { setBusy(true); await ask("", "POST", { do: what }); setBusy(false); };
  if (d.here === "phone") return <Page title="This phone"><p className="text-muted-foreground">Paired as “{d.name}”. {d.paid ? "It may approve work that costs money." : "It may not spend money."} You can change that on the Mac, under “On your phone”.</p></Page>;
  const some = d.ways.name || d.ways.number || d.ways.tail;
  return <Page title="On your phone" note="Watch the preview, leave notes, read the runs and approve pictures from your phone. This Mac does the work, so it has to be awake with the Studio running."
    actions={<label className="flex items-center gap-2.5"><Switch checked={d.on} disabled={busy} onCheckedChange={(v) => void act(v ? "on" : "off")} />{d.on ? "On" : "Off"}</label>}>
    <div className="max-w-[46rem] space-y-8">
      {!d.on ? <Notes list={[{ level: "info", text: "While it is off, only this Mac can open the Studio. Turned on, it stays on until you turn it off or close the Studio. macOS may ask whether “node” may accept connections: a phone gets through only if you allow that." }]} />
        : <>{d.problem ? <Notes list={[{ level: "fail", text: `The Studio cannot be reached from a phone: ${d.problem}.` }]} /> : !some ? <Notes list={[{ level: "warn", text: "This Mac is on no Wi-Fi or cable network now. It is looked for again every few seconds." }]} /> : d.code ? <Pair key={d.code.value} d={d} code={d.code} /> : null}
          {some && !d.problem && <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Button variant={d.code || d.phones.length ? "outline" : "default"} disabled={busy} onClick={() => void act("code")}>{busy ? <LoaderCircle className="animate-spin" /> : <Smartphone />}{d.code ? "Make a new code" : "Add a phone"}</Button></div>}
          <p className="max-w-[68ch] text-[13px] text-muted-foreground">On Wi-Fi, what goes between the phone and this Mac is not encrypted. Use it on a network you trust, such as your home’s, and turn it off elsewhere.{d.ways.tail ? "" : " With Tailscale on both, it is encrypted and works away from home too."}</p></>}
      {d.phones.length > 0 && <section><h2 className="mb-1">Paired phones</h2><ul className="divide-y border-y">{d.phones.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3"><div><p className="font-medium">{p.name}</p><p className="text-[13px] text-muted-foreground">Last seen {ago(p.seen)}, paired {ago(p.at)}</p></div>
        <div className="flex flex-wrap items-center gap-4"><label className="flex items-center gap-2 text-[13px]"><Switch size="sm" checked={p.paid} onCheckedChange={(v) => void ask(`/${p.id}`, "PUT", { paid: v })} />May spend money</label><Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => { if (confirm(`Remove “${p.name}”? It has to be paired again to open the Studio.`)) void ask(`/${p.id}`, "DELETE"); }}>Remove</Button></div></li>)}</ul>
        <p className="mt-2 max-w-[68ch] text-[13px] text-muted-foreground">Without “May spend money” a phone sees what something costs, but cannot start it. Remove a phone you lost.</p></section>}
      {d.on && d.listening && !d.phones.length && !d.code && <State level="idle">No phone is paired yet</State>}
    </div></Page>;
}
