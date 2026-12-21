import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "dist");
const apiUrl = process.argv[2] || "http://localhost:3001";
const parsedUrl = new URL(apiUrl);

if (!/^https?:$/.test(parsedUrl.protocol)) {
  throw new Error("API URL must use HTTP or HTTPS.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(path.join(output, "vendor"), { recursive: true });
await cp(
  path.join(root, "..", "backend", "node_modules", "@mozilla", "readability", "Readability.js"),
  path.join(output, "vendor", "Readability.js"),
);
for (const filename of ["popup.html", "popup.css", "popup.js"]) {
  await cp(path.join(root, filename), path.join(output, filename));
}
const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
manifest.host_permissions = [`${parsedUrl.origin}/*`];
await writeFile(path.join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(path.join(output, "config.js"), `globalThis.DAILY_AUDIO_API = ${JSON.stringify(parsedUrl.origin)};\n`);
console.log(`Built extension in ${output} for ${parsedUrl.origin}`);
