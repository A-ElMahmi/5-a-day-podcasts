import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { MongoClient, GridFSBucket, ObjectId } from "mongodb";

export async function uploadAudio(filePath, { filename, metadata } = {}) {
  const { client, bucket } = await connectBucket();
  try {
    const upload = bucket.openUploadStream(filename ?? filePath.split(/[\\/]/).at(-1), {
      contentType: "audio/mpeg",
      metadata: { ...metadata, contentType: "audio/mpeg" },
    });
    await pipeline(createReadStream(filePath), upload);
    return { id: upload.id.toString(), filename: upload.filename, size: upload.length };
  }
  finally {
    await client.close();
  }
}

export async function downloadAudio(fileId, writable) {
  const { client, bucket } = await connectBucket();
  try {
    await pipeline(bucket.openDownloadStream(new ObjectId(fileId)), writable);
  }
  finally {
    await client.close();
  }
}

async function connectBucket() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("Set MONGODB_URI in backend/.env.");
  }
  const client = new MongoClient(uri);
  await client.connect();
  return { client, bucket: new GridFSBucket(client.db("news_podcast"), { bucketName: "audio" }) };
}
