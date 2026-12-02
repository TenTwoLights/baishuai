import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm"
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await params;
  if (!Array.isArray(segments) || segments.length !== 2) {
    return new Response("Not found", { status: 404 });
  }

  const [folder, filename] = segments;
  if (!["images", "videos"].includes(folder) ||
      !/^[a-f0-9-]{36}\.(png|jpg|jpeg|webp|mp4|webm)$/i.test(filename)) {
    return new Response("Not found", { status: 404 });
  }

  const root = path.resolve(process.env.APP_STORAGE_DIR || path.join(process.cwd(), "public/generated"));
  const filePath = path.resolve(root, folder, filename);
  const relative = path.relative(root, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return new Response("Not found", { status: 404 });
  }

  let info;
  try {
    info = await stat(filePath);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!info.isFile()) return new Response("Not found", { status: 404 });

  const contentType = MIME[path.extname(filename).toLowerCase()];
  if (!contentType) return new Response("Unsupported media type", { status: 415 });

  const headers = new Headers({
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff"
  });

  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + info.size } });
    const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
    const end = match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= info.size) {
      return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + info.size } });
    }
    headers.set("Content-Length", String(end - start + 1));
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + info.size);
    const stream = createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, { status: 206, headers });
  }

  headers.set("Content-Length", String(info.size));
  const stream = createReadStream(filePath);
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers });
}
