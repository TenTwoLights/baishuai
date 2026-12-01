const BASE_URL = (process.env.BYTEPLUS_BASE_URL || "https://ark.ap-southeast.bytepluses.com/api/v3").replace(/\/$/, "");

function authHeaders() {
  const key = process.env.BYTEPLUS_API_KEY;
  if (!key) throw new Error("尚未配置 BYTEPLUS_API_KEY。请在服务器环境变量中添加 BytePlus ModelArk API Key。");
  return { "Content-Type": "application/json", Authorization: "Bearer " + key };
}

async function readResponse(response: Response) {
  const text = await response.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || "BytePlus API 请求失败（HTTP " + response.status + "）";
    throw new Error(message);
  }
  return data;
}

export async function generateSeedreamImage(input: { prompt: string; referenceImages?: string[] }) {
  const model = process.env.SEEDREAM_MODEL_ID || "dola-seedream-5-5-261028";
  const body: Record<string, unknown> = {
    model, prompt: input.prompt, size: "2K", response_format: "url", watermark: false
  };
  if (input.referenceImages?.length) body.image = input.referenceImages;
  const response = await fetch(BASE_URL + "/images/generations", {
    method: "POST", headers: authHeaders(), body: JSON.stringify(body), cache: "no-store"
  });
  const data = await readResponse(response);
  const imageUrl = data?.data?.[0]?.url;
  if (!imageUrl) throw new Error("Seedream 返回成功，但响应中没有图片 URL。");
  return { model, imageUrl: String(imageUrl), raw: data };
}

export async function createSeedanceTask(input: {
  prompt: string; duration: number; resolution: string; ratio: string; generateAudio: boolean;
  authorizedReferenceImageUrl?: string;
}) {
  const model = process.env.SEEDANCE_MODEL_ID || "dreamina-seedance-2-5-260628";
  const content: Array<Record<string, unknown>> = [{ type: "text", text: input.prompt }];
  if (input.authorizedReferenceImageUrl) {
    content.push({
      type: "image_url",
      image_url: { url: input.authorizedReferenceImageUrl },
      role: "reference_image"
    });
  }
  const response = await fetch(BASE_URL + "/contents/generations/tasks", {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model, content, resolution: input.resolution, ratio: input.ratio, duration: input.duration,
      generate_audio: input.generateAudio, watermark: false, return_last_frame: true
    }),
    cache: "no-store"
  });
  const data = await readResponse(response);
  if (!data?.id) throw new Error("Seedance 返回成功，但没有任务 ID。");
  return { model, taskId: String(data.id), raw: data };
}

export async function getSeedanceTask(taskId: string) {
  const response = await fetch(BASE_URL + "/contents/generations/tasks/" + encodeURIComponent(taskId), {
    method: "GET", headers: authHeaders(), cache: "no-store"
  });
  return readResponse(response);
}

export function isBytePlusConfigured() {
  return Boolean(process.env.BYTEPLUS_API_KEY);
}