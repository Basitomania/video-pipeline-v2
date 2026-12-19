// The evidence board: one board for the whole video, pinned up a few items at a time. A scene with
// visual "board" adds items (and red strings) to what earlier board scenes put up; the shot shows the
// whole board as it stands, with the camera on the new items, or pulling back to all of it.
//
// scenes.json:
//   "board": {
//     "add": [
//       { "id": "t-1903", "kind": "tag", "text": "Washington, Nov 18, 1903" },          // opens a cluster
//       { "id": "hay", "kind": "photo", "from": "C1-S3", "text": "John Hay" },         // a scene's photo
//       { "id": "q1", "kind": "note", "text": "How did a Frenchman...?" },             // yellow sticky note
//       { "id": "c1", "kind": "card", "text": "6 miles wide\n$10 million" }            // index card
//     ],
//     "links": [["hay", "bv"]],   // red strings, between any items on the board so far
//     "view": "new"               // "new": settle on the items added here; "all": end on the whole board
//   }
//
// Items join the cluster of the latest tag (a tag starts a new cluster to the right of the last).
// Text on the board must come from the script's facts, like any on-screen text.
import fs from "node:fs";
import path from "node:path";

const COL = 1000; // cluster spacing on the board, px
// Where a cluster's items go, relative to its tag, in order: a loose two-column fan, a row of two at a time so that nothing covers its neighbour.
const SLOTS = [[-210, 250], [220, 270], [-170, 600], [250, 630], [-200, 930], [230, 960], [20, 1270]];
const SIZE = { tag: [380, 70], photo: [300, 370], card: [380, 240], note: [270, 270] };
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const jitter = (id, k, amp) => ((hash(id + k) % 1000) / 1000 - 0.5) * 2 * amp;

export function createBoard() {
  return { items: [], links: [], clusters: [] };
}

// Adds a scene's items to the board; returns the board as this shot shows it.
// `photoFor(sceneId)` returns a file name already copied into the project's public folder, or null.
export function addToBoard(board, spec, shotId, photoFor) {
  const fresh = new Set();
  for (const raw of spec.add ?? []) {
    if (board.items.some((i) => i.id === raw.id)) { console.warn(`  ${shotId}: board item "${raw.id}" already up, skipped`); continue; }
    let it = { ...raw, since: shotId };
    if (it.kind === "photo") {
      const file = it.from ? photoFor(it.from) : null;
      if (file) it.image = file;
      else { console.warn(`  ${shotId}: no photo for board item "${it.id}" (from ${it.from}); shown as a card`); it = { ...it, kind: "card" }; }
    }
    if (it.kind === "tag" || !board.clusters.length) {
      const n = board.clusters.length;
      board.clusters.push({ x: 600 + n * COL, y: 260 + (n % 2) * 170, used: 0 });
      if (it.kind !== "tag") board.clusters.at(-1).used = 0;
    }
    const cl = board.clusters.at(-1);
    let x, y;
    if (it.kind === "tag") { x = cl.x; y = cl.y; }
    else {
      const [dx, dy] = SLOTS[cl.used % SLOTS.length];
      const lap = Math.floor(cl.used / SLOTS.length);
      x = cl.x + dx + jitter(it.id, "x", 30) + lap * 60; y = cl.y + dy + jitter(it.id, "y", 25) + lap * 50;
      cl.used++;
    }
    const [w, h] = SIZE[it.kind] ?? SIZE.card;
    board.items.push({ id: it.id, kind: it.kind, text: it.text ?? "", image: it.image ?? null, x: Math.round(x), y: Math.round(y), w, h,
      rot: +jitter(it.id, "r", it.kind === "tag" ? 2.5 : 4.5).toFixed(2), since: shotId });
    fresh.add(it.id);
  }
  for (const [a, b] of spec.links ?? []) {
    if (!board.items.some((i) => i.id === a) || !board.items.some((i) => i.id === b)) { console.warn(`  ${shotId}: board link ${a}-${b} names an item not on the board, skipped`); continue; }
    if (!board.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) board.links.push({ a, b, since: shotId });
  }
  const W = 600 + board.clusters.length * COL, H = Math.max(1700, ...board.items.map((i) => i.y + i.h / 2 + 100));
  return {
    size: [W, H], view: spec.view === "all" ? "all" : "new",
    items: board.items.map((i) => ({ ...i, fresh: fresh.has(i.id) })),
    links: board.links.map((l) => ({ ...l, fresh: l.since === shotId })),
  };
}

// Copies a scene's first photo into the public folder for the board; returns its public name.
export function boardPhoto(assets, assetDir, pub) {
  return (sceneId) => {
    const f = assets[sceneId]?.images?.[0];
    if (!f || !fs.existsSync(path.join(assetDir, f))) return null;
    const dst = path.join(pub, f);
    if (!fs.existsSync(dst)) fs.copyFileSync(path.join(assetDir, f), dst);
    return f;
  };
}
