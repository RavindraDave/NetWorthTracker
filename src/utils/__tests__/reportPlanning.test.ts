import { describe, expect, it } from 'vitest';
import { buildReportPlanning, reportMissingRates } from '../reportPlanning';
import { buildSnapshotReport, type ReportOptions } from '../printReport';
import type { Category, Goal, LineItem, Snapshot } from '../../types';

const item = (id: string, amount: number, extra: Partial<LineItem> = {}): LineItem =>
  ({ id, name: id, amount, currency: 'USD', ...extra });
const cat = (id: string, items: LineItem[], extra: Partial<Category> = {}): Category =>
  ({ id, name: id, type: 'asset', icon: 'wallet', isLiquid: true, isInvestable: true, items, ...extra });
const snapshot: Snapshot = {
  id: 's2', month: '2026-02', createdAt: '', updatedAt: '', notes: 'PRIVATE-NOTE',
  exchangeRates: { SGD: 1.25 }, monthlyIncome: 200, monthlyExpenses: 100,
  categories: [
    cat('default-cash', [item('PRIVATE-CASH', 250, { currency: 'SGD' }), item('EXCLUDED', 60, { excludeFromNetWorth: true })]),
    cat('funds', [item('PRIVATE-FUND', 300, { excludeFromGoals: true })]),
    cat('home', [item('PRIVATE-HOME', 500)], { isLiquid: false, isInvestable: false }),
    cat('loan', [item('PRIVATE-LOAN', 100)], { type: 'liability', isInvestable: false }),
  ],
};
const goal: Goal = {
  id: 'g', name: '<PRIVATE-GOAL>', type: 'custom', targetAmount: 1000, targetDate: '2030-08-01', createdAt: '',
  excludedCategoryIds: ['home'], milestones: [{ id: 'm', label: '<PRIVATE-MILESTONE>', targetAmount: 400 }],
};
const fire: Goal = { ...goal, id: 'f', name: 'PRIVATE-RETIREMENT', type: 'fire', annualExpenses: 40, cashflowWindow: 2 };
const prior: Snapshot = { ...snapshot, id: 's1', month: '2026-01', monthlyIncome: 400, monthlyExpenses: 200, categories: [] };
const future: Snapshot = { ...snapshot, id: 's3', month: '2026-03', monthlyIncome: 10000 };
const options: ReportOptions = { mode: 'shareable', goals: [goal, fire], snapshots: [future, prior, snapshot] };

describe('print report planning', () => {
  it('separates cash, other liquid assets, goal eligibility and FIRE from total net worth', () => {
    const p = buildReportPlanning(snapshot, 'USD', options.snapshots, options.goals)!;
    expect(p).toMatchObject({ cash: 200, otherLiquid: 300, cashMonths: 2, change: { month: '2026-01', amount: 900 } });
    expect(p.goals[0]).toMatchObject({ eligible: 100, target: 1000, progress: 10, gap: 900, nextMilestone: { id: 'm' } });
    expect(p.fire[0].metrics).toMatchObject({ fiNumber: 1000, currentNetWorth: 200, monthlySavings: 150 });
  });

  it('flags missing base and foreign rates, but ignores excluded assets', () => {
    expect(reportMissingRates({ ...snapshot, exchangeRates: {} }, 'INR')).toEqual(['INR', 'SGD']);
    const foreign = { ...snapshot, exchangeRates: { SGD: NaN } };
    expect(buildReportPlanning(foreign, 'USD', [], [])).toBeNull();
    expect(buildReportPlanning({ ...snapshot, categories: [] }, 'USD', [], [])?.cash).toBeNull();
  });

  it('does not emit private names, notes, cash flow or earmarking claims in the default export', () => {
    const html = buildSnapshotReport(snapshot, 'USD', undefined, options);
    expect(html).not.toContain('PRIVATE-');
    expect(html).not.toContain('Savings Rate');
    expect(html).not.toContain('Cash coverage');
    for (const label of ['Cash &amp; bank balances', 'Other assets marked liquid', 'Life goals', 'Remaining gap', 'not earmarked', 'Print / Save as PDF']) expect(html).toContain(label);
  });

  it('includes opted-in details with HTML escaping and handles an expense-only snapshot', () => {
    const html = buildSnapshotReport({ ...snapshot, monthlyIncome: 0 }, 'USD', undefined, {
      ...options, mode: 'detailed', includeCashFlow: true, includeGoalNames: true, includeNotes: true,
    });
    expect(html).toContain('PRIVATE-CASH');
    expect(html).toContain('PRIVATE-NOTE');
    expect(html).toContain('&lt;PRIVATE-GOAL&gt;');
    expect(html).toContain('&lt;PRIVATE-MILESTONE&gt;');
    expect(html).toContain('Savings Rate');
    expect(html).toContain('Not available');
    expect(html).toContain('2.0 months');
  });

  it('marks included net-worth-only items in the Detailed report, but never lists fully excluded items', () => {
    const fixture = {
      ...snapshot,
      categories: [
        ...snapshot.categories,
        cat('grouped', [
          item('Grouped net-worth-only account', 100, { excludeFromGoals: true, subCategoryId: 'reserve' }),
          item('Fully excluded grouped account', 200, { excludeFromGoals: true, excludeFromNetWorth: true, subCategoryId: 'reserve' }),
          item('Ordinary grouped account', 300, { subCategoryId: 'reserve' }),
        ], { subCategories: [{ id: 'reserve', name: 'Reserve' }] }),
      ],
    };
    const html = buildSnapshotReport(fixture, 'USD', undefined, { ...options, mode: 'detailed' });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const marks = [...doc.querySelectorAll('.goal-exclusion')];
    expect(marks.map(mark => mark.textContent)).toEqual(['◆', '◆']);
    expect(marks.every(mark => mark.getAttribute('aria-label') === 'Net worth only')).toBe(true);
    expect(marks.map(mark => mark.previousElementSibling?.textContent))
      .toEqual(['PRIVATE-FUND', 'Grouped net-worth-only account']);
    expect(doc.querySelectorAll('.report-legend')).toHaveLength(1);
    expect(html).not.toContain('Fully excluded grouped account');
    expect(html).toContain('but not toward goals or FIRE');
    expect(buildSnapshotReport(fixture, 'USD', undefined, options)).not.toContain('Net worth only');
  });

  it('withholds converted totals on missing FX instead of reporting fallback valuations', () => {
    const html = buildSnapshotReport({ ...snapshot, exchangeRates: {} }, 'USD', undefined, { ...options, mode: 'detailed' });
    expect(html).toContain('Missing exchange rates for SGD');
    expect(html).not.toContain('PRIVATE-CASH');
    expect(html).not.toContain('Remaining gap');
  });
});
