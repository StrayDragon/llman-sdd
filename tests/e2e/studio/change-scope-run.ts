#!/usr/bin/env bun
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

    await page.goto(`${hub.url}/p/${encodeURIComponent(hub.activeWsKey!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('[aria-label="变更作用域切换器"]', { timeout: 10000 });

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
      containerBorderStyle === 'solid',
      `expected solid group container border, got "${containerBorderStyle}"`,
    );

    const topSlots1 = await countVisibleTopSlots(page);
    assert(topSlots1 <= 1, `expected <= 1 top-center slot in changed view, got ${topSlots1}`);

    const readLegendCounts = () =>
      page.evaluate(() => {
        const read = (k: string) =>
          document.querySelector(`[data-legend-count="${k}"]`)?.textContent?.trim() ?? '';
        return {
          machine: read('machine'),
          flow: read('flow'),
          decision: read('decision'),
          doc: read('doc'),
          mode:
            document
              .querySelector('[data-testid="macro-legend-bar"]')
              ?.getAttribute('data-legend-mode') ?? '',
        };
      });

    const changedLegend = await readLegendCounts();
    assert(
      changedLegend.flow === '1' &&
        changedLegend.machine === '1' &&
        changedLegend.decision === '0' &&
        changedLegend.doc === '1',
      `expected scoped legend counts (flow=1,machine=1,decision=0,doc=1) in changed view, got ${JSON.stringify(changedLegend)}`,
    );

    await page.getByRole('button', { name: /\+ 关联规格/u }).click();
    await page.waitForSelector('button:has-text("已含关联规格")', { timeout: 5000 });
    await page.waitForSelector('.react-flow__node[data-id="inventory-service"]', { timeout: 5000 });
    await page.waitForTimeout(350);

    const relatedLegend = await readLegendCounts();
    assert(
      relatedLegend.flow === '1' &&
        relatedLegend.machine === '1' &&
        relatedLegend.decision === '0' &&
        relatedLegend.doc === '2',
      `expected scoped legend counts with related spec (flow=1,machine=1,decision=0,doc=2), got ${JSON.stringify(relatedLegend)}`,
    );

    const checkMacroEdgeAnchors = () =>
      page.evaluate(() => {
        const container = document.querySelector('.react-flow__node[data-id="order-checkout"]');
        const inv = document.querySelector('.react-flow__node[data-id="inventory-service"]');
        const edgePath = document.querySelector(
          '.react-flow__edge:not([data-id^="subref:"]) path.react-flow__edge-path',
        ) as SVGPathElement | null;
        if (!container || !inv || !edgePath) return { ok: false, reason: 'missing element' };
        const cBox = container.getBoundingClientRect();
        const iBox = inv.getBoundingClientRect();
        const total = edgePath.getTotalLength();
        if (!(total > 5)) return { ok: false, reason: `short path ${total}` };
        const p0 = edgePath.getPointAtLength(0);
        const p1 = edgePath.getPointAtLength(total);
        const ctm = edgePath.getScreenCTM();
        if (!ctm) return { ok: false, reason: 'missing screen CTM' };
        const toScreen = (pt: DOMPoint) => ({
          x: pt.x * ctm.a + pt.y * ctm.c + ctm.e,
          y: pt.x * ctm.b + pt.y * ctm.d + ctm.f,
        });
        const distToBox = (s: { x: number; y: number }, r: DOMRect) => {
          const dx = Math.max(r.left - s.x, 0, s.x - r.right);
          const dy = Math.max(r.top - s.y, 0, s.y - r.bottom);
          return Math.hypot(dx, dy);
        };
        const s0 = toScreen(p0);
        const s1 = toScreen(p1);
        const d0 = Math.min(distToBox(s0, cBox), distToBox(s0, iBox));
        const d1 = Math.min(distToBox(s1, cBox), distToBox(s1, iBox));
        return { ok: d0 <= 18 && d1 <= 18, d0, d1 };
      });
    const macroEdgeAnchorCheck = await checkMacroEdgeAnchors();
    assert(
      macroEdgeAnchorCheck.ok,
      `macro edge endpoints detached from expanded container/card: ${JSON.stringify(macroEdgeAnchorCheck)}`,
    );

    const containerBox = await page
      .locator('.react-flow__node[data-id="order-checkout"]')
      .boundingBox();
    assert(containerBox !== null, 'missing expanded container boundingBox before drag');
    if (containerBox) {
      await page.mouse.move(containerBox.x + 80, containerBox.y + 18);
      await page.mouse.down();
      await page.mouse.move(containerBox.x + 140, containerBox.y + 90, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(350);
      const afterDragCheck = await checkMacroEdgeAnchors();
      assert(
        afterDragCheck.ok,
        `macro edge endpoints detached after dragging expanded container: ${JSON.stringify(afterDragCheck)}`,
      );
    }

    await page.locator('[data-legend-kind="doc"]').click({ modifiers: ['Alt'] });
    await page.waitForTimeout(250);
    const soloLegend = await readLegendCounts();
    assert(soloLegend.mode === 'solo', `expected Alt+click solo mode, got ${soloLegend.mode}`);
    const soloHasCheckout = await page
      .locator('.react-flow__node[data-id="order-checkout"]')
      .count();
    const soloHasInv = await page.locator('.react-flow__node[data-id="inventory-service"]').count();
    const soloSubCards = await page.locator('.react-flow__node-subGraphCard').count();
    const soloDocFooter = await page
      .locator('.react-flow__node[data-id="order-checkout"] [data-testid="cap-group-doc-footer"]')
      .count();
    assert(
      soloHasCheckout === 1 && soloHasInv === 1 && soloSubCards === 1 && soloDocFooter === 0,
      `expected solo doc to penetrate expanded group (checkout=1,inv=1,subCards=1,docFooter=0), got checkout=${soloHasCheckout} inv=${soloHasInv} subCards=${soloSubCards} docFooter=${soloDocFooter}`,
    );

    await page.locator('[data-legend-kind="doc"]').click({ modifiers: ['Alt'] });
    await page.waitForTimeout(250);
    const restoredLegend = await readLegendCounts();
    assert(
      restoredLegend.mode === 'all',
      `expected second Alt+click to restore all mode, got ${restoredLegend.mode}`,
    );
    await page.waitForSelector('.react-flow__node[data-id="order-checkout"]', { timeout: 5000 });
    const restoredSubCards = await page.locator('.react-flow__node-subGraphCard').count();
    const restoredDocFooter = await page
      .locator('.react-flow__node[data-id="order-checkout"] [data-testid="cap-group-doc-footer"]')
      .count();
    assert(
      restoredSubCards === 2 && restoredDocFooter === 1,
      `expected restored all-mode group to show 2 graph leaves + 1 doc footer, got subCards=${restoredSubCards} docFooter=${restoredDocFooter}`,
    );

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

    await page.getByRole('button', { name: /全部规格/u }).click();
    await page.waitForSelector('.react-flow__node[data-id="billing-archive"]', { timeout: 5000 });
    const allLegend = await readLegendCounts();
    assert(
      allLegend.flow === '1' &&
        allLegend.machine === '1' &&
        allLegend.decision === '0' &&
        allLegend.doc === '3',
      `expected all-scope legend counts (flow=1,machine=1,decision=0,doc=3), got ${JSON.stringify(allLegend)}`,
    );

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
