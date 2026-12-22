import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, Pencil, RotateCcw, Star } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, refresh, useLooks, type Look3D, type Project } from "@/lib/api";
import { many, nice } from "@/lib/format";
import { Empty, Loading, Oops, Page, State } from "@/parts/bits";
import { Say } from "@/parts/notes";
import { RunButton } from "@/parts/run";

const STATE = { look: ["warn", "Look at it"], draft: ["idle", "Needs a draft"], redo: ["fail", "To redo"], good: ["ok", "Good"] } as const;
// What to hold a shot against. The same list is in the README for whoever builds a set.
const GOOD = ["You can tell at once what to look at", "Something stands close to the camera, and haze lies in the distance", "The light comes from one side and shapes things", "Something moves", "No blank face close up, and no large part of the picture is empty or black"];
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const Clip = ({ url, label, note, box }: { url: string; label: string; note?: string; box?: React.Ref<HTMLVideoElement> }) => <figure className="min-w-0"><video key={url} ref={box} src={url} aria-label={label} autoPlay={!still()} muted loop playsInline controls className="aspect-video w-full rounded-lg bg-well" /><figcaption className="mt-2 flex flex-wrap items-baseline gap-x-2 text-[13px]"><b className="font-medium">{label}</b>{note && <span className="text-muted-foreground">{note}</span>}</figcaption></figure>;

// Every 3D shot of the film beside the one you measure by. The whole film is rendered only when each of them is good.
export function Three({ p, sel, go }: { p: Project; sel: string | null; go: (id: string) => void }) {
  const q = useLooks(p.slug), video = useRef<HTMLVideoElement>(null), [redo, setRedo] = useState(false), [busy, setBusy] = useState(false); useEffect(() => setRedo(false), [sel]);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const { shots, best } = q.data, x = shots.find((s) => s.id === sel) ?? shots.find((s) => s.state === "look") ?? shots.find((s) => s.state !== "good") ?? shots[0];
  if (!x) return <Page title="3D shots"><Empty title="No 3D shots in this film">When the storyboard has a 3D scene, you look at it here before the film is rendered.</Empty></Page>;
  const good = shots.filter((s) => s.state === "good").length, blank = shots.filter((s) => s.state === "draft" && !s.lost), mine = best?.film === p.slug && best.shot === x.id, up = p.online?.film;
  const say = async (body: { verdict: "good" | "redo"; text?: string }) => {
    setBusy(true);
    try {
      await api(`/projects/${p.slug}/looks/${x.id}`, "POST", { ...body, key: x.key, into: video.current?.currentTime }); await refresh(p.slug);
      const i = shots.indexOf(x), next = [...shots.slice(i + 1), ...shots.slice(0, i)].find((s) => s.state === "look"); toast.success(body.verdict === "good" ? `${x.id} is good` : `${x.id}: noted on Corrections`); go(next?.id ?? x.id); return true;
    } catch (e) { toast.error((e as Error).message); void refresh(p.slug); return false; } finally { setBusy(false); }
  };
  const measure = async () => { try { await api("/best-3d", "PUT", { film: p.slug, shot: x.id }); await refresh(p.slug); toast.success(`Every 3D shot is now shown beside ${x.id}`); } catch (e) { toast.error((e as Error).message); } };
  return (
    <Page title="3D shots" note={up ? "This film is on YouTube, so nothing here is waiting for you. It would be asked again only if you rendered the whole film anew." : "Say whether each 3D shot is good enough. A draft shows half the detail, but the same picture, light and movement. The whole film is rendered only when every shot is good."}
      actions={blank.length > 0 && <RunButton project={p.slug} action="three" params={{ scenes: blank.map((s) => s.id).join(","), draft: true }} variant={shots.some((s) => s.state === "look") ? "outline" : "default"}>Make {many(blank.length, "draft")}</RunButton>}>
      <section aria-label={`Shot ${x.id}`}>
        <div className={cn("grid gap-5", best && !mine && "lg:grid-cols-2")}>
          {x.url ? <Clip box={video} url={x.url} label={`${x.id}, ${nice(x.set)}`} note={x.state === "draft" ? "an older version of it" : x.clip === "draft" ? "draft" : "finished clip"} /> : <div className="grid aspect-video place-items-center rounded-lg border border-dashed p-6 text-center text-muted-foreground"><p>{x.lost ? `${x.lost}.` : "No draft of this shot yet. It takes up to about four minutes and costs nothing."}</p></div>}
          {best && !mine && <Clip url={best.url} label="Your benchmark" note={`${best.film === p.slug ? "" : `${best.film}, `}${best.shot}`} />}
        </div>
        <div className="mt-5 grid gap-x-5 gap-y-6 lg:grid-cols-2">
          <div><State level={STATE[x.state][0]}>{STATE[x.state][1]}</State>
            {x.said?.why && x.state !== "good" && <p className="mt-1 max-w-[60ch]"><span className="text-muted-foreground">{x.said.same ? "You said:" : "Before it changed, you said:"}</span> {x.said.why}</p>}
            {x.said?.verdict === "good" && !x.said.same && <p className="mt-1 text-muted-foreground">It was good, but what it shows has changed since.</p>}
            <p className="mt-2 max-w-[60ch]">{x.says}</p>
            <div className="mt-4">{redo ? <Say label="What is wrong with it?" hint="The faces are blank and half of the picture is black" button="Send it back" close={() => setRedo(false)} save={(text) => say({ verdict: "redo", text })} />
              : <div className="flex flex-wrap gap-2">
                {x.state === "draft" ? !x.lost && <RunButton project={p.slug} action="three" params={{ scenes: x.id, draft: true }}>Make a draft</RunButton> : <>{x.state !== "good" && <Button disabled={busy} onClick={() => void say({ verdict: "good" })}><Check />Good</Button>}<Button variant="outline" disabled={busy} onClick={() => { video.current?.pause(); setRedo(true); }}><RotateCcw />{x.state === "redo" ? "Say more" : "Redo"}</Button></>}
                <Button asChild variant="ghost"><Link href={`/film/${p.slug}/storyboard/${x.id}`}><Pencil />Change the shot</Link></Button>
                {x.url && x.state !== "draft" && !mine && <Button variant="ghost" onClick={() => void measure()}><Star />Use as benchmark</Button>}</div>}</div>
            {mine && <p className="mt-3 text-[13px] text-muted-foreground">The other 3D shots, in every film, are shown beside this one.</p>}
          </div>
          <div><h2 className="mb-2">A good one</h2><ul className="list-disc space-y-1 pl-4 text-muted-foreground">{GOOD.map((g) => <li key={g}>{g}</li>)}</ul></div>
        </div>
      </section>
      <h2 className="mt-10 mb-3">All of them <span className="ml-1 text-[13px] font-normal text-muted-foreground">{good} of {shots.length} good</span></h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-4 gap-y-5">{shots.map((s) => <li key={s.id}><Thumb s={s} on={s === x} pick={() => { go(s.id); document.querySelector("h1")?.scrollIntoView({ block: "center" }); }} /></li>)}</ul>
    </Page>
  );
}
const Thumb = ({ s, on, pick }: { s: Look3D; on: boolean; pick: () => void }) => <button onClick={pick} aria-pressed={on} className="block w-full text-left"><span className={cn("block aspect-video overflow-hidden rounded-md bg-well ring-offset-2 ring-offset-background", on && "ring-2 ring-primary")}>{s.url && <video src={`${s.url}#t=1.5`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden className={cn("size-full object-cover", s.state === "draft" && "opacity-40")} />}</span>
  <span className="mt-2 flex items-baseline justify-between gap-2"><span className="truncate"><b className="font-medium">{s.id}</b> <span className="text-muted-foreground">{nice(s.set)}</span></span><State level={STATE[s.state][0]}>{STATE[s.state][1]}</State></span></button>;
