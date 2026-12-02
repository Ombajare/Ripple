import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const PRE_FIX_BASELINE_GZIP_BYTES = 12141; // dist/assets/index-D58VVQ0l.js at pre-fix-baseline
const RELEASE_BASELINE_GZIP_BYTES = 12765; // R1 exit baseline on release/r1
const MAX_RELEASE_GROWTH_BYTES = 1024;     // +1 KB gzipped per-release budget
const BUDGET_BYTES = RELEASE_BASELINE_GZIP_BYTES + MAX_RELEASE_GROWTH_BYTES;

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

for (const file of jsFiles) {
  const buf = fs.readFileSync(path.join(assetsDir, file));
  const gz = zlib.gzipSync(buf);
  totalRaw += buf.length;
  totalGzip += gz.length;
  console.log(
    `[size] ${file}: ${buf.length} B raw | ${gz.length} B gzip (${(gz.length / 1000).toFixed(2)} kB)`,
  );
}

const relDelta = totalGzip - RELEASE_BASELINE_GZIP_BYTES;
const cumDelta = totalGzip - PRE_FIX_BASELINE_GZIP_BYTES;
const fmt = (n) => `${n >= 0 ? "+" : ""}${n} B`;

console.log(
  `[size] Total JS: ${totalRaw} B raw | ${totalGzip} B gzip (${fmt(relDelta)} vs R1 ${RELEASE_BASELINE_GZIP_BYTES} B, ${fmt(cumDelta)} vs pre-fix ${PRE_FIX_BASELINE_GZIP_BYTES} B, R2 budget ${BUDGET_BYTES} B)`,
);

if (totalGzip > BUDGET_BYTES) {
  console.error(
    `ERROR: Gzipped JS bundle (${totalGzip} B) exceeds R2 budget (${BUDGET_BYTES} B) by ${totalGzip - BUDGET_BYTES} B.`,
  );
  process.exit(1);
}
