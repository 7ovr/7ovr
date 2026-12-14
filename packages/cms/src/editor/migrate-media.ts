import { createHash } from "node:crypto";
import { get, put, del, head, BlobNotFoundError } from "@vercel/blob";
import type { Pool } from "@7ovr/core/postgres";

const legacyPath = (id: string) => "cms/media/" + id + ".webp";
const privatePath = (id: string) => "cms/private/" + id + ".webp";
const checksum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function legacyHost(url: string, id: string) {
  // Keep the exact scheme, port-free authority and object key. Only DNS
  // names are case-insensitive, including store IDs derived from tokens.
  const authority = /^https:\/\/([A-Za-z0-9.-]+)\//.exec(url)?.[1];
  const host = authority?.toLowerCase();
  if (
    !host ||
    !/^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/.test(host) ||
    url !== "https://" + authority + "/" + legacyPath(id)
  )
    throw new Error("Unrecognized legacy Blob URL");
  return host;
}

export function blobTransfer(source: string, destination: string) {
  if (!source || !destination || source === destination)
    throw new Error("Two distinct Blob tokens are required");
  async function download(path: string, access: "public" | "private", size: number) {
    const file = await get(path, {
      access,
      token: access === "private" ? destination : source,
      useCache: false,
      abortSignal: AbortSignal.timeout(60000),
    });
    if (!file) return null;
    if (file.statusCode !== 200) throw new Error("Unable to read object");
    const reader = file.stream.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      if (
        file.blob.pathname !== path ||
        file.blob.size !== size ||
        file.blob.contentType !== "image/webp"
      )
        throw new Error("Invalid Blob metadata");
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > size) throw new Error("Blob size exceeded");
        chunks.push(Buffer.from(value));
      }
      if (length !== size) throw new Error("Incomplete Blob");
      return { data: Buffer.concat(chunks), url: file.blob.url, etag: file.blob.etag };
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return {
    async source(id: string, size: number) {
      const path = legacyPath(id);
      const metadata = await head(path, { token: source, abortSignal: AbortSignal.timeout(15000) });
      const file = await download(path, "public", size);
      if (
        !file ||
        legacyHost(file.url, id) !== legacyHost(metadata.url, id) ||
        !metadata.etag ||
        file.etag.replace(/^"|"$/g, "") !== metadata.etag.replace(/^"|"$/g, "")
      )
        throw new Error("Legacy object changed");
      return { ...file, etag: metadata.etag };
    },
    destination: (id: string, size: number) => download(privatePath(id), "private", size),
    async write(id: string, data: Buffer) {
      await put(privatePath(id), data, {
        token: destination,
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "image/webp",
        abortSignal: AbortSignal.timeout(60000),
      });
    },
    async retire(id: string, host: string, etag: string) {
      const path = legacyPath(id);
      const url = "https://" + host + "/" + path;
      const expectedHost = legacyHost(url, id);
      const metadata = await head(path, { token: source }).catch((error) => {
        if (error instanceof BlobNotFoundError) return null;
        throw error;
      });
      if (!metadata) {
        // A crash after del() can leave a checkpoint. Do not clear it for a wrong token.
        const check = await fetch(url, {
          method: "HEAD",
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        if (check.status !== 404) throw new Error("Legacy object still reachable");
        return;
      }
      if (legacyHost(metadata.url, id) !== expectedHost || metadata.etag !== etag)
        throw new Error("Legacy object changed");
      await del(path, { token: source, ifMatch: etag });
    },
  };
}

type Candidate = {
  id: string;
  pathname: string;
  url: string;
  bytes: number;
  digest: string | null;
  source_host: string | null;
  source_etag: string | null;
};
export async function transferMedia(
  pool: Pool,
  options: {
    retire: boolean;
    limit: number;
    storage?: ReturnType<typeof blobTransfer>;
    progress?: (count: number) => void;
  },
) {
  const { storage, retire, limit } = options;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
    throw new Error("Invalid transfer limit");
  const { rows } = await pool.query<Candidate>(
    `SELECT m.id,m.pathname,m.url,m.bytes,t.digest,t.source_host,t.source_etag
    FROM cms_media m LEFT JOIN cms_media_transfers t ON t.id=m.id
    WHERE ${retire ? "t.id IS NOT NULL" : "m.url IS NOT NULL AND m.url<>'/api/cms/media/'||m.id::text"}
    ORDER BY m.id LIMIT $1`,
    [limit],
  );
  let completed = 0;
  for (const row of rows) {
    const { id, url, pathname, bytes } = row;
    if (bytes <= 0 || bytes > 64 * 1024 * 1024) throw new Error("Unexpected encoded image size");
    if (retire) {
      if (
        !row.digest ||
        !row.source_host ||
        !row.source_etag ||
        pathname !== privatePath(id) ||
        url !== "/api/cms/media/" + id
      )
        throw new Error("Invalid transfer checkpoint");
      if (!storage) continue;
      const copy = await storage.destination(id, bytes);
      if (!copy || checksum(copy.data) !== row.digest)
        throw new Error("Private copy verification failed");
      await storage.retire(id, row.source_host, row.source_etag);
      await pool.query("DELETE FROM cms_media_transfers WHERE id=$1 AND digest=$2", [
        id,
        row.digest,
      ]);
    } else {
      const host = legacyHost(url, id);
      if (pathname !== legacyPath(id) || row.digest) throw new Error("Unknown media path");
      if (!storage) continue;
      const original = await storage.source(id, bytes);
      if (!original || legacyHost(original.url, id) !== host || !original.etag)
        throw new Error("Source verification failed");
      const digest = checksum(original.data);
      let copy = await storage.destination(id, bytes);
      if (!copy) {
        await storage.write(id, original.data);
        copy = await storage.destination(id, bytes);
      }
      if (!copy || checksum(copy.data) !== digest)
        throw new Error("Private copy verification failed");
      // One statement keeps the URL switch and retirement checkpoint atomic.
      const result = await pool.query(
        `WITH moved AS (
        UPDATE cms_media SET pathname=$2,url='/api/cms/media/'||id::text
        WHERE id=$1 AND pathname=$3 AND url=$4 AND bytes=$5 RETURNING id
      ) INSERT INTO cms_media_transfers(id,digest,source_host,source_etag)
        SELECT id,$6,$7,$8 FROM moved`,
        [id, privatePath(id), pathname, url, bytes, digest, host, original.etag],
      );
      if (result.rowCount !== 1) throw new Error("Media changed during transfer");
    }
    completed++;
    options.progress?.(completed);
  }
  return { matched: rows.length, completed };
}
