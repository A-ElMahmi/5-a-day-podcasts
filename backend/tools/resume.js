import dotenv from "dotenv";
import { access, copyFile, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { constants, createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient, ObjectId, GridFSBucket } from "mongodb";
import { extractArticle } from "../src/extractArticle.js";
import { generateScript } from "../src/generateScript.js";
import { generateClips, getAudioDuration, mixTheme, stitchClips } from "../src/generateAudio.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const stages = ["script", "clips", "stitch", "save", "mix"];
const args = process.argv.slice(2).filter(argument => argument !== "--");

async function main() {
  if (args[0] === "--list") {
    await listRuns();
    return;
  }
  const runId = args.find(arg => !arg.startsWith("--"));
  if (!runId) {
    throw new Error("Usage: npm run resume -- --list | <run-id> [--from stage] [--only]");
  }
  const runDir = await findRun(runId);
  const from = args.includes("--from") ? args[args.indexOf("--from") + 1] : await nextStage(runDir);
  const only = args.includes("--only");
  if (!stages.includes(from)) {
    throw new Error(`Unknown stage: ${from}`);
  }
  if (from === "mix") {
    await repairMix(runDir, only);
    return;
  }
  const scriptPath = path.join(runDir, "script.json");
  let script = await readJson(scriptPath);
  if (from === "script") {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("Set OPENAI_API_KEY to regenerate the script.");
    }
    const articles = await Promise.all(script.sources.map(source => extractArticle(source.url)));
    script = { ...await generateScript(articles), sources: script.sources };
    await writeFile(scriptPath, `${JSON.stringify(script, null, 2)}\n`);
  }
  if (from === "clips" || from === "script") {
    await generateClips(script, runDir);
    if (only) {
      return;
    }
  }
  if (["clips", "script", "stitch"].includes(from)) {
    await stitchClips(script, path.join(runDir, "episode.mp3"), runDir);
    if (only) {
      return;
    }
  }
  if (from === "save" || !only) {
    await saveRun(runId, runDir, script);
  }
}

async function repairMix(runDir, only) {
  const file = path.join(runDir, "episode.mp3");
  const original = path.join(runDir, "episode-before-mix.mp3");
  const mixed = path.join(runDir, "episode-mixed.mp3");
  try {
    await copyFile(file, original, constants.COPYFILE_EXCL);
  }
  catch (error) {
    if (error.code !== "EEXIST") {
      throw error;
    }
  }
  await mixTheme(original, mixed, runDir, { repair: true });
  const duration = await getAudioDuration(mixed);
  if (!only) {
    await replaceEpisodeAudio(runDir, mixed, duration);
  }
  await rename(mixed, file);
  console.log(`Repaired episode: ${duration.toFixed(2)} seconds`);
}

async function replaceEpisodeAudio(runDir, file, duration) {
  const runId = path.basename(runDir);
  const jobId = runId.match(/_([a-f\d]{24})$/i)?.[1];
  if (!jobId) {
    throw new Error("Mix publishing requires a web job run ID.");
  }
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  try {
    const db = client.db("news_podcast");
    const job = await db.collection("jobs").findOne({ _id: new ObjectId(jobId) });
    const episodes = db.collection("episodes");
    const episode = job?.episodeId && await episodes.findOne({ _id: job.episodeId, owner: job.owner });
    if (!episode) {
      throw new Error("The original episode could not be found.");
    }
    const bucket = new GridFSBucket(db, { bucketName: "audio" });
    const upload = bucket.openUploadStream(`${jobId}-mixed.mp3`, { contentType: "audio/mpeg" });
    try {
      await pipeline(createReadStream(file), upload);
      const result = await episodes.updateOne(
        { _id: episode._id, audioId: episode.audioId },
        { $set: { audioId: String(upload.id), duration } },
      );
      if (!result.matchedCount) {
        throw new Error("The episode changed during the repair.");
      }
    }
    catch (error) {
      const current = await episodes.findOne({ _id: episode._id });
      if (current?.audioId !== String(upload.id)) {
        await bucket.delete(upload.id).catch(cleanupError => console.error(cleanupError.message));
        throw error;
      }
    }
    const saved = await episodes.findOne({ _id: episode._id });
    const audio = await db.collection("audio.files").findOne({ _id: upload.id });
    if (saved?.audioId !== String(upload.id) || saved.duration !== duration || !audio) {
      throw new Error("Could not verify the repaired episode in MongoDB.");
    }
    console.log("Verified updated episode in MongoDB.");
  }
  finally {
    await client.close();
  }
}

async function listRuns() {
  for (const root of ["backend/output", "output"]) {
    let entries = [];
    try {
      entries = await readdir(root, { withFileTypes: true });
    }
    catch {
      continue;
    }
    for (const entry of entries.filter(item => item.isDirectory())) {
      const directory = path.join(root, entry.name);
      try {
        const script = await readJson(path.join(directory, "script.json"));
        const items = await readdir(directory);
        const clipCount = items.filter(item => /^turn-\d+\.mp3$/.test(item)).length;
        process.stdout.write(`${entry.name}  ${script.turns.length} turns  ${clipCount} clips\n`);
      }
      catch {
        process.stdout.write(`${entry.name}  no saved script\n`);
      }
    }
  }
}

async function findRun(runId) {
  for (const root of ["backend/output", "output"]) {
    const runDir = path.resolve(root, runId);
    try {
      await access(runDir);
      return runDir;
    }
    catch {
      // Continue searching the other run directory.
    }
  }
  throw new Error(`Run not found: ${runId}`);
}

async function nextStage(runDir) {
  try {
    await access(path.join(runDir, "script.json"));
  }
  catch {
    return "script";
  }
  try {
    const script = await readJson(path.join(runDir, "script.json"));
    const items = await readdir(runDir);
    const clipCount = items.filter(item => /^turn-\d+\.mp3$/.test(item)).length;
    if (clipCount < script.turns.length) {
      return "clips";
    }
    await access(path.join(runDir, "episode.mp3"));
    return "save";
  }
  catch {
    return "stitch";
  }
}

async function saveRun(runId, runDir, script) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("Set MONGODB_URI to save the episode.");
  }
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db("news_podcast");
    const jobs = db.collection("jobs");
    const jobId = runId.match(/[a-f\d]{24}$/i)?.[0];
    const job = jobId ? await jobs.findOne({ _id: new ObjectId(jobId) }) : null;
    const bucket = new GridFSBucket(db, { bucketName: "audio" });
    const file = path.join(runDir, "episode.mp3");
    if (!await db.collection("episodes").findOne({ recoveryKey: runId })) {
      const upload = bucket.openUploadStream(`${runId}.mp3`, { contentType: "audio/mpeg" });
      await pipeline(createReadStream(file), upload);
      const episode = {
        ...(job?.owner ? { owner: job.owner } : {}),
        title: script.title,
        createdAt: new Date(),
        sources: script.sources,
        script,
        audioId: String(upload.id),
        duration: await getAudioDuration(file),
        recoveryKey: runId,
      };
      const saved = await db.collection("episodes").insertOne(episode);
      if (job) {
        await db.collection("articles").updateMany(
          { _id: { $in: job.articleIds } },
          { $set: { status: "covered", episodeId: saved.insertedId } },
        );
        await jobs.updateOne({ _id: job._id }, { $set: { status: "completed", episodeId: saved.insertedId } });
      }
    }
  }
  finally {
    await client.close();
  }
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
