// Scores receipt-scan models against receipts whose values were checked and saved by hand.
//
// Use null in truth.json for anything the photo doesn't show. The data stays outside the repo. Give a folder holding truth.json (an array of saved services:
// id, date, odometer_km, workshop, total_sen, lines [{ description, cost_sen }]) and photos/<id>.
//
//   npx esbuild scripts/scan-eval.ts --bundle --platform=node --format=esm --outfile=<tmp>/scan-eval.mjs
//   OPENROUTER_API_KEY=... node <tmp>/scan-eval.mjs <data folder> <model> [<model> ...] [--skip=14,15] [--runs=2]
//
// Each scan goes through the app's own scanReceipt (same prompt, schema, timeout and parsing).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scanReceipt, type ScanResult } from "../src/openrouter";

type Truth = {
  id: number;
  date: string;
  odometer_km: number | null;
  workshop: string;
  total_sen: number | null;
  lines: { description: string; cost_sen: number | null }[];
};

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const [dir, ...models] = args.filter((a) => !a.startsWith("--"));
const skip = new Set((flag("skip") ?? "").split(",").filter(Boolean).map(Number));
const runs = Number(flag("runs") ?? 1);
const apiKey = process.env.OPENROUTER_API_KEY;
if (!dir || models.length === 0 || !apiKey) {
  console.error("usage: OPENROUTER_API_KEY=... node scan-eval.mjs <data folder> <model> [...] [--skip=ids] [--runs=n]");
  process.exit(1);
}

const truths = (JSON.parse(readFileSync(join(dir, "truth.json"), "utf8")) as Truth[]).filter((t) => !skip.has(t.id));
const today = new Date().toISOString().slice(0, 10);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const sameWorkshop = (a: string, b: string) => {
  const [x, y] = [norm(a), norm(b)];
  return x !== "" && y !== "" && (x.includes(y) || y.includes(x));
};

/** Saved lines whose cost the scan also read on some line, each scanned line used once. */
function costsMatched(truth: Truth, scan: ScanResult) {
  const left = scan.lines.map((l) => l.cost_sen);
  let hit = 0;
  for (const l of truth.lines) {
    const i = left.findIndex((c) => c !== null && l.cost_sen !== null && Math.abs(c - l.cost_sen) <= 1);
    if (i >= 0) {
      hit++;
      left.splice(i, 1);
    }
  }
  return hit;
}

type Score = { failed: boolean; ms: number; date: boolean; odo: boolean; workshop: boolean; total: boolean; lineCount: boolean; costs: number };

// What OpenRouter says each reply cost, and whether the key has run out (then the rest would only fail).
let spent = 0;
let billed = 0;
let outOfCredit = false;
const meteredFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.status === 402 || res.status === 403) outOfCredit = true;
  if (res.ok) {
    const reply = (await res.clone().json().catch(() => null)) as { usage?: { cost?: number } } | null;
    if (typeof reply?.usage?.cost === "number") {
      spent += reply.usage.cost;
      billed++;
    }
  }
  return res;
};

async function scoreOne(model: string, t: Truth): Promise<Score> {
  const bytes = readFileSync(join(dir, "photos", String(t.id)));
  const started = Date.now();
  const scan = await scanReceipt({ bytes, contentType: "image/jpeg" }, { apiKey: apiKey!, model }, today, meteredFetch);
  const ms = Date.now() - started;
  // Turning away a real workshop receipt is as bad as not reading it.
  if (!scan || scan.not_vehicle) return { failed: true, ms, date: false, odo: false, workshop: false, total: false, lineCount: false, costs: 0 };
  return {
    failed: false,
    ms,
    date: scan.date === t.date,
    odo: scan.odometer_km === t.odometer_km,
    workshop: sameWorkshop(scan.workshop ?? "", t.workshop),
    total: t.total_sen === null || scan.total_sen === null ? scan.total_sen === t.total_sen : Math.abs(scan.total_sen - t.total_sen) <= 1,
    lineCount: scan.lines.length === t.lines.length,
    costs: costsMatched(t, scan),
  };
}

const pct = (n: number, of: number) => (of === 0 ? "-" : `${Math.round((100 * n) / of)}%`);
const totalLines = truths.reduce((n, t) => n + t.lines.filter((l) => l.cost_sen !== null).length, 0) * runs;

console.log(`${truths.length} receipts × ${runs} run(s), ${totalLines / runs} priced lines each run\n`);
console.log(["model", "failed", "date", "km", "workshop", "total", "lines#", "costs", "p50 s", "max s", "US$/scan"].join("\t"));

for (const model of models) {
  const scores: (Score & { id: number })[] = [];
  spent = billed = 0;
  for (let r = 0; r < runs; r++) {
    // A few at a time: fast enough, and gentle on rate limits.
    for (let i = 0; i < truths.length; i += 4) {
      const batch = truths.slice(i, i + 4);
      scores.push(...(await Promise.all(batch.map(async (t) => ({ id: t.id, ...(await scoreOne(model, t)) })))));
      if (outOfCredit) {
        console.error(`stopped during ${model}: the key is out of credit or over its limit`);
        process.exit(1);
      }
    }
  }
  const n = scores.length;
  const count = (k: keyof Score) => scores.filter((s) => s[k] === true).length;
  const times = scores.map((s) => s.ms).sort((a, b) => a - b);
  console.log(
    [
      model,
      count("failed"),
      pct(count("date"), n),
      pct(count("odo"), n),
      pct(count("workshop"), n),
      pct(count("total"), n),
      pct(count("lineCount"), n),
      pct(scores.reduce((s, x) => s + x.costs, 0), totalLines),
      (times[Math.floor(n / 2)] / 1000).toFixed(1),
      (times[n - 1] / 1000).toFixed(1),
      billed === 0 ? "-" : (spent / billed).toFixed(4),
    ].join("\t"),
  );
  const misses = scores
    .filter((s) => s.failed || !s.date || !s.odo || !s.total)
    .map((s) => `${s.id}${s.failed ? " failed" : `:${s.date ? "" : " date"}${s.odo ? "" : " km"}${s.total ? "" : " total"}`}`);
  if (misses.length) console.log(`  misses: ${misses.join(", ")}`);
}
