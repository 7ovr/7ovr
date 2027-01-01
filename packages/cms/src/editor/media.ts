import { createHash, randomUUID } from "node:crypto";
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

function unreadable(cause: unknown): never {
  if (cause instanceof Error && /pixel limit/.test(cause.message))
    throw new Error("Image exceeds 16 megapixels", { cause });
  throw new Error("Invalid image file", { cause });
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
  const metadata = await input.metadata().catch(unreadable);
  if (!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) > 1)
    throw new Error("Expected a still JPEG, PNG, or WebP image");
  const { data, info } = await input
    .clone()
    .rotate()
    .webp()
    .toBuffer({ resolveWithObject: true })
    .catch(unreadable);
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
  const { rows } = await pool.query<{ duplicate: boolean }>(
    `
    WITH ready AS (UPDATE cms_media SET url=$2 WHERE id=$1 RETURNING id)
    INSERT INTO cms_image_fingerprints(id,digest) SELECT id,$3 FROM ready
    RETURNING EXISTS(SELECT 1 FROM cms_image_fingerprints f JOIN cms_media m USING(id)
      WHERE f.digest=$3 AND m.url IS NOT NULL AND m.id<>$1) AS duplicate`,
    [id, url, createHash("sha256").update(data).digest()],
  );
  return {
    id,
    url,
    width: info.width,
    height: info.height,
    duplicate: rows[0]?.duplicate ?? false,
  };
}

export type MediaCleanup = {
  olderThanDays: number;
  limit?: number;
} & (
  | { apply?: boolean; includeCandidates?: false; reviewedIds?: never }
  | { apply?: false; includeCandidates: true; reviewedIds?: never }
  | { apply: true; reviewedIds: readonly string[]; includeCandidates?: false }
);

export interface MediaCleanupCandidate {
  id: string;
  filename: string | null;
  ageDays: number;
  width: number;
  height: number;
  bytes: number;
  variantWidths: number[];
  hidden: boolean;
}

interface CleanupCounts {
  matched: number;
  deleted: number;
}

export type MediaCleanupResult<P extends MediaCleanup> = P extends { includeCandidates: true }
  ? CleanupCounts & { candidates: MediaCleanupCandidate[] }
  : P extends { reviewedIds: readonly string[] }
    ? CleanupCounts & { deletedIds: string[]; skippedIds: string[] }
    : CleanupCounts;

function cleanupPolicy(policy: MediaCleanup) {
  const { olderThanDays, limit = 25, apply = false, includeCandidates = false } = policy;
  if (
    !Number.isSafeInteger(olderThanDays) ||
    olderThanDays < 1 ||
    olderThanDays > 36500 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    typeof apply !== "boolean" ||
    typeof includeCandidates !== "boolean" ||
    (apply && includeCandidates) ||
    Object.keys(policy).some(
      (key) =>
        !["olderThanDays", "limit", "apply", "includeCandidates", "reviewedIds"].includes(key),
    )
  )
    throw new RangeError("Invalid media cleanup policy");

  let reviewedIds: string[] | null = null;
  if ("reviewedIds" in policy) {
    if (!apply || !Array.isArray(policy.reviewedIds) || policy.reviewedIds.length > limit)
      throw new RangeError("Invalid reviewed media selection");
    reviewedIds = [...policy.reviewedIds];
    if (
      new Set(reviewedIds).size !== reviewedIds.length ||
      reviewedIds.some((id) => typeof id !== "string" || !mediaId.test(id))
    )
      throw new RangeError("Invalid reviewed media selection");
  }
  return { olderThanDays, limit, apply, includeCandidates, reviewedIds };
}

const eligible = `m.created_at < now() - $1::int * interval '24 hours'
  AND m.pathname=$2::text||m.id::text||'.webp'
  AND (m.url IS NULL OR m.url='/api/cms/media/'||m.id::text)
  AND NOT EXISTS (SELECT 1 FROM cms_media_transfers t WHERE t.id=m.id)
  AND NOT EXISTS (SELECT 1 FROM cms_drafts d WHERE strpos(lower(d.content::text), m.id::text)>0)
  AND NOT EXISTS (SELECT 1 FROM cms_history h WHERE strpos(lower(h.content::text), m.id::text)>0)`;

async function removeUnused(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  id: string,
  olderThanDays: number,
) {
  const claimed = await transaction(pool, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    const locked = await client.query(
      "SELECT id FROM cms_media WHERE id=$1 FOR UPDATE SKIP LOCKED",
      [id],
    );
    if (!locked.rowCount) return;
    const result = await client.query<{ variant_widths: number[] }>(
      `UPDATE cms_media m SET url=NULL WHERE m.id=$3 AND ${eligible} RETURNING variant_widths`,
      [olderThanDays, storage.prefix, id],
    );
    return result.rows[0];
  });
  if (!claimed) return false;
  await storage.remove(id, claimed.variant_widths);
  const result = await pool.query("DELETE FROM cms_media WHERE id=$1 AND url IS NULL", [id]);
  return Boolean(result.rowCount);
}

export class ImageInUse extends Error {
  constructor(
    message: string,
    readonly busy: boolean,
  ) {
    super(message);
  }
}

export async function deleteImage(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  id: string,
) {
  const key = id.toLowerCase();
  if (await removeUnused(pool, storage, key, 0)) return;
  const { rows } = await pool.query<{ used: boolean; kept: boolean; managed: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM cms_drafts d
        LEFT JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
        WHERE strpos(lower(d.content::text),m.id::text)>0 OR strpos(lower(h.content::text),m.id::text)>0) AS used,
      EXISTS(SELECT 1 FROM cms_history h WHERE strpos(lower(h.content::text),m.id::text)>0) AS kept,
      m.pathname=$2::text||m.id::text||'.webp'
        AND NOT EXISTS(SELECT 1 FROM cms_media_transfers t WHERE t.id=m.id) AS managed
     FROM cms_media m WHERE m.id=$1`,
    [key, storage.prefix],
  );
  const [image] = rows;
  if (!image) return;
  throw new ImageInUse(
    image.used
      ? "A draft, live content or Trash still uses this image. Remove it there first."
      : image.kept
        ? "An earlier version in History uses this image, so it has to stay."
        : image.managed
          ? "This image is being used right now. Try again in a moment."
          : "This image is kept in older storage. Ask your site developer to remove it.",
    !image.used && !image.kept && image.managed,
  );
}

export function cleanMedia<P extends MediaCleanup>(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  policy: P,
): Promise<MediaCleanupResult<P>>;
export async function cleanMedia(
  pool: Pool,
  storage: ReturnType<typeof mediaStorage>,
  policy: MediaCleanup,
): Promise<MediaCleanupResult<MediaCleanup>> {
  const { olderThanDays, limit, apply, includeCandidates, reviewedIds } = cleanupPolicy(policy);
  const selection = `FROM cms_media m
    WHERE ($4::uuid[] IS NULL OR m.id=ANY($4)) AND ${eligible}
    ORDER BY m.created_at,m.id LIMIT $3`;
  const values = [olderThanDays, storage.prefix, limit, reviewedIds];
  if (includeCandidates) {
    const { rows } = await pool.query<MediaCleanupCandidate>(
      `SELECT m.id,m.filename,m.width,m.height,m.bytes,m.variant_widths AS "variantWidths",
        m.url IS NULL AS hidden, floor(extract(epoch FROM now()-m.created_at)/86400)::int AS "ageDays"
       ${selection}`,
      values,
    );
    return { matched: rows.length, deleted: 0, candidates: rows };
  }
  const { rows } = await pool.query<{ id: string }>(`SELECT m.id ${selection}`, values);
  const matched = rows.length;
  if (!apply) return { matched, deleted: 0 };

  const deletedIds = new Set<string>();
  for (const { id } of rows)
    if (await removeUnused(pool, storage, id, olderThanDays)) deletedIds.add(id);
  const counts = { matched, deleted: deletedIds.size };
  return reviewedIds
    ? {
        ...counts,
        deletedIds: [...deletedIds],
        skippedIds: reviewedIds.filter((id) => !deletedIds.has(id)),
      }
    : counts;
}
