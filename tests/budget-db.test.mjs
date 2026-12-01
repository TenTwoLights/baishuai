import test from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const sql = 'UPDATE "BudgetAccount" SET "reservedCents" = "reservedCents" + ?, "activeJobs" = "activeJobs" + 1, "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = ? AND "spentEstimateCents" + "reservedCents" + ? <= "limitCents" AND "limitCents" <= ? AND "activeJobs" < 1';

test("SQLite atomic reservation refuses any amount above the $30 cap", async () => {
  try {
    await prisma.budgetAccount.upsert({
      where: { id: "local" },
      create: { id: "local", limitCents: 3000, reservedCents: 0, spentEstimateCents: 0, activeJobs: 0 },
      update: { limitCents: 3000, reservedCents: 0, spentEstimateCents: 0, activeJobs: 0 }
    });

    const first = await prisma.$executeRawUnsafe(sql, 2950, "local", 2950, 3000);
    assert.equal(first, 1);

    await prisma.budgetAccount.update({
      where: { id: "local" },
      data: { activeJobs: 0 }
    });

    const overBudget = await prisma.$executeRawUnsafe(sql, 51, "local", 51, 3000);
    assert.equal(overBudget, 0);

    const afterRejectedRequest = await prisma.budgetAccount.findUniqueOrThrow({ where: { id: "local" } });
    assert.equal(afterRejectedRequest.reservedCents, 2950);

    await prisma.budgetAccount.update({
      where: { id: "local" },
      data: { reservedCents: 0, spentEstimateCents: 0, activeJobs: 0 }
    });

    const exactLimit = await prisma.$executeRawUnsafe(sql, 3000, "local", 3000, 3000);
    assert.equal(exactLimit, 1);

    const beyondLimit = await prisma.$executeRawUnsafe(sql, 1, "local", 1, 3000);
    assert.equal(beyondLimit, 0);
  } finally {
    await prisma.budgetAccount.updateMany({
      where: { id: "local" },
      data: { reservedCents: 0, spentEstimateCents: 0, activeJobs: 0 }
    });
    await prisma.$disconnect();
  }
});