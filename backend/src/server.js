import dotenv from "dotenv";
dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });
import express from "express";
import { MongoClient, ObjectId, GridFSBucket } from "mongodb";
import { extractArticle } from "./extractArticle.js";
import { generateScript } from "./generateScript.js";
import { generateAudio, getAudioDuration } from "./generateAudio.js";
import path from "node:path";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db("news_podcast");
const bucket = new GridFSBucket(db, { bucketName: "audio" });
const startupRecovery = await db.collection("jobs").updateMany(
  { status: { $in: ["queued", "running"] } },
  {
    $set: {
      status: "failed",
      error: "Generation interrupted by server restart. Your articles are still queued and can be retried.",
      failedAt: new Date(),
    },
    $unset: { stage: "", outputPath: "" },
  },
);
if (startupRecovery.modifiedCount) {
  console.warn(`Marked ${startupRecovery.modifiedCount} interrupted podcast job(s) as failed after restart`);
}
const app = express();
app.use(express.json());
const account = (req) => {
  const cookie = req.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith("account="));

  return decodeURIComponent(req.header("x-account-email") || cookie?.slice(8) || "").trim().toLowerCase();
};
app.post("/api/session", (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!email) {
    return res.status(400).json({ error: "Email required" });
  }
  res.cookie("account", email, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  res.json({ email });
});
app.delete("/api/session", (_req, res) => {
  res.clearCookie("account", { path: "/" });
  res.sendStatus(204);
});
app.use("/api", (req, res, next) => account(req) ? next() : res.status(401).json({ error: "Email required" }));
app.get("/api/account", async (req, res) => {
  const owner = account(req);
  const [articles, archive, episodes, jobs] = await Promise.all([
    db.collection("articles").find({ owner, status: "queued" }).sort({ createdAt: -1 }).toArray(),
    db.collection("articles").find({ owner, status: "covered" }).sort({ createdAt: -1 }).toArray(),
    db.collection("episodes").find({ owner }).sort({ createdAt: -1 }).toArray(),
    db.collection("jobs")
      .find({ owner, status: { $in: ["queued", "running"] } })
      .sort({ createdAt: -1 })
      .limit(1)
      .toArray(),
  ]);
  res.json({
    articles: articles.map(publicDoc),
    archive: archive.map(publicDoc),
    episodes: episodes.map(publicEpisode),
    job: jobs[0] ? publicJob(jobs[0]) : null,
  });
});
app.post("/api/articles", async (req, res) => {
  try {
    const u = new URL(req.body.url);
    if (!/^https?:$/.test(u.protocol)) {
      throw Error();
    }
    const col = db.collection("articles"),
      owner = account(req),
      url = u.href;
    const title = typeof req.body.title === "string" ? req.body.title.trim().slice(0, 500) : "";
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
    if (content.length > 1000000) {
      return res.status(413).json({ error: "Article content is too large" });
    }
    let doc = await col.findOne({ owner, url, status: "queued" });
    if (doc) {
      if (content && !doc.content) {
        await col.updateOne({ _id: doc._id, owner }, { $set: { title: title || doc.title, content } });
        doc = { ...doc, title: title || doc.title, content };
      }
      return res.status(200).json(publicDoc(doc));
    }
    doc = { owner, url, title: title || u.hostname, status: "queued", createdAt: new Date() };
    if (content) {
      doc.content = content;
    }
    const out = await col.insertOne(doc);
    res.status(201).json(publicDoc({ ...doc, _id: out.insertedId }));
  }
  catch {
    res.status(400).json({ error: "Enter a valid HTTP(S) URL" });
  }
});
app.delete("/api/articles/:id", async (req, res) => {
  try {
    const result = await db.collection("articles").deleteOne({
      _id: new ObjectId(req.params.id),
      owner: account(req),
      status: "queued",
    });
    return result.deletedCount ? res.sendStatus(204) : res.sendStatus(404);
  }
  catch (error) {
    if (error.name === "BSONError") {
      return res.sendStatus(400);
    }
    throw error;
  }
});
app.post("/api/jobs", async (req, res) => {
  const owner = account(req),
    ids = req.body.articleIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5) {
    return res.status(400).json({ error: "Select 1–5 articles" });
  }
  if (await db.collection("jobs").findOne({ owner, status: { $in: ["queued", "running"] } })) {
    return res.status(409).json({ error: "A generation is already running" });
  }
  const articles = await db.collection("articles").find({
    _id: { $in: ids.map(x => new ObjectId(x)) },
    owner,
    status: "queued",
  }).toArray();
  if (articles.length !== ids.length) {
    return res.status(400).json({ error: "Some articles are unavailable" });
  }
  const { insertedId } = await db.collection("jobs").insertOne({
    owner,
    status: "queued",
    articleIds: articles.map(x => x._id),
    createdAt: new Date(),
  });
  res.status(202).json({ id: String(insertedId), status: "queued" });
  runJob(insertedId, owner, articles).catch(console.error);
});
app.get("/api/jobs/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: "Invalid job ID" });
  }
  const j = await db.collection("jobs").findOne({ _id: new ObjectId(req.params.id), owner: account(req) });
  j ? res.json(publicJob(j)) : res.sendStatus(404);
});
app.get("/api/episodes/:id/audio", async (req, res) => {
  try {
    const e = await db.collection("episodes").findOne({ _id: new ObjectId(req.params.id), owner: account(req) });
    if (!e) {
      return res.sendStatus(404);
    }
    const audioId = new ObjectId(e.audioId),
      file = await db.collection("audio.files").findOne({ _id: audioId });
    if (!file) {
      return res.sendStatus(404);
    }
    const size = file.length;
    res.set({ "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" });
    const range = req.headers.range;
    if (!range) {
      res.set("Content-Length", size);
      return bucket.openDownloadStream(audioId).pipe(res);
    }
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      return res.status(416).set("Content-Range", `bytes */${size}`).end();
    }
    let start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    let end = match[2] && match[1] ? Number(match[2]) : size - 1;
    if (start >= size || end < start) {
      return res.status(416).set("Content-Range", `bytes */${size}`).end();
    }
    end = Math.min(end, size - 1);
    res.status(206).set({ "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
    bucket.openDownloadStream(audioId, { start, end: end + 1 }).pipe(res);
  }
  catch (error) {
    if (error instanceof TypeError || error.name === "BSONError") {
      return res.sendStatus(400);
    }
    res.sendStatus(500);
  }
});
async function runJob(id, owner, articles) {
  const jobs = db.collection("jobs"),
    isProduction = process.env.NODE_ENV === "production",
    runId = `${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}`,
    runDir = isProduction
      ? await mkdtemp(path.join(tmpdir(), "news-podcast-"))
      : path.join(fileURLToPath(new URL("../output/", import.meta.url)), runId);
  await mkdir(runDir, { recursive: true });
  const logger = await (await import("./runLogger.js")).createRunLogger({
    enabled: isProduction || process.env.LOG_ENABLED !== "false",
    logPath: path.join(runDir, "run.log"),
    fileEnabled: !isProduction,
  });
  try {
    await jobs.updateOne(
      { _id: id },
      { $set: { status: "running", stage: "Gathering your stories", progress: 0, outputPath: runDir } },
    );
    const sectionOneStep = 30 / (articles.length + 1);
    await logger.info(`Starting generation with ${articles.length} articles`);
    const full = [];
    for (const a of articles) {
      await logger.info(`Extracting ${a.url}`);
      full.push(a.content ? a : await extractArticle(a.url));
      await jobs.updateOne({ _id: id }, { $inc: { progress: sectionOneStep } });
    }
    await db.collection("articles").bulkWrite(articles.map((a, i) => ({
      updateOne: {
        filter: { _id: a._id },
        update: { $set: { title: full[i].title, content: full[i].content } },
      },
    })));
    await jobs.updateOne({ _id: id }, { $set: { stage: "Shaping the conversation" } });
    const script = await generateScript(full);
    await jobs.updateOne(
      { _id: id },
      { $inc: { progress: sectionOneStep }, $set: { stage: "Bringing the voices to life" } },
    );
    const textOutput = `${script.title}\n`
      + `${script.wordCount} words · about ${script.estimatedMinutes} minutes\n\n`
      + `${script.turns.map(t => `${t.speaker}: ${t.text}`).join("\n\n")}\n`;
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(runDir, "script.json"), JSON.stringify({
      ...script,
      sources: full.map(({ title, url }, i) => ({ id: `article-${i + 1}`, title, url })),
    }, null, 2));
    await writeFile(path.join(runDir, "script.txt"), textOutput);
    await logger.info("Script saved");
    const file = path.join(runDir, "episode.mp3");
    const sectionTwoStep = 70 / (script.turns.length + 2);
    await generateAudio(script, {
      outputPath: file,
      workDir: runDir,
      onClipComplete: () => jobs.updateOne({ _id: id }, { $inc: { progress: sectionTwoStep } }),
      onStage: stage => jobs.updateOne({ _id: id }, { $inc: { progress: sectionTwoStep }, $set: { stage } }),
    });
    await logger.info("Audio generated");
    await jobs.updateOne({ _id: id }, { $set: { stage: "Packing up your podcast" } });
    const up = bucket.openUploadStream(`${id}.mp3`, { contentType: "audio/mpeg" });
    const { createReadStream } = await import("node:fs");
    await new Promise((ok, no) => createReadStream(file).pipe(up).on("finish", ok).on("error", no));
    const episode = {
      owner,
      title: script.title,
      createdAt: new Date(),
      sources: full.map(({ title, url }) => ({ title, url })),
      script,
      audioId: String(up.id),
      duration: await getAudioDuration(file),
    };
    const saved = await db.collection("episodes").insertOne(episode);
    await db.collection("articles").updateMany(
      { _id: { $in: articles.map(a => a._id) } },
      { $set: { status: "covered", episodeId: saved.insertedId } },
    );
    await jobs.updateOne({ _id: id }, { $inc: { progress: sectionTwoStep } });
    await jobs.updateOne(
      { _id: id },
      { $set: { status: "completed", stage: "Your next listen is ready", progress: 100, episodeId: saved.insertedId } },
    );
    await logger.info("Generation completed");
  }
  catch (e) {
    await logger.error(e.stack || e.message);
    await jobs.updateOne({ _id: id }, { $set: { status: "failed", error: e.message } });
  }
  finally {
    if (isProduction) {
      await rm(runDir, { recursive: true, force: true });
    }
  }
}
function publicDoc(d) {
  return {
    ...d,
    id: String(d._id),
    _id: undefined,
    owner: undefined,
    content: undefined,
  };
}
function publicJob(job) {
  return { ...job, id: String(job._id), _id: undefined, owner: undefined };
}
function publicEpisode(e) {
  return { ...e, id: String(e._id), _id: undefined, owner: undefined, audioUrl: `/api/episodes/${e._id}/audio` };
}
const webDist = fileURLToPath(new URL("../../web/dist", import.meta.url));
app.use(express.static(webDist));
app.get("/{*path}", (req, res) => res.sendFile(path.join(webDist, "index.html")));
app.listen(Number(process.env.PORT) || 3001, "0.0.0.0", () => console.log("API listening"));
