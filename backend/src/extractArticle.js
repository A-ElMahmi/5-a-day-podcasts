import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";

export async function extractArticle(url, { cacheDir = "cache/articles", log = () => {} } = {}) {
  const parsedUrl = new URL(url);
  if (!/^https?:$/.test(parsedUrl.protocol)) {
    throw new Error(`Unsupported URL protocol: ${url}`);
  }
  const filename = `${parsedUrl.hostname}_${createHash("sha256").update(url).digest("hex")}.json`;
  const cachePath = path.join(cacheDir, filename);
  try {
    const cached = JSON.parse(await readFile(cachePath, "utf8"));
    log(`Article cache hit: ${parsedUrl.hostname}`);
    return cached;
  }
  catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) {
      throw error;
    }
  }
  log(`Article cache miss: ${parsedUrl.hostname}`);
  const response = await fetch(parsedUrl, {
    headers: { "User-Agent": "NewsPodcastPrototype/0.1 (article extraction)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`Could not fetch ${url} (${response.status} ${response.statusText}).`);
  }
  const html = await response.text();
  const dom = new JSDOM(html, { url: response.url });
  const article = new Readability(dom.window.document).parse();
  if (!article?.textContent?.trim()) {
    throw new Error(`Could not extract readable article text from ${url}.`);
  }
  const result = {
    title: article.title || parsedUrl.hostname,
    url,
    content: article.textContent.trim(),
    extractedAt: new Date().toISOString(),
  };
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cachePath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  log(`Article cached: ${parsedUrl.hostname} (${result.content.split(/\s+/).length} words)`);
  return result;
}
