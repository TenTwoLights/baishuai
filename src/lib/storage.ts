import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function persistRemoteFile(remoteUrl: string, folder: "images" | "videos") {
  let parsed: URL;
  try { parsed = new URL(remoteUrl); } catch { throw new Error("服务商返回的素材地址无效"); }
  if (parsed.protocol !== "https:") throw new Error("仅允许通过 HTTPS 下载服务商素材");

  const response = await fetch(parsed.toString(), { cache: "no-store", redirect: "error" });
  if (!response.ok) throw new Error("下载生成文件失败（HTTP " + response.status + "）");

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const allowed = folder === "images"
    ? contentType.startsWith("image/") || contentType === "application/octet-stream"
    : contentType.startsWith("video/") || contentType === "application/octet-stream";
  if (!allowed) throw new Error("服务商返回的素材类型不符合预期：" + (contentType || "unknown"));

  const maxBytes = folder === "videos" ? 250 * 1024 * 1024 : 30 * 1024 * 1024;
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > maxBytes) throw new Error("素材超过本地保存上限");

  if (!response.body) throw new Error("服务商响应中没有素材内容");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("素材超过本地保存上限");
    }
    chunks.push(part.value);
  }

  const ext = contentType.includes("webm") ? ".webm" :
    contentType.includes("jpeg") || contentType.includes("jpg") ? ".jpg" :
    contentType.includes("webp") ? ".webp" :
    contentType.includes("png") ? ".png" :
    folder === "videos" ? ".mp4" : ".png";

  const storageRoot = path.resolve(process.cwd(), process.env.APP_STORAGE_DIR || "public/generated");
  const absoluteDir = path.resolve(storageRoot, folder);
  if (!absoluteDir.startsWith(storageRoot + path.sep)) throw new Error("素材保存路径无效");
  await mkdir(absoluteDir, { recursive: true });
  const filename = randomUUID() + ext;
  await writeFile(path.join(absoluteDir, filename), Buffer.concat(chunks.map(chunk => Buffer.from(chunk))));
  return "/generated/" + folder + "/" + filename;
}