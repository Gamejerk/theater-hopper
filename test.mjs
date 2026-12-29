// Run: node test.mjs   (no dependencies) — checks the schedule search and the Worker's guards.
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
assert.equal(html, fs.readFileSync(new URL("./theater-hopper.html", import.meta.url), "utf8"), "index.html and theater-hopper.html differ");

const code = html.match(/const COMBO_WORKER_CODE = `([\s\S]*?)`;/)[1];
const search = (data) => { let out; const self = { postMessage: d => (out = d) }; new Function("self", code)(self); self.onmessage({ data }); return out; };

// Compare with brute force over every showing on random small days
let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
for (let round = 0; round < 60; round++) {
  const runtimes = {}, screenings = [], buffer = rnd(4) * 5;
  for (let id = 1; id <= 5; id++) { runtimes[id] = 80 + rnd(80); for (let k = 0; k < 3; k++) screenings.push({ movieId: id, posted: 600 + rnd(160) * 5 }); }
  screenings.sort((a, b) => a.posted - b.posted);
  const locks = round % 3 ? [] : [{ movieId: 1, showtime: round % 2 ? screenings.find(s => s.movieId === 1).posted : null }];
  const all = [];
  (function go(c, end, gap) {
    if (c.length > 1 && locks.every(l => c.some(s => s.movieId === l.movieId && (!l.showtime || l.showtime === s.posted)))) all.push({ n: c.length, gap, total: end - c[0].posted });
    for (const s of screenings) if (!c.some(x => x.movieId === s.movieId) && (!c.length || s.posted >= end + buffer))
      go([...c, s], s.posted + runtimes[s.movieId] - 8, c.length ? gap + s.posted - end : 0);
  })([], 0, 0);
  const order = { most: (a, b) => b.n - a.n || a.gap - b.gap, gaps: (a, b) => a.gap - b.gap || b.n - a.n, shortest: (a, b) => a.total - b.total || b.n - a.n };
  for (const preset in order) {
    const want = all.sort(order[preset])[0], got = search({ screenings, buffer, runtimes, skipCredits: true, ce: 8, preset, locks }).best[0];
    assert.deepEqual(got && { n: got.movieCount, gap: got.totalGap, total: got.totalTime }, want && { ...want, ...(preset === "shortest" ? { gap: got.totalGap } : { total: got.totalTime }) }, `${preset} round ${round}`);
  }
}

const src = fs.readFileSync(new URL("./theater-hopper-worker.js", import.meta.url), "utf8");
const worker = (await import("data:text/javascript," + encodeURIComponent(src))).default;
const cache = new Map(); let calls = [], body = '{"theaters":[]}';
globalThis.caches = { default: { match: async k => cache.get(k)?.clone(), put: async (k, v) => void cache.set(k, v) } };
globalThis.fetch = async u => { calls.push(String(u)); return new Response(body); };
const status = async p => (await worker.fetch(new Request("https://w" + p), { TMDB_API_KEY: "k" })).status;
assert.equal(await status("/theaters?zip=abc&date=2026-12-30"), 400);
assert.equal(await status("/tmdb/configuration"), 404);
assert.equal(calls.length, 0);
assert.equal(await status("/tmdb/search/movie?query=a"), 200);
assert.equal(await status("/tmdb/movie/12"), 200);
body = '{"error":true}';
await status("/theaters?zip=11111&date=2026-12-30"); const n = calls.length;
await status("/theaters?zip=11111&date=2026-12-30");
assert.equal(calls.length, n + 1, "Fandango errors must not be cached");
console.log("ok");
