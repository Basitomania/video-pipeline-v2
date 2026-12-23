// A zip as YouTube Studio gives one, for the tests: { "All.csv": "...", ... }.
import zlib from "node:zlib";
export function zip(files) {
  const parts = [], list = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), z = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); list.push(c, n); at += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(list), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(list.length / 2, 8); e.writeUInt16LE(list.length / 2, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
}
// The viewing curve of one video: `f` gives how many percent are watching at each percent of it.
export const curveZip = (f) => { const rows = (more) => Array.from({ length: 100 }, (_, i) => `${i},${more(i)}`).join("\n"); return zip({
  "Subscribers and non-subscribers.csv": `Video position (%),Subscription status,Absolute audience retention (%)\n${rows((i) => `Subscribed,1\n${i},Not subscribed,2`)}\n`,
  "Organic.csv": `Video position (%),Absolute audience retention (%),Compared to other videos (%)\n${rows(() => "3,50")}\n`, "All.csv": `\uFEFFVideo position (%),Absolute audience retention (%)\n${rows((i) => f(i).toFixed(2))}\n` }); };
export const numbersZip = (rows) => zip({ "Chart data.csv": "Date,Content,Views\n2026-01-01,aaaaaaaaaaa,1\n", "Table data.csv": `Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Average view duration,Impressions,Impressions click-through rate (%)\nTotal,,,,9999,1,1,0:01:00,1,1\n${rows.join("\n")}\n`, "Totals.csv": "Date,Views\n2026-01-01,1\n" });
