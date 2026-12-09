import { ContributionFrequency, InvestmentPeriodDuration, ShareTransactionType } from '@prisma/client';
import Decimal from 'decimal.js';

export interface GeneratedPeriodSlot {
  periodIndex: number;
  periodLabel: string;
  dueDate: Date;
  effectiveDueDate: Date;
  graceEndDate: Date;
}

/**
 * Clamp a day-of-month to the last valid day of the target year/month
 * (handles 29th, 30th, 31st in February and 30-day months).
 */
export function buildClampedMonthDate(year: number, monthIndex: number, dueDay: number): Date {
  const lastDayOfMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, dueDay), lastDayOfMonth);
  return new Date(Date.UTC(year, monthIndex, clampedDay, 12, 0, 0, 0));
}

/**
 * Shift weekend due dates (Saturday/Sunday) forward to Monday for business-day consistency.
 */
export function adjustForWeekend(date: Date): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDay();
  if (day === 6) {
    result.setUTCDate(result.getUTCDate() + 2);
  } else if (day === 0) {
    result.setUTCDate(result.getUTCDate() + 1);
  }
  return result;
}

export function addDaysUtc(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function computeInvestmentPeriodEndDate(
  startDate: Date,
  durationType: InvestmentPeriodDuration,
  explicitEndDate?: Date,
): Date {
  if (explicitEndDate) {
    return explicitEndDate;
  }
  const d = new Date(startDate.getTime());
  switch (durationType) {
    case InvestmentPeriodDuration.WEEKLY:
      return addDaysUtc(d, 7);
    case InvestmentPeriodDuration.MONTHLY:
      d.setUTCMonth(d.getUTCMonth() + 1);
      return d;
    case InvestmentPeriodDuration.QUARTERLY:
      d.setUTCMonth(d.getUTCMonth() + 3);
      return d;
    case InvestmentPeriodDuration.HALF_YEARLY:
      d.setUTCMonth(d.getUTCMonth() + 6);
      return d;
    case InvestmentPeriodDuration.ANNUALLY:
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      return d;
    case InvestmentPeriodDuration.CUSTOM:
    default:
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      return d;
  }
}

/**
 * Generate periodic obligation slots between startDate and endDate without duplicates.
 */
export function generateObligationSlots(params: {
  startDate: Date;
  endDate: Date;
  frequency: ContributionFrequency;
  dueDay: number;
  customIntervalDays?: number | null;
  graceDays: number;
  startIndex?: number;
}): GeneratedPeriodSlot[] {
  const { startDate, endDate, frequency, dueDay, customIntervalDays, graceDays, startIndex = 1 } =
    params;

  if (frequency === ContributionFrequency.AD_HOC || endDate.getTime() < startDate.getTime()) {
    return [];
  }

  const slots: GeneratedPeriodSlot[] = [];
  let idx = startIndex;

  if (
    frequency === ContributionFrequency.WEEKLY ||
    frequency === ContributionFrequency.FORTNIGHTLY ||
    frequency === ContributionFrequency.CUSTOM
  ) {
    const stepDays =
      frequency === ContributionFrequency.WEEKLY
        ? 7
        : frequency === ContributionFrequency.FORTNIGHTLY
          ? 14
          : Math.max(1, customIntervalDays ?? 30);

    let cursor = new Date(startDate.getTime());
    while (cursor.getTime() <= endDate.getTime() && slots.length < 366) {
      const effectiveDue = adjustForWeekend(cursor);
      const graceEnd = addDaysUtc(effectiveDue, Math.max(0, graceDays));
      slots.push({
        periodIndex: idx,
        periodLabel: `Period ${idx} (${cursor.toISOString().slice(0, 10)})`,
        dueDate: new Date(cursor.getTime()),
        effectiveDueDate: effectiveDue,
        graceEndDate: graceEnd,
      });
      idx += 1;
      cursor = addDaysUtc(cursor, stepDays);
    }
    return slots;
  }

  const monthStep =
    frequency === ContributionFrequency.MONTHLY
      ? 1
      : frequency === ContributionFrequency.QUARTERLY
        ? 3
        : frequency === ContributionFrequency.HALF_YEARLY
          ? 6
          : 12;

  let year = startDate.getUTCFullYear();
  let month = startDate.getUTCMonth();

  let candidate = buildClampedMonthDate(year, month, dueDay);
  if (candidate.getTime() < startDate.getTime()) {
    month += monthStep;
    year += Math.floor(month / 12);
    month = month % 12;
    candidate = buildClampedMonthDate(year, month, dueDay);
  }

  while (candidate.getTime() <= endDate.getTime() && slots.length < 120) {
    const effectiveDue = adjustForWeekend(candidate);
    const graceEnd = addDaysUtc(effectiveDue, Math.max(0, graceDays));
    const label = candidate.toISOString().slice(0, 7);
    slots.push({
      periodIndex: idx,
      periodLabel: label,
      dueDate: candidate,
      effectiveDueDate: effectiveDue,
      graceEndDate: graceEnd,
    });
    idx += 1;
    month += monthStep;
    year += Math.floor(month / 12);
    month = month % 12;
    candidate = buildClampedMonthDate(year, month, dueDay);
  }

  return slots;
}

export interface ShareEventForWeighting {
  userId: string;
  type: ShareTransactionType;
  shares: Decimal;
  effectiveDate: Date;
}

/**
 * Compute time-weighted shareholding (in share-months, 30.4375-day months or exact day fraction)
 * for each member over [periodStart, periodEnd].
 */
export function calculateTimeWeightedShareMonths(params: {
  events: ShareEventForWeighting[];
  periodStart: Date;
  periodEnd: Date;
}): Map<string, Decimal> {
  const { events, periodStart, periodEnd } = params;
  const totalMs = Math.max(1, periodEnd.getTime() - periodStart.getTime());
  const totalMonths = new Decimal(totalMs).div(1000 * 60 * 60 * 24 * 30.4375);

  const byUser = new Map<string, ShareEventForWeighting[]>();
  for (const ev of events) {
    const list = byUser.get(ev.userId) ?? [];
    list.push(ev);
    byUser.set(ev.userId, list);
  }

  const result = new Map<string, Decimal>();

  for (const [userId, userEvents] of byUser.entries()) {
    const sorted = [...userEvents].sort(
      (a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime(),
    );

    let runningShares = new Decimal(0);
    let cursorMs = periodStart.getTime();
    let weightedShareMs = new Decimal(0);

    for (const ev of sorted) {
      const evMs = ev.effectiveDate.getTime();
      const delta =
        ev.type === ShareTransactionType.REDEMPTION || ev.type === ShareTransactionType.TRANSFER_OUT
          ? ev.shares.negated()
          : ev.shares;

      if (evMs <= periodStart.getTime()) {
        runningShares = Decimal.max(0, runningShares.plus(delta));
        continue;
      }
      if (evMs >= periodEnd.getTime()) {
        break;
      }

      if (evMs > cursorMs && runningShares.greaterThan(0)) {
        weightedShareMs = weightedShareMs.plus(runningShares.times(evMs - cursorMs));
      }
      cursorMs = evMs;
      runningShares = Decimal.max(0, runningShares.plus(delta));
    }

    if (periodEnd.getTime() > cursorMs && runningShares.greaterThan(0)) {
      weightedShareMs = weightedShareMs.plus(runningShares.times(periodEnd.getTime() - cursorMs));
    }

    const shareMonths = weightedShareMs
      .div(totalMs)
      .times(totalMonths)
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    if (shareMonths.greaterThan(0)) {
      result.set(userId, shareMonths);
    }
  }

  return result;
}
