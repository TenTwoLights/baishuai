export const MAX_BUDGET_CENTS = 3000;

export function usdRateToCents(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.ceil(value * 100 - 1e-9);
}

export function estimateVideoCostCents(rateCentsPerFiveSeconds, durationSeconds) {
  if (!Number.isInteger(rateCentsPerFiveSeconds) || rateCentsPerFiveSeconds <= 0) {
    throw new Error("缺少有效的 1080P 视频单价");
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("视频时长无效");
  }
  // Reserve complete five-second billing blocks so short clips are never under-reserved.
  return rateCentsPerFiveSeconds * Math.ceil(durationSeconds / 5);
}

export function fitsBudget(spentCents, reservedCents, requestedCents, limitCents = MAX_BUDGET_CENTS) {
  return [spentCents, reservedCents, requestedCents, limitCents].every(
    value => Number.isInteger(value) && value >= 0
  ) && spentCents + reservedCents + requestedCents <= Math.min(limitCents, MAX_BUDGET_CENTS);
}