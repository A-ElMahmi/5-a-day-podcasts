import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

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
  const voices = {
    HOST: { id: process.env.ELEVENLABS_HOST_VOICE_ID ?? DEFAULT_VOICES[0].id },
    EXPERT: { id: process.env.ELEVENLABS_EXPERT_VOICE_ID ?? DEFAULT_VOICES[1].id },
  };
  const directory = workDir ?? path.dirname(outputPath);
  await mkdir(directory, { recursive: true });
  await mkdir(path.dirname(outputPath), { recursive: true });
  const clips = [];
  for (const [index, turn] of transcript.turns.entries()) {
    const voice = voices[turn.speaker];
    if (!voice) {
      throw new Error(`Unsupported speaker in transcript turn ${index + 1}: ${turn.speaker}`);
    }
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice.id}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": requiredKey(), "Content-Type": "application/json", "Accept": "audio/mpeg" },
      body: JSON.stringify({ text: turn.text, model_id: "eleven_flash_v2_5", apply_text_normalization: "on" }),
    });
    if (!response.ok) {
      throw new Error(`ElevenLabs audio failed on turn ${index + 1} (${response.status}): ${await response.text()}`);
    }
    const clip = path.join(directory, `turn-${String(index + 1).padStart(3, "0")}.mp3`);
    await writeFile(clip, Buffer.from(await response.arrayBuffer()));
    clips.push(clip);
  }
  const concatList = path.join(directory, "audio-clips.txt");
  await writeFile(concatList, clips.map(clip => `file '${path.basename(clip)}'`).join("\n"), "utf8");
  await runFfmpeg(concatList, outputPath);
  for (const clip of clips) {
    await rm(clip, { force: true });
  }
  await rm(concatList, { force: true });
  return outputPath;
}

function requiredKey() {
  if (!process.env.ELEVEN_LABS_API_KEY) {
    throw new Error("Set ELEVEN_LABS_API_KEY in backend/.env.");
  }
  return process.env.ELEVEN_LABS_API_KEY;
}

function runFfmpeg(concatList, outputPath) {
  return new Promise((resolve, reject) => {
    const process = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        path.resolve(concatList),
        "-c",
        "copy",
        path.resolve(outputPath),
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    process.on("error", reject);
    process.on("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited with status ${code}`)));
  });
}
