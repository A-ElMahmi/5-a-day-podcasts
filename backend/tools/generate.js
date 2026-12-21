import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractArticle } from "../src/extractArticle.js";
import { generateScript } from "../src/generateScript.js";
import { createRunLogger } from "../src/runLogger.js";
import { generateAudio, listVoices } from "../src/generateAudio.js";
import { uploadAudio } from "../src/audioStorage.js";

const args = process.argv.slice(2);
const jsonOutput = args.includes("--json");
const urls = args.filter(arg => arg !== "--json");
const runId = `${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${process.pid}`;
const runDir = path.join("output", runId);
const logger = await createRunLogger({
  enabled: process.env.LOG_ENABLED !== "false",
  logPath: path.join(runDir, "run.log"),
});

async function main() {
  await mkdir(runDir, { recursive: true });
  if (args.includes("--list-voices")) {
    process.stdout.write(`${JSON.stringify(await listVoices(), null, 2)}\n`);
    return;
  }
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("Set OPENAI_API_KEY in .env or the environment.");
  }
  if (urls.length < 1 || urls.length > 5) {
    throw new Error("Usage: npm run generate -- [--json] <url> [url ...] (1–5 URLs)");
  }
  await logger.info(`Starting generation with ${urls.length} article(s)`);
  const articles = [];
  for (const [index, url] of urls.entries()) {
    try {
      await logger.info(`Loading article ${index + 1}/${urls.length}: ${new URL(url).hostname}`);
      articles.push(await extractArticle(url, { log: message => logger.info(message) }));
    }
    catch (error) {
      throw new Error(`Article extraction failed: ${error.message}`);
    }
  }
  const startedAt = Date.now();
  await logger.info(`Generating script with ${process.env.OPENAI_MODEL ?? "gpt-6.2-sol"}`);
  const script = await generateScript(articles);
  const sources = articles.map(({ title, url }, index) => ({ id: `article-${index + 1}`, title, url }));
  const result = { ...script, sources };
  const textOutput = `${script.title}\n`
    + `${script.wordCount} words · about ${script.estimatedMinutes} minutes\n\n`
    + `${script.turns.map(turn => `${turn.speaker}: ${turn.text}`).join("\n\n")}\n`;
  await logger.info(`Script generated: ${script.wordCount} words in ${Math.round((Date.now() - startedAt) / 1000)}s`);
  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }
  else {
    process.stdout.write(textOutput);
  }
  await writeFile(path.join(runDir, "script.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await writeFile(path.join(runDir, "script.txt"), textOutput, "utf8");
  await writeFile(path.join("output", "latest-script.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await logger.info(`Saved output to ${runDir}`);
  if (!process.env.ELEVEN_LABS_API_KEY || !process.env.MONGODB_URI) {
    throw new Error("Set ELEVEN_LABS_API_KEY and MONGODB_URI to generate and store podcast audio.");
  }
  const audioPath = path.join(runDir, "episode.mp3");
  await logger.info("Generating audio with ElevenLabs Flash v2.5");
  await generateAudio(result, { outputPath: audioPath, workDir: runDir });
  await logger.info(`Audio saved locally: ${audioPath}`);
  await logger.info("Uploading episode audio to MongoDB GridFS");
  const storedAudio = await uploadAudio(audioPath, { filename: `${runId}.mp3`, metadata: { title: result.title } });
  await writeFile(
    path.join(runDir, "audio.json"),
    `${JSON.stringify({ ...storedAudio, localPath: audioPath }, null, 2)}\n`,
    "utf8",
  );
  await logger.info(`Audio stored in MongoDB as ${storedAudio.id}`);
}

try {
  await main();
}
catch (error) {
  await logger.error(error.message);
  process.exitCode = 1;
}
