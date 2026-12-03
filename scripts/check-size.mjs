import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const PRE_FIX_BASELINE_GZIP_BYTES = 12141; // dist/assets/index-D58VVQ0l.js at pre-fix-baseline
const R1_EXIT_GZIP_BYTES = 12765;          // release/r1 exit
const TASK_BASELINE_GZIP_BYTES = 12580;    // Kids Edition exit (entry JS; kids.js loads lazily)
const MAX_TASK_GROWTH_BYTES = 1024;        // Rule 4: flag growth > 1 KB gzipped per task
const BUDGET_BYTES = TASK_BASELINE_GZIP_BYTES + MAX_TASK_GROWTH_BYTES;

const assetsDir = path.resolve("dist", "assets");
if (!fs.existsSync(assetsDir)) {
  console.error("ERROR: dist/assets directory not found. Run vite build first.");
  process.exit(1);
}

const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js"));
if (jsFiles.length === 0) {
  console.error("ERROR: No JS bundles found in dist/assets.");
  process.exit(1);
}

let totalRaw = 0;
let totalGzip = 0;
let entryGzip = 0;

for (const file of jsFiles) {
  const buf = fs.readFileSync(path.join(assetsDir, file));
  const gz = zlib.gzipSync(buf);
  totalRaw += buf.length;
  totalGzip += gz.length;
  if (file.startsWith("index-")) {
    entryGzip = gz.length;
  }
  console.log(
    `[size] ${file}: ${buf.length} B raw | ${gz.length} B gzip (${(gz.length / 1000).toFixed(2)} kB)`,
  );
}

const measuredGzip = entryGzip || totalGzip;
const taskDelta = measuredGzip - TASK_BASELINE_GZIP_BYTES;
const r1Delta = measuredGzip - R1_EXIT_GZIP_BYTES;
const cumDelta = measuredGzip - PRE_FIX_BASELINE_GZIP_BYTES;
const fmt = (n) => `${n >= 0 ? "+" : ""}${n} B`;

console.log(
  `[size] Entry JS: ${measuredGzip} B gzip (${fmt(taskDelta)} task, ${fmt(r1Delta)} vs R1, ${fmt(cumDelta)} vs pre-fix ${PRE_FIX_BASELINE_GZIP_BYTES} B, budget ${BUDGET_BYTES} B) | Total all chunks: ${totalRaw} B raw / ${totalGzip} B gzip`,
);

if (measuredGzip > BUDGET_BYTES) {
  console.error(
    `ERROR: Entry gzipped JS bundle (${measuredGzip} B) exceeds task budget (${BUDGET_BYTES} B) by ${measuredGzip - BUDGET_BYTES} B.`,
  );
  process.exit(1);
}
