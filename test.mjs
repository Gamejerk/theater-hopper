// Run: node test.mjs   (no dependencies) — checks the listing parser, the day planner, share links and the Worker's guards.
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
assert.equal(html, fs.readFileSync(new URL("./theater-hopper.html", import.meta.url), "utf8"), "index.html and theater-hopper.html differ");
const part = id => html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1];
new Function(html.match(/<script>\n([\s\S]*?)<\/script>/)[1]); // the page script at least parses
const { CHAIN_DATA, chainOf, parseTime, parseTheaters, fromTmdb, readShare, writeShare, matchPlan, check, findDays, gapsOf } =
  new Function(part("data") + part("planner") + "return { CHAIN_DATA, chainOf, parseTime, parseTheaters, fromTmdb, readShare, writeShare, matchPlan, check, findDays, gapsOf }")();

// Trailer times by chain, under the names Fandango really sends
for (const [raw, min] of [["LOOK Dine-In Cinemas", 10], ["Look Cinemas", 10], ["AMC", 25], ["Cinemark Theatres", 20], ["Alamo Drafthouse Cinemas", 20], ["Cinepolis", 18], ["RTSIND", 15]])
  assert.equal(CHAIN_DATA[chainOf(raw)].offset, min, raw);

// Listings
assert.deepEqual(["12:05p", "12:55a", "9:15a", "nope"].map(parseTime), [725, 1495, 555, null]);
const show = (date, x = {}) => ({ date, ticketingJumpPageURL: "https://tickets.fandango.com/x", ...x });
const group = (names, ...showtimes) => ({ amenities: names.map(name => ({ name })), showtimes });
const [th] = parseTheaters({ theaters: [{ id: "A", name: "A", distance: 1.26, chainName: "AMC", theaterMessage: "Feature Presentations Start 10-15 Minutes Following Published Showtimes", movies: [
  { id: 1, title: "Film (2026)", runtime: 100, variants: [
    { filmFormatHeader: "Standard", amenityGroups: [group(["Spanish Dubbed"], show("7:00p")), group(["Laser at AMC"], show("7:00p"), show("9:00p", { isSoldOut: true, ticketingJumpPageURL: "javascript:alert(1)" }))] },
    { filmFormatHeader: "3D", amenityGroups: [group(["Cinemark XD"], show("7:00p"))] }] },
  { id: 2, title: "AMC Scream Unseen: April 6", variants: [{ amenityGroups: [group([], show("8:00p"))] }] }] }] });
assert.equal(th.says, "10-15");
assert.deepEqual(th.films[0].shows.map(s => [s.t, s.f, s.l, s.sold, !!s.u]), [[1140, "Laser", "", false, true], [1140, "XD 3D", "", false, true], [1140, "", "Spanish Dubbed", false, true], [1260, "Laser", "", true, false]]);
assert.equal(th.films[0].t, "Film"); assert.equal(th.films[1].t, "AMC Scream Unseen"); assert.equal(th.films[1].rt, 110);
assert.equal(fromTmdb({ rt: 100 }, { runtime: 108 }).rt, 108);
assert.equal(fromTmdb({ rt: 100 }, { runtime: 160 }).rt, undefined, "a wrong TMDB match must not change the length");

// Share links, new and old
const pair = [th.films[0].shows[1], th.films[1].shows[0]];
const back = readShare(writeShare(pair, "A", "90210", 25, "2026-12-31"));
assert.deepEqual(matchPlan(back.plan, th.films), pair); assert.deepEqual([back.theater, back.zip, back.radius, back.day], ["A", "90210", 25, "2026-12-31"]);
assert.equal(matchPlan(readShare("#plan=1:1140&t=A&z=90210&r=10&d=2026-12-31").plan, th.films)[0], th.films[0].shows[0]);
assert.equal(matchPlan([{ id: 1, t: 5 }], th.films), null); assert.equal(readShare("#plan=x"), null); assert.equal(readShare(""), null);

// Rules: a film may go before the ones already picked
const two = { 1: { rt: 100 }, 2: { rt: 141 } };
assert.equal(check(two, [{ id: 1, t: 855 }], { id: 2, t: 565 }, 10, true).clash.length, 0);
assert.deepEqual([check(two, [{ id: 1, t: 855 }], { id: 2, t: 720 }, 10, true)].map(c => [c.clash.length, c.tight]), [[1, 2]]);

// Planner against brute force over every showing on random small days
let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
for (let round = 0; round < 80; round++) {
  const films = {}, shows = [], buffer = rnd(4) * 5;
  for (let id = 1; id <= 5; id++) { films[id] = { rt: 80 + rnd(80) }; for (let k = 0; k < 3; k++) shows.push({ id, t: 600 + rnd(160) * 5 }); }
  shows.sort((a, b) => a.t - b.t);
  const must = round % 3 === 1 ? [1] : [], fixed = round % 3 === 2 ? [shows.find(s => s.id === 2)] : [], all = [];
  (function go(c, end, wait) {
    if (c.length > 1 && must.every(id => c.some(s => s.id === id)) && fixed.every(f => c.some(s => s.id === f.id && s.t === f.t))) all.push({ n: c.length, wait, short: end - c[0].t, early: end });
    for (const s of shows) if (!c.some(x => x.id === s.id) && (!c.length || s.t >= end + buffer)) go([...c, s], s.t + films[s.id].rt - 8, c.length ? wait + s.t - end : 0);
  })([], 0, 0);
  for (const size of [2, 3, 4, 0]) for (const order of ["wait", "short", "early"]) {
    const n = size || Math.max(0, ...all.map(a => a.n)), want = Math.min(...all.filter(a => a.n === n).map(a => a[order]));
    const got = findDays({ films, shows, buffer, leave: true, must, fixed, size, order });
    assert.equal(got[0]?.[{ wait: "wait", short: "span", early: "end" }[order]] ?? Infinity, want, `${order} ${size} round ${round}`);
    for (const d of got) { assert.equal(d.plan.length, n); assert(gapsOf(films, d.plan, true).every(g => g >= buffer)); }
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
