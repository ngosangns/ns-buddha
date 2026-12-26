// Bundles a TypeScript entry to a real file (not a data URL) with an inline
// source map, so coverage tools can map V8 ranges back to web/src/*.ts.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const cache = fileURLToPath(new URL("../.test-cache/", import.meta.url));

export async function loadTs(entries, name, options = {}) {
  const outfile = `${cache}${name}.mjs`;
  const input = entries && !Array.isArray(entries) && typeof entries === "object"
    ? { stdin: entries }
    : { entryPoints: Array.isArray(entries) ? entries : [entries] };
  const result = await build({
    ...input,
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    sourcemap: "inline",
    logLevel: "silent",
    define: { "import.meta.env.BASE_URL": '"/"' },
    ...options,
  });
  if (result.outputFiles) {
    await mkdir(cache, { recursive: true });
    await writeFile(outfile, result.outputFiles[0].contents);
  }
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}
