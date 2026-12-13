import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { put } from "@vercel/blob";
import type { Pool } from "pg";
import type { EditorOptions } from "@/editor/options";

const maxUploadBytes = 3 * 1024 * 1024;

async function imageBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing image");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxUploadBytes) {
        await reader.cancel();
        throw new Error("Image exceeds 3 MiB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

export function mediaStorage({ blobToken, localMediaDirectory, origin }: EditorOptions) {
  if (localMediaDirectory) {
    if (blobToken || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname))
      throw new Error("Local media requires a loopback origin and no Blob token");
    return {
      async put(id: string, bytes: Buffer) {
        await mkdir(localMediaDirectory, { recursive: true });
        await writeFile(join(localMediaDirectory, id + ".webp"), bytes, { flag: "wx" });
        return "/api/cms/media/" + id;
      },
      async get(id: string) {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
          return new Response(null, { status: 404 });
        try {
          const bytes = await readFile(join(localMediaDirectory, id + ".webp"));
          return new Response(new Uint8Array(bytes), {
            headers: {
              "Content-Type": "image/webp",
              "Cache-Control": "public, max-age=31536000, immutable",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ENOENT")
            return new Response(null, { status: 404 });
          throw error;
        }
      },
    };
  }
  if (!blobToken)
    throw new Error(
      "Image storage is unavailable. Configure BLOB_READ_WRITE_TOKEN or CMS_LOCAL_MEDIA_DIRECTORY to upload images.",
    );
  return {
    async put(id: string, bytes: Buffer) {
      const blob = await put("cms/media/" + id + ".webp", bytes, {
        access: "public",
        token: blobToken,
        contentType: "image/webp",
        addRandomSuffix: false,
      });
      return blob.url;
    },
    async get(_id: string) {
      return new Response(null, { status: 404 });
    },
  };
}

export async function uploadImage(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  request: Request,
) {
  const input = sharp(await imageBody(request), {
    limitInputPixels: 16_000_000,
    failOn: "warning",
  });
  const metadata = await input.metadata();
  if (!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) > 1)
    throw new Error("Expected a still JPEG, PNG, or WebP image");
  const { data, info } = await input.rotate().webp().toBuffer({ resolveWithObject: true });
  const id = randomUUID();
  const pathname = "cms/media/" + id + ".webp";
  await pool.query(
    "INSERT INTO cms_media(id,pathname,width,height,bytes,filename) VALUES ($1,$2,$3,$4,$5,$6)",
    [
      id,
      pathname,
      info.width,
      info.height,
      data.length,
      new URL(request.url).searchParams.get("filename")?.slice(0, 255).replaceAll("\0", "") || null,
    ],
  );
  const url = await storage.put(id, data);
  await pool.query("UPDATE cms_media SET url=$2 WHERE id=$1", [id, url]);
  return { id, url, width: info.width, height: info.height };
}
