import type { Goal, Snapshot } from '../types';
import { anchorRate, calcCategoryTotal, calcNetWorth, calcNetWorthForGoal } from './calculations';
import { calcFIREMetrics } from './fireCalculator';

export function reportMissingRates(snapshot: Snapshot, baseCurrency: string): string[] {
  const missing = new Set<string>();
  for (const { items } of snapshot.categories) {
    for (const item of items) {
      if (item.excludeFromNetWorth || item.currency === baseCurrency) continue;
      for (const currency of [item.currency, baseCurrency]) {
        const rate = anchorRate(currency, snapshot.exchangeRates);
        if (!Number.isFinite(rate) || rate <= 0) missing.add(currency);
      }
    }
  }
  return [...missing].sort();
}

export function buildReportPlanning(snapshot: Snapshot, baseCurrency: string, snapshots: Snapshot[], goals: Goal[]) {
  if (reportMissingRates(snapshot, baseCurrency).length) return null;
  const assets = snapshot.categories.filter(c => c.type === 'asset');
  const cashCategory = assets.find(c => c.id === 'default-cash');
  const cash = cashCategory ? calcCategoryTotal(cashCategory, baseCurrency, snapshot.exchangeRates) : null;
  const otherLiquid = assets.filter(c => c.id !== 'default-cash' && c.isLiquid)
    .reduce((sum, c) => sum + calcCategoryTotal(c, baseCurrency, snapshot.exchangeRates), 0);
  const cashMonths = cash !== null && cash >= 0 && (snapshot.monthlyExpenses ?? 0) > 0
    ? cash / snapshot.monthlyExpenses! : null;
  // Use the exact selected snapshot and never draw cash flow from later months.
  const prior = snapshots.filter(s => s.month < snapshot.month).sort((a, b) => b.month.localeCompare(a.month));
  const previous = prior[0];
  const change = previous && reportMissingRates(previous, baseCurrency).length === 0
    ? { month: previous.month, amount: calcNetWorth(snapshot, baseCurrency).netWorth - calcNetWorth(previous, baseCurrency).netWorth }
    : null;
  const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  const trend = [snapshot, ...prior.filter(s => monthIndex(snapshot.month) - monthIndex(s.month) < 12)]
    .reverse().map(s => ({ month: s.month, netWorth: reportMissingRates(s, baseCurrency).length
      ? null : calcNetWorth(s, baseCurrency).netWorth }));
  return {
    cash, otherLiquid, cashMonths, change, trend,
    goals: goals.filter(g => g.type !== 'fire').map(goal => {
      const eligible = calcNetWorthForGoal(snapshot, baseCurrency, goal.excludedCategoryIds);
      const target = goal.targetAmount > 0 ? goal.targetAmount : null;
      const nextMilestone = [...(goal.milestones ?? [])]
        .sort((a, b) => a.targetAmount - b.targetAmount).find(m => m.targetAmount > Math.max(0, eligible));
      return {
        goal, eligible, target, nextMilestone,
        progress: target === null ? null : Math.min(100, Math.max(0, 100 * eligible / target)),
        gap: target === null ? null : Math.max(0, target - eligible),
      };
    }),
    fire: goals.filter(g => g.type === 'fire').map(goal => ({
      goal, metrics: calcFIREMetrics(goal, snapshot, baseCurrency, [snapshot, ...prior]),
    })),
  };
}
