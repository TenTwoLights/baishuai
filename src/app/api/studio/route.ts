import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createSeedanceTask, getSeedanceTask, generateSeedreamImage, isBytePlusConfigured } from "@/lib/byteplus";
import { persistRemoteFile } from "@/lib/storage";
import { isAllowedLocalRequest } from "@/lib/local-security";
import {
  configuredUsdRateCents,
  createReservedJob,
  estimateVideoCents,
  getBudgetSummary,
  markJobForReview,
  reconcileJobReservation,
  settleJobReservation
} from "@/lib/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
const str = (value: unknown, max = 12000) => String(value ?? "").trim().slice(0, max);
const activeShotStatuses = ["submitting", "queued", "running", "saving", "uncertain"];

function paidGenerationEnabled() {
  return process.env.APP_ENABLE_PAID_GENERATION === "true";
}

function publicSettings() {
  return {
    configured: isBytePlusConfigured(),
    paidEnabled: paidGenerationEnabled(),
    imageRateCents: configuredUsdRateCents("SEEDREAM_ESTIMATED_USD_PER_IMAGE"),
    videoRateCentsPer5s: configuredUsdRateCents("SEEDANCE_ESTIMATED_USD_PER_5S_1080P")
  };
}

export async function GET(req: Request) {
  if (!isAllowedLocalRequest(req)) return fail("本地开发版只允许通过 localhost 访问", 403);
  try {
    const [projects, budget] = await Promise.all([
      prisma.project.findMany({
        orderBy: { updatedAt: "desc" },
        include: {
          episodes: { orderBy: { episodeNumber: "asc" }, include: { shots: { orderBy: { shotNumber: "asc" } } } },
          characters: true,
          scenes: true,
          assets: true,
          jobs: { orderBy: { createdAt: "desc" } }
        }
      }),
      getBudgetSummary()
    ]);
    return NextResponse.json(
      { projects, budget, ...publicSettings() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return fail("读取失败，请先执行数据库初始化", 500);
  }
}

export async function POST(req: Request) {
  if (!isAllowedLocalRequest(req)) return fail("拒绝非本机或跨站请求", 403);
  if (!(req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return fail("只接受 JSON 请求", 415);
  }

  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("请求格式无效");

    if (body.action === "project") {
      const title = str(body.title, 100);
      if (!title) return fail("请输入项目名称");
      const project = await prisma.project.create({
        data: {
          title,
          genre: str(body.genre, 50) || "都市爽剧",
          logline: str(body.logline),
          episodes: { create: { title: "第1集", episodeNumber: 1 } }
        }
      });
      return NextResponse.json({ project });
    }

    const projectId = str(body.projectId, 100);
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return fail("项目不存在", 404);

    if (body.action === "episode") {
      const last = await prisma.episode.findFirst({
        where: { projectId: project.id },
        orderBy: { episodeNumber: "desc" }
      });
      const number = (last?.episodeNumber || 0) + 1;
      const episode = await prisma.episode.create({
        data: { projectId: project.id, episodeNumber: number, title: str(body.title, 100) || "第" + number + "集" }
      });
      return NextResponse.json({ episode });
    }

    if (body.action === "character" || body.action === "scene") {
      const name = str(body.name, 100);
      if (!name) return fail("请输入名称");
      const description = str(body.description);
      const asset = body.action === "character"
        ? await prisma.character.create({
            data: { projectId: project.id, name, description, role: str(body.role, 50) || "配角", appearance: str(body.appearance), costume: str(body.costume) }
          })
        : await prisma.scene.create({
            data: { projectId: project.id, name, description, location: str(body.location), lighting: str(body.lighting) }
          });
      return NextResponse.json({ asset });
    }

    if (body.action === "reconcile") {
      const job = await prisma.generationJob.findFirst({
        where: { id: str(body.id, 100), projectId: project.id }
      });
      if (!job) return fail("任务不存在", 404);
      if (!["submitting", "uncertain", "failed", "cancelled", "expired"].includes(job.status)) return fail("只有待人工核对或终止任务可以结算");
      if (body.decision !== "release" && body.decision !== "settle") return fail("结算选择无效");
      await reconcileJobReservation(job.id, body.decision);
      return NextResponse.json({ success: true });
    }

    if (body.action === "image") {
      if (!paidGenerationEnabled()) return fail("付费生成总开关尚未开启；当前按你的要求保持关闭", 403);
      if (!isBytePlusConfigured()) return fail("未配置图片 API Key", 503);
      if (body.confirm !== true) return fail("缺少明确的付费确认");
      const imageRate = configuredUsdRateCents("SEEDREAM_ESTIMATED_USD_PER_IMAGE");
      if (!imageRate) return fail("未配置图片单价，已禁止生成");
      const kind = body.kind === "scene" ? "scene" : "character";
      const target = kind === "scene"
        ? await prisma.scene.findFirst({ where: { id: str(body.id, 100), projectId: project.id } })
        : await prisma.character.findFirst({ where: { id: str(body.id, 100), projectId: project.id } });
      if (!target) return fail("资产不存在", 404);

      const details = "appearance" in target
        ? target.appearance + "；服装：" + target.costume
        : target.location + "；光线：" + target.lighting;
      const prompt = "真人写实影视参考图，" + target.name + "，" + target.description + "，" + details + "，真实摄影质感，自然光影，非动漫。";
      const job = await createReservedJob({
        projectId: project.id,
        kind: "image",
        model: process.env.SEEDREAM_MODEL_ID || "dola-seedream-5-5-261028",
        prompt,
        inputJson: JSON.stringify({ assetId: target.id, assetKind: kind })
      }, imageRate);

      try {
        const result = await generateSeedreamImage({ prompt });
        const url = await persistRemoteFile(result.imageUrl, "images");
        const asset = await prisma.asset.create({
          data: { projectId: project.id, kind, name: target.name, prompt, url, metadata: JSON.stringify({ model: result.model, jobId: job.id }) }
        });
        if (kind === "scene") {
          await prisma.scene.update({ where: { id: target.id }, data: { referenceImageUrl: url } });
        } else {
          await prisma.character.update({ where: { id: target.id }, data: { referenceImageUrl: url } });
        }
        await prisma.generationJob.update({
          where: { id: job.id },
          data: { status: "succeeded", outputUrl: url, completedAt: new Date(), error: "" }
        });
        await settleJobReservation(job.id);
        return NextResponse.json({ asset });
      } catch (error) {
        await prisma.generationJob.update({
          where: { id: job.id },
          data: { status: "uncertain", billingState: "review", error: str(error instanceof Error ? error.message : "图片生成结果未知", 1000) }
        });
        return fail("图片任务结果未知，已预留预算并锁定生成。请核对服务商控制台后再手动结算，禁止重复生成", 502);
      }
    }

    if (body.action === "poll") {
      const job = await prisma.generationJob.findFirst({
        where: { id: str(body.id, 100), projectId: project.id }
      });
      if (!job) return fail("任务不存在", 404);
      if (!job.externalTaskId || !["queued", "running", "saving"].includes(job.status)) {
        return NextResponse.json({ job });
      }

      const remote = await getSeedanceTask(job.externalTaskId);
      let status = String(remote.status || "running").toLowerCase();
      let outputUrl = job.outputUrl;
      let error = "";

      if (status === "succeeded") {
        if (remote.content?.video_url) {
          try {
            outputUrl = await persistRemoteFile(String(remote.content.video_url), "videos");
          } catch (saveError) {
            status = "saving";
            error = "视频已生成但本地保存失败：" + str(saveError instanceof Error ? saveError.message : "未知错误", 300);
          }
        } else {
          status = "saving";
          error = "服务商已报告生成成功，但暂未返回视频地址，请稍后查询";
        }
      }

      if (!["queued", "running", "saving", "succeeded", "failed", "cancelled", "expired"].includes(status)) {
        status = "running";
      }
      if (status === "failed") error = str(remote.error?.message || "服务商生成失败", 1000);

      const terminalSuccess = status === "succeeded" || (status === "saving" && String(remote.status).toLowerCase() === "succeeded");
      const terminalFailure = ["failed", "cancelled", "expired"].includes(status);

      const updated = await prisma.$transaction(async tx => {
        const next = await tx.generationJob.update({
          where: { id: job.id },
          data: {
            status,
            outputUrl,
            error,
            ...(terminalSuccess || terminalFailure ? { completedAt: new Date() } : {})
          }
        });
        if (job.shotId) {
          await tx.shot.update({
            where: { id: job.shotId },
            data: { status, ...(outputUrl ? { generatedVideoUrl: outputUrl } : {}) }
          });
        }
        return next;
      });

      if (terminalSuccess) await settleJobReservation(job.id);
      else if (terminalFailure) await markJobForReview(job.id);
      return NextResponse.json({ job: updated });
    }

    const episode = await prisma.episode.findFirst({
      where: { id: str(body.episodeId, 100), projectId: project.id }
    });
    if (!episode) return fail("剧集不存在", 404);

    if (body.action === "script") {
      const script = str(body.script, 60000);
      const lines = script.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      let scene = "主场景";
      const shots: {
        shotNumber: number; sceneName: string; characters: string; description: string;
        dialogue: string; prompt: string; duration: number
      }[] = [];

      for (const line of lines) {
        if (/^场景[：:]/.test(line)) {
          scene = line.replace(/^场景[：:]\s*/, "");
          continue;
        }
        const match = line.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
        const characters = match ? match[1] : "";
        shots.push({
          shotNumber: shots.length + 1,
          sceneName: scene,
          characters,
          description: line,
          dialogue: match ? match[2] : "",
          duration: 5,
          prompt: "真人写实短剧，竖屏9:16，" + scene + "。" + line + "。保持人物外貌、发型、服装、场景连续。自然表演，电影布光。"
        });
      }
      if (!shots.length || shots.length > 80) return fail("请输入1至80条动作或对白");

      await prisma.$transaction(async tx => {
        const existing = await tx.shot.count({ where: { episodeId: episode.id, jobs: { some: {} } } });
        if (existing) throw new Error("已有生成记录，禁止覆盖分镜；请新建剧集或逐镜修改");
        await tx.shot.deleteMany({ where: { episodeId: episode.id } });
        await tx.episode.update({ where: { id: episode.id }, data: { script, status: "storyboarded" } });
        await tx.shot.createMany({ data: shots.map(shot => ({ ...shot, episodeId: episode.id })) });
      });
      return NextResponse.json({ count: shots.length });
    }

    const shot = await prisma.shot.findFirst({
      where: { id: str(body.id, 100), episodeId: episode.id }
    });
    if (!shot) return fail("镜头不存在", 404);

    if (body.action === "edit") {
      const prompt = str(body.prompt);
      if (!prompt) return fail("提示词不能为空");
      return NextResponse.json({ shot: await prisma.shot.update({ where: { id: shot.id }, data: { prompt } }) });
    }

    if (body.action === "video") {
      if (!paidGenerationEnabled()) return fail("付费生成总开关尚未开启；当前按你的要求保持关闭", 403);
      if (!isBytePlusConfigured()) return fail("未配置视频 API Key", 503);
      if (body.confirm !== true) return fail("缺少明确的付费确认");
      const videoRate = configuredUsdRateCents("SEEDANCE_ESTIMATED_USD_PER_5S_1080P");
      if (!videoRate) return fail("未配置1080P视频单价，已禁止生成");

      const existing = await prisma.generationJob.count({
        where: { shotId: shot.id, status: { in: activeShotStatuses } }
      });
      if (existing) return fail("该镜头已有未完成或待核对任务，禁止重复提交");

      const duration = Math.min(15, Math.max(4, shot.duration));
      const cost = estimateVideoCents(videoRate, duration);
      const job = await createReservedJob({
        projectId: project.id,
        shotId: shot.id,
        kind: "video",
        model: process.env.SEEDANCE_MODEL_ID || "dreamina-seedance-2-5-260628",
        prompt: shot.prompt,
        inputJson: JSON.stringify({ duration, ratio: "9:16", resolution: "1080p" })
      }, cost);

      try {
        const remote = await createSeedanceTask({
          prompt: shot.prompt,
          duration,
          resolution: "1080p",
          ratio: "9:16",
          generateAudio: true
        });
        await prisma.$transaction([
          prisma.generationJob.update({
            where: { id: job.id },
            data: { externalTaskId: remote.taskId, status: "queued" }
          }),
          prisma.shot.update({ where: { id: shot.id }, data: { status: "queued" } })
        ]);
      } catch (error) {
        await prisma.generationJob.update({
          where: { id: job.id },
          data: {
            status: "uncertain",
            billingState: "review",
            error: str(error instanceof Error ? error.message : "提交结果未知", 1000)
          }
        });
        return fail("提交结果未知，已保留预算和生成锁。请核对服务商控制台，禁止自动重试", 502);
      }
      return NextResponse.json({ id: job.id });
    }

    return fail("未知操作");
  } catch (error) {
    const message = error instanceof Error ? error.message : "操作失败";
    if (message.startsWith("BUDGET_LIMIT:")) return fail(message.replace("BUDGET_LIMIT:", ""), 402);
    if (message.includes("已有生成记录")) return fail(message, 409);
    return fail(message, 400);
  }
}