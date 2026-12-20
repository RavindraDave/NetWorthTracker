import { Snapshot, UserPreferences, Category, LineItem, Goal } from '../types';
import { calcNetWorth, convertToBase, calcSavingsRate, anchorRate } from './calculations';
import { resolveNumberLocale, formatCurrency } from './currencies';
import { groupItemsBySubCategory } from './subCategories';
import { buildReportPlanning, reportMissingRates } from './reportPlanning';

/** Format a summary/aggregate amount — whole numbers, no cents. */
function fmtSummary(amount: number, currency: string, locale: string): string {
  return formatCurrency(amount, currency, { locale, precision: 0 });
}

/** Format a line-item amount — 2 decimal places for consistent width. */
function fmtItem(amount: number, currency: string, locale: string): string {
  return formatCurrency(amount, currency, { locale, precision: 2 });
}

/** Convert YYYY-MM to a human-readable label like "May 2026". */
function monthLabel(month: string): string {
  const [year, mon] = month.split('-');
  const d = new Date(Number(year), Number(mon) - 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** Everything `buildCategoryRows` needs that isn't the category list itself. */
export interface CategoryRowsContext {
  categoryTotals: Record<string, number>;
  snapshot: Snapshot;
  baseCurrency: string;
  locale: string;
}

/**
 * Render one bordered block per category: a header strip with the category total,
 * then a fixed-layout table of its included line items.
 *
 * Module-level and pure so the table structure can be unit-tested — a colgroup
 * misalignment shipped from this function once, and `window.print()` fires
 * immediately, so the HTML is never seen during a normal UX pass.
 *
 * The 50/10/20/20 colgroup with `table-layout:fixed` is load-bearing: it is what
 * keeps columns aligned across categories with differing content widths. Never
 * nest a table inside a cell here — that reintroduces `table-layout:auto`.
 */
export function buildCategoryRows(cats: Category[], ctx: CategoryRowsContext): string {
  const { categoryTotals, snapshot, baseCurrency, locale } = ctx;
  return cats.map(cat => {
    const catTotal = categoryTotals[cat.id] ?? 0;
    const visibleItems = cat.items.filter(i => !i.excludeFromNetWorth);

    const itemRow = (item: LineItem, indented: boolean) => {
      const baseVal = convertToBase(item.amount, item.currency, baseCurrency, snapshot.exchangeRates);
      // Indent via padding on the first cell only. The colgroup fixes the column
      // width, so the indent eats into the cell rather than shifting the columns.
      const namePad = indented ? '5px 8px 5px 28px' : '5px 8px';
      const name = escHtml(item.name);
      const itemLabel = item.excludeFromGoals
        ? `<span class="report-item-label"><span class="report-item-name">${name}</span><span class="goal-exclusion report-diamond" role="img" aria-label="Net worth only">◆</span></span>`
        : name;
      return `
        <tr>
          <td style="padding:${namePad};color:#374151;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${itemLabel}</td>
          <td style="padding:5px 8px;color:#6b7280;text-align:center;">${escHtml(item.currency)}</td>
          <td style="padding:5px 8px;color:#374151;text-align:right;white-space:nowrap;">${fmtItem(item.amount, item.currency, locale)}</td>
          <td style="padding:5px 8px;color:#374151;text-align:right;white-space:nowrap;">${fmtSummary(baseVal, baseCurrency, locale)}</td>
        </tr>`;
    };

    /**
     * Group headers are ordinary rows spanning the first three columns — NOT a
     * nested table. Nesting a table inside a cell would reintroduce
     * `table-layout:auto` and misalign every category block against the others.
     */
    const groupHeaderRow = (name: string, total: number) => `
        <tr>
          <td colspan="3" style="padding:5px 8px;font-weight:600;color:#374151;background:#fafafa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(name)}</td>
          <td style="padding:5px 8px;text-align:right;font-weight:600;color:#374151;background:#fafafa;white-space:nowrap;">${fmtSummary(total, baseCurrency, locale)}</td>
        </tr>`;

    const groups = groupItemsBySubCategory(cat, baseCurrency, snapshot.exchangeRates);
    const namedGroups = groups.filter(g => g.id !== null);

    let itemRows: string;
    if (namedGroups.length === 0) {
      itemRows = visibleItems.map(item => itemRow(item, false)).join('');
    } else {
      itemRows = groups.map(group => {
        const rows = group.items.filter(i => !i.excludeFromNetWorth);
        if (rows.length === 0) return '';
        // Ungrouped items print under "Other" only because named groups exist to
        // contrast against; with no groups at all they'd print bare (branch above).
        const header = groupHeaderRow(group.id === null ? 'Other' : group.name, group.total);
        return header + rows.map(item => itemRow(item, true)).join('');
      }).join('');
    }

    return `
      <div class="report-category" style="margin-bottom:16px;">
        <div class="report-category-heading" style="display:flex;justify-content:space-between;align-items:center;background:#f9fafb;border-left:3px solid #10b981;padding:6px 10px;margin-bottom:4px;">
          <span style="font-weight:600;color:#111827;">${escHtml(cat.name)}</span>
          <span style="font-weight:600;color:#111827;">${fmtSummary(catTotal, baseCurrency, locale)}</span>
        </div>
        ${visibleItems.length > 0 ? `
        <table style="width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed;">
          <colgroup>
            <col style="width:50%;" />
            <col style="width:10%;" />
            <col style="width:20%;" />
            <col style="width:20%;" />
          </colgroup>
          <thead>
            <tr style="background:#f3f4f6;">
              <th style="padding:4px 8px;text-align:left;color:#6b7280;font-weight:500;">Item</th>
              <th style="padding:4px 8px;text-align:center;color:#6b7280;font-weight:500;">Currency</th>
              <th style="padding:4px 8px;text-align:right;color:#6b7280;font-weight:500;">Amount</th>
              <th style="padding:4px 8px;text-align:right;color:#6b7280;font-weight:500;">Value (${escHtml(baseCurrency)})</th>
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
        </table>` : '<p style="font-size:12px;color:#9ca3af;margin:4px 8px;">All items in this category are excluded from net worth.</p>'}
      </div>`;
  }).join('');
}

export interface ReportOptions {
  mode: 'shareable' | 'detailed';
  includeCashFlow?: boolean;
  includeGoalNames?: boolean;
  includeNotes?: boolean;
  goals: Goal[];
  snapshots: Snapshot[];
}

function planningSections(snapshot: Snapshot, baseCurrency: string, locale: string, options: ReportOptions): string {
  const plan = buildReportPlanning(snapshot, baseCurrency, options.snapshots, options.goals);
  if (!plan) return '';
  const amount = (value: number | null) => value !== null && Number.isFinite(value)
    ? fmtSummary(value, baseCurrency, locale) : 'Not available';
  const percentage = (value: number | null) => value === null ? 'Not available' : `${value.toFixed(1)}%`;
  const liquidity = `
    <h2>Liquidity</h2>
    <dl class="report-stats">
      <div><dt>Cash &amp; bank balances</dt><dd>${plan.cash === null ? 'Not classified' : amount(plan.cash)}</dd></div>
      <div><dt>Other assets marked liquid</dt><dd>${amount(plan.otherLiquid)}</dd></div>
      ${options.includeCashFlow && plan.cashMonths !== null ? `<div><dt>Cash coverage of recorded spending</dt><dd>${plan.cashMonths.toFixed(1)} months</dd></div>` : ''}
    </dl>
    <p class="report-note">Cash uses the app’s Cash &amp; Bank Accounts category. Other liquid assets may need to be sold or redeemed. Balances do not establish withdrawal timing or restrictions.</p>`;
  const change = plan.change
    ? `<p class="report-note">Net worth change vs. ${escHtml(monthLabel(plan.change.month))}: ${plan.change.amount > 0 ? '+' : ''}${amount(plan.change.amount)}</p>` : '';
  const goals = plan.goals.length ? `
    <h2>Life goals</h2>
    <p class="report-note">Current goal settings applied to this snapshot. Eligible net worth is not earmarked money and may count toward more than one goal.</p>
    <table class="report-grid report-goals">
      <colgroup><col style="width:28%"><col style="width:14%"><col style="width:17%">
        <col style="width:12%"><col style="width:16%"><col style="width:13%"></colgroup>
      <thead><tr><th>Goal</th><th>Target</th><th>Eligible net worth</th><th>Progress</th><th>Remaining</th><th>Target date</th></tr></thead>
      <tbody>${plan.goals.map(({ goal, target, eligible, progress, gap, nextMilestone }, i) => `<tr>
        <th scope="row">${options.includeGoalNames ? escHtml(goal.name) : `Goal ${i + 1}`}
        ${nextMilestone ? `<small>Next milestone: ${options.includeGoalNames ? escHtml(nextMilestone.label) + ' · ' : ''}${amount(nextMilestone.targetAmount)}</small>` : ''}</th>
        <td>${amount(target)}</td><td>${amount(eligible)}</td><td>${percentage(progress)}</td><td>${amount(gap)}</td>
        <td>${goal.targetDate ? escHtml(goal.targetDate) : 'Not set'}</td>
      </tr>`).join('')}</tbody>
    </table>` : '';
  const fire = plan.fire.length ? `
    <h2>Financial independence (FIRE)</h2>
    ${plan.fire.map(({ goal, metrics }, i) => {
      const hasTarget = Number.isFinite(metrics.fiNumber) && metrics.fiNumber > 0;
      const years = metrics.yearsToFI;
      return `<section class="report-fire">
        ${options.includeGoalNames || plan.fire.length > 1 ? `<h3>${options.includeGoalNames ? escHtml(goal.name) : `FIRE goal ${i + 1}`}</h3>` : ''}
        <dl class="report-stats">
          <div><dt>Eligible investable net worth</dt><dd>${amount(metrics.currentNetWorth)}</dd></div>
          <div><dt>FIRE target</dt><dd>${hasTarget ? amount(metrics.fiNumber) : 'Not set'}</dd></div>
          <div><dt>Target progress</dt><dd>${hasTarget ? percentage(metrics.progressPercentage) : 'Not available'}</dd></div>
          <div><dt>Remaining gap</dt><dd>${hasTarget ? amount(Math.max(0, metrics.fiNumber - metrics.currentNetWorth)) : 'Not available'}</dd></div>
          ${options.includeCashFlow ? `<div><dt>Estimated time to target</dt><dd>${!hasTarget || years === null || !Number.isFinite(years) ? 'Not available' : metrics.isFI ? 'Target reached' : `${years.toFixed(1)} years`}</dd></div>` : ''}
          <div><dt>Illustrative monthly withdrawal (gross)</dt><dd>${amount(Math.max(0, metrics.monthlyPassiveIncome))}</dd></div>
        </dl>
        <p class="report-note">${escHtml(`Current settings: ${goal.expectedReturn ?? 7}% nominal return, ${goal.inflationRate ?? 3}% inflation, ${metrics.safeWithdrawalRate.toFixed(2)}% withdrawal rate, ${goal.annualSavingsGrowth ?? 0}% savings growth.`)}
          ${options.includeCashFlow ? ` Spending target: ${amount(goal.annualExpenses ?? null)}/year. Savings used: ${amount(metrics.monthlySavings)}/month, based on ${(goal.cashflowWindow ?? 1) > 1 ? `up to ${goal.cashflowWindow} snapshots with cash-flow data through this month` : 'this snapshot'}.` : ''} Estimate, not a guarantee.</p>
      </section>`;
    }).join('')}` : '';
  const trend = options.mode === 'detailed' && plan.trend.length > 1 ? `
    <section class="report-trend"><h2>Net worth over the last 12 months</h2>
    <p class="report-note">Recorded snapshots only, using their own exchange rates.</p>
    <table class="report-grid"><thead><tr><th>Snapshot</th><th>Net worth</th></tr></thead>
      <tbody>${plan.trend.map(point => `<tr><th scope="row">${escHtml(monthLabel(point.month))}</th><td>${point.netWorth === null ? 'Missing exchange rates' : amount(point.netWorth)}</td></tr>`).join('')}</tbody>
    </table></section>` : '';
  return change + liquidity + goals + fire + trend;
}

/** Build the report. Legacy callers without options keep the original detail report. */
export function buildSnapshotReport(snapshot: Snapshot, baseCurrency: string, numberFormat?: UserPreferences['numberFormat'], options?: ReportOptions): string {
  const locale = resolveNumberLocale(baseCurrency, numberFormat);
  const missingRates = options ? reportMissingRates(snapshot, baseCurrency) : [];
  const hasMissingRates = missingRates.length > 0;
  const { totalAssets, totalLiabilities, netWorth, categoryTotals } = hasMissingRates
    ? { totalAssets: 0, totalLiabilities: 0, netWorth: 0, categoryTotals: {} }
    : calcNetWorth(snapshot, baseCurrency);
  const detail = !options || options.mode === 'detailed';
  const label = monthLabel(snapshot.month);
  const generatedDate = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

  const income = snapshot.monthlyIncome ?? 0;
  const expenses = snapshot.monthlyExpenses ?? 0;
  const savings = income - expenses;
  const savingsRate = calcSavingsRate(income, expenses).toFixed(1);
  const hasCashFlow = options
    ? options.includeCashFlow && (snapshot.monthlyIncome !== undefined || snapshot.monthlyExpenses !== undefined)
    : income > 0;

  const nwColor = netWorth >= 0 ? '#16a34a' : '#dc2626';

  // Build asset section rows
  const assetCats = snapshot.categories.filter(
    cat => cat.type === 'asset' && cat.items.length > 0
  );
  const liabilityCats = snapshot.categories.filter(
    cat => cat.type === 'liability' && cat.items.length > 0
  );

  const rowsCtx: CategoryRowsContext = { categoryTotals, snapshot, baseCurrency, locale };
  const hasGoalExcludedHoldings = detail && !hasMissingRates &&
    snapshot.categories.some(c => c.items.some(item => item.excludeFromGoals && !item.excludeFromNetWorth));

  const cashFlowHtml = hasCashFlow ? `
  <div style="display:flex;gap:16px;margin-bottom:24px;flex-wrap:wrap;">
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:12px 18px;flex:1;min-width:120px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Income</div>
      <div style="font-size:16px;font-weight:600;color:#111827;">${fmtSummary(income, baseCurrency, locale)}</div>
    </div>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:12px 18px;flex:1;min-width:120px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Expenses</div>
      <div style="font-size:16px;font-weight:600;color:#111827;">${fmtSummary(expenses, baseCurrency, locale)}</div>
    </div>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:12px 18px;flex:1;min-width:120px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Savings</div>
      <div style="font-size:16px;font-weight:600;color:${savings >= 0 ? '#16a34a' : '#dc2626'};">${fmtSummary(savings, baseCurrency, locale)}</div>
    </div>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:12px 18px;flex:1;min-width:120px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Savings Rate</div>
      <div style="font-size:16px;font-weight:600;color:#111827;">${income > 0 ? savingsRate + '%' : 'Not available'}</div>
    </div>
  </div>` : '';

  // Collect non-base currencies actually used in line items
  const usedForeignCurrencies = Array.from(
    new Set(
      snapshot.categories.flatMap(cat =>
        cat.items
          .filter(i => !i.excludeFromNetWorth && i.currency !== baseCurrency)
          .map(i => i.currency)
      )
    )
  ).sort();

  const exchangeRatesHtml = usedForeignCurrencies.length > 0 ? (() => {
    const ratesUpdated = snapshot.ratesLastUpdated
      ? new Date(snapshot.ratesLastUpdated).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
      : null;

    const rates = snapshot.exchangeRates ?? {};
    const baseRate = anchorRate(baseCurrency, rates);
    const rateRows = usedForeignCurrencies.map(currency => {
      const currRate = anchorRate(currency, rates);
      const displayRate = baseRate > 0 && currRate > 0 ? baseRate / currRate : 0;
      const rateStr = displayRate > 0
        ? formatCurrency(displayRate, baseCurrency, { locale, precision: 4 })
         : options ? '<span style="color:#dc2626;">Not set</span>' : '<span style="color:#dc2626;">Not set (treated as 1:1)</span>';
      return `
        <tr>
          <td style="padding:4px 10px;color:#374151;font-family:monospace;font-size:12px;">${escHtml(currency)}</td>
          <td style="padding:4px 10px;color:#374151;font-size:12px;">1 ${escHtml(currency)} = ${rateStr}</td>
        </tr>`;
    }).join('');

    return `
  <div style="margin-top:20px;padding:14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;">
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">
      <div style="font-size:12px;font-weight:600;color:#374151;text-transform:uppercase;letter-spacing:.05em;">Exchange Rates Used</div>
      ${ratesUpdated ? `<div style="font-size:11px;color:#6b7280;">Rates as of ${escHtml(ratesUpdated)}</div>` : ''}
    </div>
    <table style="border-collapse:collapse;">
      <tbody>${rateRows}</tbody>
    </table>
  </div>`;
  })() : '';

  const notesHtml = snapshot.notes && (!options || options.includeNotes) ? `
  <div style="margin-top:24px;padding:14px;background:#fefce8;border:1px solid #fde68a;border-radius:6px;">
    <div style="font-size:12px;font-weight:600;color:#92400e;margin-bottom:6px;text-transform:uppercase;letter-spacing:.05em;">Notes</div>
    <p style="margin:0;font-size:13px;color:#78350f;white-space:pre-wrap;">${escHtml(snapshot.notes)}</p>
  </div>` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WealthPulse — ${escHtml(label)}</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 16mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif;
      font-size: 13px;
      color: #111827;
      background: #ffffff;
      margin: 0;
      padding: 20px 28px;
    }
    h1 { margin: 0 0 2px; font-size: 20px; font-weight: 700; color: #111827; }
    h2 { margin: 20px 0 10px; font-size: 15px; font-weight: 600; color: #111827; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; }
    .subtitle { font-size: 13px; color: #6b7280; margin: 0 0 20px; }
    table { border-collapse: collapse; width: 100%; }
    .report-stats { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px 16px; margin:0; }
    .report-stats dt { font-size:11px; color:#475569; }
    .report-stats dd { margin:2px 0 0; font-weight:600; font-size:15px; overflow-wrap:anywhere; }
    .report-note { color:#475569; font-size:11px; margin:7px 0; }
    .report-grid thead { background:#f3f4f6; }
    .report-grid th, .report-grid td { padding:5px; text-align:left; border-bottom:1px solid #e5e7eb; overflow-wrap:anywhere; }
    .report-grid small { display:block; font-weight:400; }
    .report-goals { table-layout:fixed; }
    .report-goals td, .report-goals thead th { overflow-wrap:normal; }
    .report-goals td:last-child { white-space:nowrap; }
    .report-trend { margin-bottom:16px; }
    .report-item-label { display:flex; align-items:baseline; gap:7px; min-width:0; }
    .report-item-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .report-diamond { color:#89500a; font-size:10px; flex:none; }
    .report-legend .report-diamond { margin-right:4px; }
    .report-fire { margin:10px 0; }
    .report-toolbar { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:16px; }
    .report-toolbar button { font:inherit; cursor:pointer; padding:7px 12px; }
    @media (max-width:520px) {
      body { padding:12px; }
      .report-stats { grid-template-columns:repeat(2, minmax(0, 1fr)); }
      .report-grid { font-size:11px; }
    }
    @media print {
      h2, h3, .report-category-heading { break-after:avoid; }
      tr, .report-stats > div, .report-trend { break-inside:avoid; }
      body { padding: 0; }
      .report-footer { margin-top:10px !important; padding-top:6px !important; }
      .report-category { margin-bottom:11px !important; }
      .report-diamond { print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  ${options ? `<div class="report-toolbar no-print"><span>${detail ? 'Detailed report. Review private information before sharing.' : 'Shareable summary. Financial totals are still sensitive.'}</span><button id="print-report" type="button">Print / Save as PDF</button></div>` : ''}
  <!-- Header -->
  <h1>WealthPulse — Net Worth Report</h1>
  <p class="subtitle">${escHtml(label)} &nbsp;·&nbsp; Generated ${escHtml(generatedDate)}${options ? ` &nbsp;·&nbsp; ${escHtml(baseCurrency)}` : ''}</p>

  <!-- Summary grid -->
  ${hasMissingRates ? `<p role="alert">Missing exchange rates for ${escHtml(missingRates.join(', '))}. Net worth, liquidity, goals and holdings totals are withheld until these rates are set in the snapshot.</p>` : `
  <div style="display:flex;gap:16px;margin-bottom:24px;flex-wrap:wrap;">
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px 20px;flex:1;min-width:140px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px;">Net Worth</div>
      <div style="font-size:22px;font-weight:700;color:${nwColor};">${fmtSummary(netWorth, baseCurrency, locale)}</div>
    </div>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;flex:1;min-width:140px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px;">Total Assets</div>
      <div style="font-size:22px;font-weight:700;color:#16a34a;">${fmtSummary(totalAssets, baseCurrency, locale)}</div>
    </div>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;flex:1;min-width:140px;">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px;">Total Liabilities</div>
      <div style="font-size:22px;font-weight:700;color:#dc2626;">${fmtSummary(totalLiabilities, baseCurrency, locale)}</div>
    </div>
  </div>

  `}
  ${options && !hasMissingRates ? planningSections(snapshot, baseCurrency, locale, options) : ''}
  ${cashFlowHtml}

  ${hasGoalExcludedHoldings ? `<p class="report-note report-legend"><span class="report-diamond" aria-hidden="true">◆</span> <strong>Net worth only:</strong> counts toward net worth, but not toward goals or FIRE.</p>` : ''}
  ${detail && !hasMissingRates && assetCats.length > 0 ? `<h2>Assets</h2>${buildCategoryRows(assetCats, rowsCtx)}` : ''}
  ${detail && !hasMissingRates && liabilityCats.length > 0 ? `<h2>Liabilities</h2>${buildCategoryRows(liabilityCats, rowsCtx)}` : ''}

  ${detail ? exchangeRatesHtml : (usedForeignCurrencies.length ? `<p class="report-note">Snapshot exchange rates: ${snapshot.ratesLastUpdated ? escHtml(snapshot.ratesLastUpdated.slice(0, 10)) : 'update date not recorded'}.</p>` : '')}
  ${notesHtml}

  <!-- Footer -->
  <div class="report-footer" style="margin-top:32px;padding-top:10px;border-top:1px solid #e5e7eb;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
    <span style="font-size:11px;color:#9ca3af;">WealthPulse &middot; ${escHtml(label)} &middot; ${options ? 'Totals in' : 'All values in'} ${escHtml(baseCurrency)}</span>
    <a href="https://r2dsolutions.com" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;gap:6px;text-decoration:none;opacity:0.6;">
      <span style="font-size:11px;color:#6b7280;font-weight:500;">R2DSolutions</span>
    </a>
  </div>
</body>
</html>`;

}

export function printSnapshotReport(snapshot: Snapshot, baseCurrency: string, numberFormat?: UserPreferences['numberFormat'], options?: ReportOptions): boolean {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return false;
  win.opener = null;
  win.document.write(buildSnapshotReport(snapshot, baseCurrency, numberFormat, options));
  win.document.close();
  win.focus();
  if (options) {
    win.document.getElementById('print-report')?.addEventListener('click', () => win.print());
  } else {
    win.print();
  }
  return true;
}

/** Escape HTML special characters to prevent injection. */
function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
