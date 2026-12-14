import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, relative, isAbsolute, sep, resolve, dirname } from "node:path";
import { realpathSync, existsSync } from "node:fs";
import sharp from "sharp";
import { del, get as getBlob, put } from "@vercel/blob";
import { transaction, type Pool } from "@7ovr/core/postgres";
import { BodyTooLargeError, isLoopback, readBody } from "@7ovr/core/security";
import type { AuthorizeAdmin } from "@7ovr/core/auth";
import { AccessError } from "@7ovr/core/security";
import type { openStore } from "@/postgres/index";
import type { EditorOptions } from "@/editor/options";

const mediaId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const mediaUrl = (id: string) => "/api/cms/media/" + id;
const imageHeaders = {
  "Content-Type": "image/webp",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

// Image IDs are immutable. Never accept arbitrary resize requests or use
// caller-provided text in a storage key.
const widths = [480, 960, 1600];
function filename(id: string, width?: number) {
  if (!mediaId.test(id) || (width !== undefined && !widths.includes(width)))
    throw new Error("Invalid media ID or width");
  return id + (width === undefined ? "" : "-" + width) + ".webp";
}

const maxUploadBytes = 3 * 1024 * 1024;

async function imageBody(request: Request) {
  if (!request.body) throw new Error("Missing image");
  try {
    return await readBody(request, maxUploadBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError) throw new Error("Image exceeds 3 MiB");
    throw error;
  }
}

// Resolve existing parents too, so a not-yet-created folder beneath a
// symlink into Next.js public/ cannot expose draft files.
function resolvedDirectory(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  if (parent === path) throw new Error("Cannot resolve media directory");
  return join(resolvedDirectory(parent), relative(parent, path));
}

export function mediaStorage({
  blobToken,
  localMediaDirectory,
  origin,
}: Pick<EditorOptions, "origin" | "blobToken" | "localMediaDirectory">) {
  if (localMediaDirectory) {
    if (blobToken || !isLoopback(new URL(origin).hostname))
      throw new Error("Local media requires a loopback origin and no Blob token");
    const directory = resolvedDirectory(resolve(localMediaDirectory));
    const fromPublic = relative(resolvedDirectory(join(process.cwd(), "public")), directory);
    if (!isAbsolute(fromPublic) && fromPublic !== ".." && !fromPublic.startsWith(".." + sep))
      throw new Error("Local media must live outside public/");
    return {
      prefix: "cms/local/",
      async remove(id: string, variants: number[] = []) {
        for (const width of [undefined, ...variants])
          await rm(join(directory, filename(id, width)), { force: true });
      },
      async put(id: string, bytes: Buffer, width?: number) {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(join(directory, filename(id, width)), bytes, { flag: "wx", mode: 0o600 });
        return mediaUrl(id);
      },
      async get(id: string, width?: number) {
        if (!mediaId.test(id)) return new Response(null, { status: 404 });
        try {
          const bytes = await readFile(join(directory, filename(id, width)));
          return new Response(new Uint8Array(bytes), {
            headers: imageHeaders,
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
      "Image storage is unavailable. Configure CMS_PRIVATE_BLOB_TOKEN or CMS_LOCAL_MEDIA_DIRECTORY to upload images.",
    );
  const prefix = "cms/private/";
  function path(id: string, width?: number) {
    return prefix + filename(id, width);
  }
  return {
    prefix,
    async remove(id: string, variants: number[] = []) {
      await del([path(id), ...variants.map((width) => path(id, width))], { token: blobToken });
    },
    async put(id: string, bytes: Buffer, width?: number) {
      const uploaded = await put(path(id, width), bytes, {
        access: "private",
        token: blobToken,
        contentType: "image/webp",
        addRandomSuffix: false,
      });
      if (!new URL(uploaded.url).hostname.endsWith(".private.blob.vercel-storage.com"))
        throw new Error("Expected private Blob storage");
      return mediaUrl(id);
    },
    async get(id: string, width?: number) {
      const file = await getBlob(path(id, width), {
        token: blobToken,
        access: "private",
      });
      if (!file || file.statusCode !== 200)
        return new Response(null, {
          status: 404,
          headers: { "cache-control": "private, no-store" },
        });
      return new Response(file.stream, { headers: imageHeaders });
    },
  };
}

export async function serveMedia(
  store: ReturnType<typeof openStore>,
  options: Pick<EditorOptions, "localMediaDirectory" | "blobToken" | "origin">,
  id: string,
  request?: Request,
  authorize?: AuthorizeAdmin,
) {
  const missing = () =>
    new Response(null, { status: 404, headers: { "cache-control": "private, no-store" } });
  if (!options.blobToken && !options.localMediaDirectory) return missing();
  if (!mediaId.test(id) || (request && request.method !== "GET")) return missing();
  const requested = request ? new URL(request.url).searchParams.getAll("w") : [];
  const width = widths.find((w) => requested[0] === String(w));
  if (requested.length > 1 || (requested.length && !width)) return missing();
  const published = await store.isPublishedImage(id, width);
  if (!published) {
    if (!request || !authorize) return missing();
    try {
      await authorize(request, "GET");
      if (!(await store.readMedia(id, width))) return missing();
    } catch (error) {
      if (error instanceof AccessError) return missing();
      throw error;
    }
  }
  const storage = mediaStorage(options);
  if (!published) return storage.get(id, width);

  // Recheck publication before validating the browser's copy, including on
  // an editor's request. Each immutable rendition gets its own validator.
  const etag = '"' + filename(id, width) + '"';
  const headers = {
    ...imageHeaders,
    "Cache-Control": "private, no-cache, must-revalidate",
    ETag: etag,
  };
  const tags = request?.headers.get("if-none-match");
  if (tags === "*" || tags?.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag))
    return new Response(null, { status: 304, headers });

  const response = await storage.get(id, width);
  return response.ok ? new Response(response.body, { headers }) : missing();
}

function uploadName(request: Request) {
  const header = request.headers.get("x-cms-filename");
  try {
    const value =
      header === null
        ? new URL(request.url).searchParams.get("filename")
        : decodeURIComponent(header);
    return value?.slice(0, 255).replaceAll("\0", "") || null;
  } catch {
    throw new Error("Invalid image filename");
  }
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
  const { data, info } = await input.clone().rotate().webp().toBuffer({ resolveWithObject: true });
  const id = randomUUID();
  const pathname = storage.prefix + filename(id);
  const variants = widths.filter((width) => width < info.width);
  await pool.query(
    "INSERT INTO cms_media(id,pathname,width,height,bytes,filename,variant_widths) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [id, pathname, info.width, info.height, data.length, uploadName(request), variants],
  );
  let url: string;
  try {
    url = await storage.put(id, data);
    // Keep peak memory bounded. Make the row visible only after all writes succeed.
    for (const width of variants) {
      const resized = await input
        .clone()
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp()
        .toBuffer();
      await storage.put(id, resized, width);
    }
  } catch (error) {
    // A lost write response can leave a real object. Keep the hidden row for cleanup.
    if (storage.prefix === "cms/private/")
      throw new Error(
        "Image storage is unavailable. Check the private Blob store, token and media route.",
      );
    throw error;
  }
  await pool.query("UPDATE cms_media SET url=$2 WHERE id=$1", [id, url]);
  return { id, url, width: info.width, height: info.height };
}

export interface MediaCleanup {
  olderThanDays: number;
  limit?: number;
  apply?: boolean;
}

// Be conservative even when field names or the configured models have changed.
// A draft in Trash and every restorable revision still own their media.
const unused = `NOT EXISTS (SELECT 1 FROM cms_media_transfers t WHERE t.id=m.id)
  AND NOT EXISTS (SELECT 1 FROM cms_drafts d WHERE strpos(lower(d.content::text), m.id::text)>0)
  AND NOT EXISTS (SELECT 1 FROM cms_history h WHERE strpos(lower(h.content::text), m.id::text)>0)`;

export async function cleanMedia(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  { olderThanDays, limit = 25, apply = false }: MediaCleanup,
) {
  if (
    !Number.isSafeInteger(olderThanDays) ||
    olderThanDays < 1 ||
    olderThanDays > 36500 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    typeof apply !== "boolean"
  )
    throw new RangeError("Invalid media cleanup policy");
  const candidates = await pool.query<{ id: string; variant_widths: number[] }>(
    `SELECT id,variant_widths FROM cms_media m
    WHERE created_at < now() - $1::int * interval '24 hours'
      AND pathname=$2::text||id::text||'.webp'
      AND (url IS NULL OR url='/api/cms/media/'||id::text) AND ${unused}
    ORDER BY created_at,id LIMIT $3`,
    [olderThanDays, storage.prefix, limit],
  );
  let deleted = 0;
  if (apply)
    for (const { id, variant_widths } of candidates.rows) {
      // Recheck references in a fresh snapshot after any concurrent draft save.
      // Reserve the row before network I/O. Failed deletions can be retried.
      const claimed = await transaction(pool, async (client) => {
        const locked = await client.query(
          "SELECT id FROM cms_media WHERE id=$1 AND pathname=$2 FOR UPDATE SKIP LOCKED",
          [id, storage.prefix + id + ".webp"],
        );
        if (!locked.rowCount) return false;
        const claim = await client.query(
          `UPDATE cms_media m SET url=NULL WHERE id=$1 AND ${unused}`,
          [id],
        );
        return claim.rowCount === 1;
      });
      if (!claimed) continue;
      await storage.remove(id, variant_widths);
      const result = await pool.query("DELETE FROM cms_media WHERE id=$1 AND url IS NULL", [id]);
      deleted += result.rowCount ?? 0;
    }
  return { matched: candidates.rows.length, deleted };
}
