import { access, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const themePath = fileURLToPath(new URL("./assets/podcast-theme.wav", import.meta.url));
const deliveryTags = new Set(["curious", "thoughtful", "surprised", "concerned", "chuckles"]);

const DEFAULT_VOICES = [
  { name: "Jade", id: "g7LVvkPWALzPxOQbF6OE", role: "HOST" },
  { name: "Lawrence", id: "ktkP7Nsj67dw2zcplQYt", role: "EXPERT" },
];

export async function listVoices() {
  const response = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100&include_custom_rates=false", {
    headers: { "xi-api-key": requiredKey() },
  });
  if (!response.ok) {
    throw new Error(`ElevenLabs voice list failed (${response.status}): ${await response.text()}`);
  }
  const data = await response.json();

  return data.voices.map(({ name, voice_id, category, preview_url, labels }) => ({
    name,
    id: voice_id,
    category,
    previewUrl: preview_url,
    labels,
  }));
}

export async function generateAudio(transcript, { outputPath, workDir } = {}) {
  if (!transcript?.turns?.length) {
    throw new Error("Transcript must contain dialogue turns.");
  }
  const directory = workDir ?? path.dirname(outputPath);
  await mkdir(directory, { recursive: true });
  await mkdir(path.dirname(outputPath), { recursive: true });
  await generateClips(transcript, directory);
  await stitchClips(transcript, outputPath, directory);
  return outputPath;
}

export async function stitchClips(transcript, outputPath, workDir) {
  const directory = workDir ?? path.dirname(outputPath);
  const clips = transcript.turns.map((_, index) => path.join(
    directory,
    `turn-${String(index + 1).padStart(3, "0")}.mp3`,
  ));
  for (const clip of clips) {
    await access(clip);
  }
  const concatList = path.join(directory, "audio-clips.txt");
  const dialoguePath = path.join(directory, "dialogue.mp3");
  await writeFile(concatList, clips.map(clip => `file '${path.basename(clip)}'`).join("\n"), "utf8");
  await runFfmpeg(["-f", "concat", "-safe", "0", "-i", path.resolve(concatList)], dialoguePath, directory);
  await mixTheme(dialoguePath, outputPath, directory);
  await rm(concatList, { force: true });
  await rm(dialoguePath, { force: true });
  await Promise.all(clips.map(clip => rm(clip, { force: true })));
  return outputPath;
}

export async function generateClips(transcript, directory) {
  const voices = {
    HOST: { id: process.env.ELEVENLABS_HOST_VOICE_ID ?? DEFAULT_VOICES[0].id },
    EXPERT: { id: process.env.ELEVENLABS_EXPERT_VOICE_ID ?? DEFAULT_VOICES[1].id },
  };
  const clips = [];
  let usedDeliveryTags = 0;
  for (const [index, turn] of transcript.turns.entries()) {
    const voice = voices[turn.speaker];
    if (!voice) {
      throw new Error(`Unsupported speaker in transcript turn ${index + 1}: ${turn.speaker}`);
    }
    const clip = path.join(directory, `turn-${String(index + 1).padStart(3, "0")}.mp3`);
    try {
      await access(clip);
      clips.push(clip);
      continue;
    }
    catch {
      // Generate only when a clip is missing.
    }
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice.id}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": requiredKey(), "Content-Type": "application/json", "Accept": "audio/mpeg" },
      body: JSON.stringify({
        text: speechText(turn, usedDeliveryTags),
        model_id: "eleven_v4",
        apply_text_normalization: "on",
      }),
    });
    if (!response.ok) {
      throw new Error(`ElevenLabs audio failed on turn ${index + 1} (${response.status}): ${await response.text()}`);
    }
    await writeFile(clip, Buffer.from(await response.arrayBuffer()));
    clips.push(clip);
    if (deliveryTags.has(turn.deliveryTag) && usedDeliveryTags < 5) {
      usedDeliveryTags++;
    }
  }
  return clips;
}

function speechText(turn, usedDeliveryTags) {
  const tag = turn.deliveryTag;
  return deliveryTags.has(tag) && usedDeliveryTags < 5 ? `[${tag}] ${turn.text}` : turn.text;
}

export async function mixTheme(dialoguePath, outputPath, directory, { repair = false } = {}) {
  const duration = await getAudioDuration(dialoguePath);
  const dialogueEnd = duration + (repair ? 0 : 2);
  const outroOverlap = Math.min(15, dialogueEnd);
  const outroDelay = dialogueEnd - outroOverlap;
  const outroTrim = 15 - outroOverlap;
  const intro = repair
    ? "atrim=start=6:end=20,asetpts=PTS-STARTPTS,volume=0.16,afade=d=1,"
    + "afade=t=out:st=1:d=13,adelay=6000:all=1"
    : "atrim=duration=20,asetpts=PTS-STARTPTS,volume=0.16,afade=d=0.5,afade=t=out:st=2:d=18";
  const filter = [
    repair ? "[0:a]asetpts=PTS-STARTPTS[voice]" : "[0:a]adelay=2000:all=1[voice]",
    `[1:a]${intro}[intro]`,
    `[2:a]atrim=start=${outroTrim}:end=24,asetpts=PTS-STARTPTS,volume=0.16,`
    + `afade=d=3,afade=t=out:st=${23 - outroTrim}:d=1[outro]`,
    `[outro]adelay=${Math.round(outroDelay * 1000)}|${Math.round(outroDelay * 1000)}[delayedOutro]`,
    "[voice][intro][delayedOutro]amix=inputs=3:duration=longest:normalize=0,alimiter=limit=0.95[mix]",
  ].join(";");
  await runFfmpeg([
    "-i",
    path.resolve(dialoguePath),
    "-i",
    themePath,
    "-i",
    themePath,
    "-filter_complex",
    filter,
    "-map",
    "[mix]",
    "-codec:a",
    "libmp3lame",
    "-b:a",
    "128k",
  ], outputPath, directory);
}

export function getAudioDuration(audioPath) {
  return new Promise((resolve, reject) => {
    const process = spawn("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      audioPath,
    ], { stdio: ["ignore", "pipe", "inherit"] });
    let output = "";
    process.stdout.on("data", chunk => output += chunk);
    process.on("error", reject);
    process.on("close", (code) => {
      const duration = Number(output.trim());
      code === 0 && Number.isFinite(duration)
        ? resolve(duration)
        : reject(new Error(`ffprobe failed to read audio duration (status ${code})`));
    });
  });
}

function requiredKey() {
  if (!process.env.ELEVEN_LABS_API_KEY) {
    throw new Error("Set ELEVEN_LABS_API_KEY in backend/.env.");
  }
  return process.env.ELEVEN_LABS_API_KEY;
}

function runFfmpeg(args, outputPath, directory) {
  return new Promise((resolve, reject) => {
    const process = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        ...args,
        path.resolve(outputPath),
      ],
      { cwd: directory, stdio: ["ignore", "ignore", "inherit"] },
    );
    process.on("error", reject);
    process.on("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited with status ${code}`)));
  });
}
