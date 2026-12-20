import { test, expect } from '@playwright/test';
import { addLineItem, clearAppData, createFirstSnapshot, saveAndGoHome } from './helpers';

test('Dashboard and History open a printable report with opt-in private detail', async ({ page }, testInfo) => {
  await clearAppData(page);
  await createFirstSnapshot(page);
  await addLineItem(page, 'Private Account Example', '2500');
  await addLineItem(page, 'Private Reserved Account', '1500');
  const reserved = page.locator('.line-item-wrap').filter({ has: page.locator('input[aria-label="Item name"][value="Private Reserved Account"]') });
  await reserved.getByRole('radio', { name: 'Counted in net worth · excluded from goals' }).click();
  await expect(reserved.getByRole('radio', { name: 'Counted in net worth · excluded from goals' })).toBeChecked();
  await saveAndGoHome(page);

  await page.goto('/goals');
  await page.getByRole('button', { name: 'Create First Goal' }).click();
  await page.locator('#goal-name').fill('Private FIRE Example');
  await page.locator('#goal-expenses').fill('10000');
  await page.getByRole('button', { name: 'Save Goal' }).click();
  await expect(page.locator('.fire-dashboard')).toBeVisible();
  await page.getByRole('button', { name: 'Add Goal' }).click();
  await page.locator('#goal-type').selectOption('net_worth_target');
  await page.locator('#goal-name').fill('Private Life Goal');
  await page.locator('#goal-amount').fill('5000');
  await page.getByRole('button', { name: 'Save Goal' }).click();
  await expect(page.getByRole('heading', { name: 'Private Life Goal', exact: true })).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Print Report' }).click();
  const options = page.getByRole('dialog', { name: 'Print WealthPulse report' });
  await expect(options.getByRole('radio', { name: /Shareable summary/ })).toBeChecked();
  const [share] = await Promise.all([page.waitForEvent('popup'), options.getByRole('button', { name: 'Open preview' }).click()]);
  await expect(share.getByRole('heading', { name: 'Liquidity' })).toBeVisible();
  await expect(share.getByRole('heading', { name: 'Life goals' })).toBeVisible();
  await expect(share.getByText('Private Life Goal')).toHaveCount(0);
  await expect(share.getByText('50.0%', { exact: true })).toBeVisible();
  await expect(share.getByRole('heading', { name: 'Financial independence (FIRE)' })).toBeVisible();
  await expect(share.getByText('Private Account Example')).toHaveCount(0);
  await expect(share.getByText('Private Reserved Account')).toHaveCount(0);
  await expect(share.locator('.goal-exclusion')).toHaveCount(0);
  await expect(share.getByText('Private FIRE Example')).toHaveCount(0);
  // Test the actual Print button without opening the OS print dialog.
  await share.evaluate(() => { window.print = () => { document.body.dataset.printInvoked = 'true'; }; });
  await share.getByRole('button', { name: 'Print / Save as PDF' }).click();
  await expect(share.locator('body')).toHaveAttribute('data-print-invoked', 'true');
  await share.pdf({ path: testInfo.outputPath('shareable-sample.pdf'), preferCSSPageSize: true });
  await share.close();

  await page.goto('/history');
  await page.getByRole('button', { name: /^Print report for /i }).click();
  await options.getByRole('radio', { name: /Detailed report/ }).check();
  await options.getByRole('checkbox', { name: /Show goal and milestone names/ }).check();
  const [detail] = await Promise.all([page.waitForEvent('popup'), options.getByRole('button', { name: 'Open preview' }).click()]);
  await expect(detail.getByText('Private Account Example')).toBeVisible();
  await expect(detail.locator('tr').filter({ hasText: 'Private Reserved Account' }).getByRole('img', { name: 'Net worth only' })).toHaveText('◆');
  await expect(detail.locator('.report-legend')).toContainText('but not toward goals or FIRE');
  await expect(detail.getByText('Private FIRE Example')).toBeVisible();
  await expect(detail.getByText('Private Life Goal')).toBeVisible();
});
