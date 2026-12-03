#!/usr/bin/env bun
// Playwright scene: change-scoped spec view ("本次变更" / "+ 关联规格" / "全部规格"),
// dashed composite container border, and modified @flow 1:1 branch-base overlay compare (studio-hub r199 / studio-workbench r200).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium, type Browser, type Page } from 'playwright-core';

import {
  startStudioHub,
  type RunningStudioHub,
} from '../../../apps/cli/src/studio-server/server.ts';

const BASE_CHECKOUT = `# language: zh-CN
# purpose: 结账复合能力

功能: order-checkout

  @req:r1
  规则: 订单基础校验
    前置依赖 @req:r10 库存预占校验。

  @req:r2
  规则: 订单结账主流程
    下单后经风控进入支付。

    @flow
    场景大纲: 结账主流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 提交订单 | 放行 | 支付处理 |
        | 支付处理 | 成功 | [结束:已完成] |

  @req:r3
  规则: 支付状态机
    支付流转。

    @state
    场景大纲: 支付单状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待支付 | 扣款 | 已支付 |
`;

const UPDATED_CHECKOUT = `# language: zh-CN
# purpose: 结账复合能力

功能: order-checkout

  @req:r1
  规则: 订单基础校验
    前置依赖 @req:r10 库存预占校验。

  @req:r2
  规则: 订单结账主流程
    下单后经风控进入支付，前置依赖 @req:r10 库存预占，新增人工复核与退款补偿分支。

    @flow
    场景大纲: 结账主流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 提交订单 | 放行 | 支付处理 |
        | 提交订单 | 需复核 | 人工复核 |
        | 人工复核 | 通过 | 支付处理 |
        | 支付处理 | 成功 | [结束:已完成] |

  @req:r3
  规则: 支付状态机
    支付流转。

    @state
    场景大纲: 支付单状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待支付 | 扣款 | 已支付 |
`;

const INVENTORY_SPEC = `# language: zh-CN
# purpose: 库存关联能力

功能: inventory-service

  @req:r10
  规则: 库存预占
    结账前预占库存。
`;

const BILLING_SPEC = `# language: zh-CN
# purpose: 无关归档能力

功能: billing-archive

  @req:r20
  规则: 账单冷归档
    每月归档历史账单。
`;

function git(cwd: string, args: string[]): void {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'E2E',
      GIT_AUTHOR_EMAIL: 'e2e@example.com',
      GIT_COMMITTER_NAME: 'E2E',
      GIT_COMMITTER_EMAIL: 'e2e@example.com',
    },
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`);
  }
}

function assert(cond: unknown, message: string): void {
  if (!cond) throw new Error(`[qa-studio-e2e change-scope] ${message}`);
}

async function countVisibleTopSlots(page: Page): Promise<number> {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[data-top-slot]'));
    return els.filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0;
    }).length;
  });
}

async function run(): Promise<void> {
  const repoDir = mkdtempSync(join(tmpdir(), 'llman-sdd-e2e-scope-'));
  let hub: RunningStudioHub | null = null;
  let browser: Browser | null = null;

  try {
    git(repoDir, ['init', '-b', 'main']);
    mkdirSync(join(repoDir, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(join(repoDir, 'llmanspec', 'config.yaml'), 'version: "1"\nlocale: zh-Hans\n');
    writeFileSync(join(repoDir, 'llmanspec', 'specs', 'order-checkout.feature'), BASE_CHECKOUT);
    writeFileSync(join(repoDir, 'llmanspec', 'specs', 'inventory-service.feature'), INVENTORY_SPEC);
    writeFileSync(join(repoDir, 'llmanspec', 'specs', 'billing-archive.feature'), BILLING_SPEC);
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'init']);

    git(repoDir, ['checkout', '-b', 'sdd/checkout-flow-update']);
    writeFileSync(join(repoDir, 'llmanspec', 'specs', 'order-checkout.feature'), UPDATED_CHECKOUT);
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'feat: update checkout flow']);

    hub = await startStudioHub({
      initialDirectory: repoDir,
      port: 0,
      writeHubFile: false,
    });

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(hub.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[aria-label="变更作用域切换器"]', { timeout: 10000 });

    // 1) Default changed-only view: only order-checkout visible & auto-expanded L1 container with dashed border
    const initialNodes = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.react-flow__node')).map((n) => ({
        id: n.getAttribute('data-id') ?? '',
        text: n.textContent ?? '',
      })),
    );
    assert(
      initialNodes.some((n) => n.id === 'order-checkout'),
      'order-checkout should be visible in changed view',
    );
    assert(
      !initialNodes.some((n) => n.id === 'inventory-service'),
      'inventory-service should be hidden before enabling + 关联规格',
    );
    assert(
      !initialNodes.some((n) => n.id === 'billing-archive'),
      'billing-archive should be hidden in changed view',
    );

    const containerBorderStyle = await page.evaluate(() => {
      const container = document.querySelector('.react-flow__node[data-id="order-checkout"] > div');
      return container ? window.getComputedStyle(container).borderStyle : '';
    });
    assert(
      containerBorderStyle === 'dashed',
      `expected dashed composite container border, got "${containerBorderStyle}"`,
    );

    const topSlots1 = await countVisibleTopSlots(page);
    assert(topSlots1 <= 1, `expected <= 1 top-center slot in changed view, got ${topSlots1}`);

    // 2) Toggle "+ 关联规格 (1)" -> shows inventory-service with "关联" badge, keeps billing-archive hidden
    await page.getByRole('button', { name: /\+ 关联规格/u }).click();
    await page.waitForSelector('button:has-text("已含关联规格")', { timeout: 5000 });
    await page.waitForSelector('.react-flow__node[data-id="inventory-service"]', { timeout: 5000 });

    const relatedNodes = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.react-flow__node')).map((n) => ({
        id: n.getAttribute('data-id') ?? '',
        text: n.textContent ?? '',
      })),
    );
    const invNode = relatedNodes.find((n) => n.id === 'inventory-service');
    assert(invNode && invNode.text.includes('关联'), 'inventory-service should carry 关联 badge');
    assert(
      !relatedNodes.some((n) => n.id === 'billing-archive'),
      'billing-archive should remain hidden when only 1-hop related specs are enabled',
    );

    // 3) Switch to "全部规格" -> all 3 specs visible
    await page.getByRole('button', { name: /全部规格/u }).click();
    await page.waitForSelector('.react-flow__node[data-id="billing-archive"]', { timeout: 5000 });

    // 4) Enter modified @flow canvas and trigger 1:1 branch-base red-green overlay compare
    await page.getByRole('button', { name: /本次变更/u }).click();
    await page.waitForSelector('.react-flow__node:has-text("订单结账主流程")', { timeout: 5000 });
    await page.locator('.react-flow__node:has-text("订单结账主流程")').first().click();

    await page.waitForSelector('button:has-text("对比 vs main")', { timeout: 10000 });
    await page.getByRole('button', { name: '对比 vs main' }).click();
    await page.waitForSelector('[data-top-slot]:has-text("分支对比 · 相对 main")', {
      timeout: 5000,
    });

    const topSlotsCompare = await countVisibleTopSlots(page);
    assert(
      topSlotsCompare <= 1,
      `expected <= 1 top-center slot during branch compare, got ${topSlotsCompare}`,
    );

    await page.getByRole('button', { name: '退出对比' }).click();
    assert(pageErrors.length === 0, `unexpected page errors: ${pageErrors.join('; ')}`);

    console.log(
      '[pass] qa-studio-e2e change-scope (changed/related/all + dashed container + 1:1 branch overlay compare)',
    );
  } finally {
    if (browser) await browser.close();
    if (hub) hub.close();
    rmSync(repoDir, { recursive: true, force: true });
  }
}

await run();
