import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function persistRemoteFile(remoteUrl: string, folder: "images" | "videos") {
  const response = await fetch(remoteUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("下载生成文件失败（HTTP " + response.status + "）");
  const contentType = response.headers.get("content-type") || "";
  const ext = contentType.includes("webm") ? ".webm" :
    contentType.includes("jpeg") || contentType.includes("jpg") ? ".jpg" :
    contentType.includes("png") ? ".png" : folder === "videos" ? ".mp4" : ".png";
  const storageRoot = process.env.APP_STORAGE_DIR || "public/generated";
  const absoluteDir = path.join(process.cwd(), storageRoot, folder);
  await mkdir(absoluteDir, { recursive: true });
  const filename = randomUUID() + ext;
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(path.join(absoluteDir, filename), bytes);
  return "/generated/" + folder + "/" + filename;
}