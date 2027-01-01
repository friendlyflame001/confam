/** Run once while the container is built: leaves a brotli copy beside every page file, so the small host never has to compress. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";

const WEB = new URL("./web/", import.meta.url);
for (const f of readdirSync(WEB)) if (/\.(js|css|svg|json)$/.test(f)) {
  const raw = readFileSync(new URL(f, WEB));
  writeFileSync(new URL(`${f}.br`, WEB), brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
}
