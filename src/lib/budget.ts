import { prisma } from "@/lib/db";
import { MAX_BUDGET_CENTS } from "@/lib/budget-policy.mjs";

export function configuredUsdRateCents(name: string) {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.ceil(value * 100 - 1e-9);
}

export function estimateVideoCents(rateCentsPerFiveSeconds: number, durationSeconds: number) {
  return Math.ceil(rateCentsPerFiveSeconds * durationSeconds / 5);
}

async function ensureBudgetAndMigrate(tx: any) {
  await tx.budgetAccount.upsert({
    where: { id: "local" },
    create: { id: "local", limitCents: MAX_BUDGET_CENTS },
    update: { limitCents: MAX_BUDGET_CENTS }
  });

  // Preserve any estimated spend from V0.2 jobs when upgrading an existing local database.
  const legacyJobs = await tx.generationJob.findMany({
    where: { billingState: "none", estimatedCostCents: { gt: 0 } }
  });
  for (const job of legacyJobs) {
    const succeeded = job.status === "succeeded";
    const slotHeld = ["submitting", "queued", "running", "saving", "uncertain"].includes(job.status);
    const changed = await tx.generationJob.updateMany({
      where: { id: job.id, billingState: "none" },
      data: {
        billingState: succeeded ? "estimated" : "review",
        reservedCostCents: succeeded ? 0 : job.estimatedCostCents,
        slotHeld
      }
    });
    if (changed.count === 1) {
      await tx.budgetAccount.update({
        where: { id: "local" },
        data: succeeded
          ? { spentEstimateCents: { increment: job.estimatedCostCents } }
          : {
              reservedCents: { increment: job.estimatedCostCents },
              ...(slotHeld ? { activeJobs: { increment: 1 } } : {})
            }
      });
    }
  }
}

export async function getBudgetSummary() {
  const account = await prisma.$transaction(async tx => {
    await ensureBudgetAndMigrate(tx);
    return tx.budgetAccount.findUniqueOrThrow({ where: { id: "local" } });
  });
  const remainingCents = Math.max(0, MAX_BUDGET_CENTS - account.reservedCents - account.spentEstimateCents);
  return {
    limitCents: MAX_BUDGET_CENTS,
    reservedCents: account.reservedCents,
    spentEstimateCents: account.spentEstimateCents,
    remainingCents,
    activeJobs: account.activeJobs
  };
}

type NewReservedJob = {
  projectId: string;
  shotId?: string | null;
  kind: string;
  model: string;
  prompt: string;
  inputJson: string;
};

export async function createReservedJob(data: NewReservedJob, costCents: number) {
  if (!Number.isInteger(costCents) || costCents <= 0 || costCents > MAX_BUDGET_CENTS) {
    throw new Error("BUDGET_LIMIT:本次任务费用估算无效或超过 $30 总预算");
  }
  return prisma.$transaction(async tx => {
    await ensureBudgetAndMigrate(tx);
    const changed = await tx.$executeRawUnsafe(
      'UPDATE "BudgetAccount" SET "reservedCents" = "reservedCents" + ?, "activeJobs" = "activeJobs" + 1, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = ? AND "spentEstimateCents" + "reservedCents" + ? <= "limitCents" AND "limitCents" <= ? AND "activeJobs" < 1',
      costCents, "local", costCents, MAX_BUDGET_CENTS
    );
    if (changed !== 1) {
      throw new Error("BUDGET_LIMIT:预算不足，或已有一个生成任务正在运行。为避免超额扣费，本次请求已拦截");
    }
    return tx.generationJob.create({
      data: {
        ...data,
        status: "submitting",
        estimatedCostCents: costCents,
        reservedCostCents: costCents,
        billingState: "reserved",
        slotHeld: true
      }
    });
  });
}

async function releaseSlot(tx: any, job: any) {
  if (!job.slotHeld) return;
  const changed = await tx.generationJob.updateMany({
    where: { id: job.id, slotHeld: true },
    data: { slotHeld: false }
  });
  if (changed.count === 1) {
    await tx.budgetAccount.update({
      where: { id: "local" },
      data: { activeJobs: { decrement: 1 } }
    });
  }
}

export async function settleJobReservation(jobId: string) {
  await prisma.$transaction(async tx => {
    const job = await tx.generationJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    if (job.reservedCostCents > 0) {
      const changed = await tx.generationJob.updateMany({
        where: { id: jobId, reservedCostCents: { gt: 0 } },
        data: { reservedCostCents: 0, billingState: "estimated" }
      });
      if (changed.count === 1) {
        await tx.budgetAccount.update({
          where: { id: "local" },
          data: {
            reservedCents: { decrement: job.reservedCostCents },
            spentEstimateCents: { increment: job.reservedCostCents }
          }
        });
      }
    }
    await releaseSlot(tx, job);
  });
}

export async function markJobForReview(jobId: string) {
  await prisma.$transaction(async tx => {
    const job = await tx.generationJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    await tx.generationJob.update({
      where: { id: jobId },
      data: { billingState: job.reservedCostCents > 0 ? "review" : job.billingState }
    });
    await releaseSlot(tx, job);
  });
}

export async function reconcileJobReservation(jobId: string, decision: "release" | "settle") {
  await prisma.$transaction(async tx => {
    const job = await tx.generationJob.findUnique({ where: { id: jobId } });
    if (!job) throw new Error("任务不存在");
    if (job.reservedCostCents > 0) {
      const changed = await tx.generationJob.updateMany({
        where: { id: jobId, reservedCostCents: { gt: 0 } },
        data: {
          reservedCostCents: 0,
          billingState: decision === "release" ? "released" : "estimated",
          status: "reviewed"
        }
      });
      if (changed.count === 1) {
        await tx.budgetAccount.update({
          where: { id: "local" },
          data: decision === "release"
            ? { reservedCents: { decrement: job.reservedCostCents } }
            : {
                reservedCents: { decrement: job.reservedCostCents },
                spentEstimateCents: { increment: job.reservedCostCents }
              }
        });
      }
    }
    const fresh = await tx.generationJob.findUnique({ where: { id: jobId } });
    if (fresh) await releaseSlot(tx, fresh);
    await tx.generationJob.update({ where: { id: jobId }, data: { status: "reviewed" } });
  });
}