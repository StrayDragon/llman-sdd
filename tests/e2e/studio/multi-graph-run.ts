#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, type Browser, type Page } from 'playwright-core';

import {
  startStudioHub,
  type RunningStudioHub,
} from '../../../apps/cli/src/studio-server/server.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DIST_DIR = join(REPO_ROOT, 'apps', 'studio', 'dist');

const COMPOSITE_FEATURE = `# language: zh-CN
# purpose: E2E composite multi-graph fixture

功能: order-checkout

  @req:r1
  规则: 订单基础校验
    金额必须大于零。

    场景: 金额非法拒绝
      假如 金额为 0 的订单
      当 提交订单
      那么 拒绝建单

  @req:r2
  规则: 订单结账主流程
    下单后经风控进入支付或退款。

    @flow
    场景大纲: 结账主流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 提交订单 | 放行 | 支付处理 |
        | 支付处理 | 退款 | 退款补偿 |

    @nodes
    场景大纲: 主流程节点
      例子:
        | 节点 | 引用 |
        | 支付处理 | @req:r3 |
        | 退款补偿 | @req:r4 |

  @req:r3
  规则: 支付状态机
    支付流转。

    @state
    场景大纲: 支付单状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待支付 | 扣款 | 已支付 |

  @req:r4
  规则: 退款补偿子流程
    退款流转。

    @flow
    场景大纲: 退款补偿流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 发起退款 | 成功 | [结束:已退款] |

  @req:r5
  规则: 风控放行决策表
    风控矩阵。

    @decision_table
    场景大纲: 风控判定矩阵
      例子:
        | 信用等级 | 金额 | 判定结果 |
        | 高 | 低 | 自动放行 |
        | 低 | 高 | 拦截拒绝 |

  @req:r6
  规则: 账单导出格式
    导出 UTF-8 CSV。
`;

const SINGLE_MACHINE_FEATURE = `# language: zh-CN
# purpose: E2E single state machine fixture

功能: inventory-service

  @req:r10
  规则: 库存预占与释放状态机
    库存预占流转。

    @state
    场景大纲: 库存预占状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 可售 | 锁定库存 | 已预占 |
        | 已预占 | 超时释放 | 可售 |
`;

const GROUP_SIBLING_FEATURE = `# language: zh-CN
# purpose: E2E sibling capability so order-* forms a domainGroup

功能: order-notify

  @req:r11
  规则: 订单状态通知
    订单完成后参考 @req:r10 推送库存与状态通知。
`;

function git(cwd: string, args: string[]): void {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
}

function makeFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-e2e-multi-graph-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'locale: zh-Hans\n');
  writeFileSync(join(dir, 'llmanspec', 'specs', 'order-checkout.feature'), COMPOSITE_FEATURE);
  writeFileSync(join(dir, 'llmanspec', 'specs', 'order-notify.feature'), GROUP_SIBLING_FEATURE);
  writeFileSync(
    join(dir, 'llmanspec', 'specs', 'inventory-service.feature'),
    SINGLE_MACHINE_FEATURE,
  );
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.name=e2e', '-c', 'user.email=e2e@local', 'commit', '-qm', 'fixture']);
  return dir;
}

async function settle(page: Page, ms = 600): Promise<void> {
  await page.waitForTimeout(ms);
}

async function main(): Promise<number> {
  const dir = makeFixture();
  let browser: Browser | null = null;
  let hub: RunningStudioHub | null = null;
  const failures: string[] = [];
  try {
    try {
      browser = await chromium.launch({ headless: true });
    } catch (err) {
      console.error(
        `[qa-studio-e2e multi-graph] Chromium missing: ${(err as Error).message.split('\n')[0]}`,
      );
      return 2;
    }

    hub = await startStudioHub({
      initialDirectory: dir,
      port: 0,
      writeHubFile: false,
      studioDistDir: DIST_DIR,
    });

    const wsUrl = `${hub.url}/p/${encodeURIComponent(hub.activeWsKey!)}`;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await page.goto(wsUrl);
    await page.waitForSelector('.react-flow__node-specCard', { timeout: 20_000 });
    await settle(page, 800);

    const compositeCard = page.locator('.react-flow__node-specCard', { hasText: 'order-checkout' });
    const expandBtn = compositeCard.locator('button', { hasText: '展开 (5)' });
    if ((await expandBtn.count()) !== 1) {
      failures.push(`expected 1 expand button '展开 (5)', got ${String(await expandBtn.count())}`);
    } else {
      await compositeCard.hover();
      await expandBtn.click();
      await settle(page, 600);
    }

    const domainGroup = page.locator('.react-flow__node-domainGroup').first();
    const container = page.locator('.react-flow__node-capabilityContainer').first();
    const subCards = page.locator('.react-flow__node-subGraphCard');
    if ((await domainGroup.count()) !== 1) {
      failures.push('expected 1 domainGroup wrapping order-* capabilities');
    }
    if ((await container.count()) !== 1) {
      failures.push('expanded capabilityContainer not found');
    }
    if ((await subCards.count()) !== 4) {
      failures.push(
        `expected 4 graph subGraphCard nodes (doc folded to footer), got ${String(await subCards.count())}`,
      );
    }
    const docFooterCount = await container.locator('[data-testid="cap-group-doc-footer"]').count();
    if (docFooterCount !== 1) {
      failures.push(
        `expected 1 companion doc footer pill inside expanded group, got ${String(docFooterCount)}`,
      );
    }

    const redundantCollapseBtn = await container.locator('button', { hasText: '收起' }).count();
    const redundantDocBtn = await container.locator('button', { hasText: '全文' }).count();
    if (redundantCollapseBtn !== 0 || redundantDocBtn !== 0) {
      failures.push(
        `expanded group header should not have redundant 收起/全文 buttons when doc footer exists (got 收起=${redundantCollapseBtn}, 全文=${redundantDocBtn})`,
      );
    }

    const notifyCardText = await page
      .locator('.react-flow__node-specCard', { hasText: 'order-notify' })
      .innerText();
    if (/#doc|#group|#machine/u.test(notifyCardText)) {
      failures.push(`collapsed card should omit #doc/#group fallback tag, got: ${notifyCardText}`);
    }

    const assertPopoverInViewport = async (
      phase: string,
      target: ReturnType<typeof page.locator>,
      label: string,
      anchorBox?: { x: number; y: number; width: number; height: number } | null,
    ): Promise<void> => {
      const box = await target.boundingBox();
      const vp = page.viewportSize();
      if (!box || !vp) {
        failures.push(`${phase}: missing ${label} boundingBox or viewport`);
        return;
      }
      if (
        box.x < 0 ||
        box.y < 0 ||
        box.x + box.width > vp.width ||
        box.y + box.height > vp.height
      ) {
        failures.push(
          `${phase}: ${label} clipped outside viewport: box=(${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)}x${Math.round(box.height)}) viewport=(${vp.width}x${vp.height})`,
        );
      }
      if (anchorBox) {
        const dx = Math.max(
          0,
          box.x - (anchorBox.x + anchorBox.width),
          anchorBox.x - (box.x + box.width),
        );
        const dy = Math.max(
          0,
          box.y - (anchorBox.y + anchorBox.height),
          anchorBox.y - (box.y + box.height),
        );
        if (dx > 48 || dy > 48) {
          failures.push(
            `${phase}: ${label} detached from anchor: dx=${Math.round(dx)} dy=${Math.round(dy)}`,
          );
        }
      }
    };

    const activeFocusLabel = async (): Promise<string> =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return '';
        return el.getAttribute('aria-label')?.trim() || (el.textContent ?? '').trim();
      });

    const canvasBtn = page.locator('button', { hasText: '画布' }).first();
    const macroCanvasBtnBox = await canvasBtn.boundingBox();
    await canvasBtn.click();
    await settle(page, 250);
    const popover = page.locator('[data-testid="canvas-settings-popover"]');
    if ((await popover.count()) !== 1) {
      failures.push('canvas-settings-popover did not open');
    } else {
      await assertPopoverInViewport(
        'macro-view',
        popover,
        'canvas-settings-popover',
        macroCanvasBtnBox,
      );
      const restMacroLabels = await page.locator('.studio-edge-label').count();
      if (restMacroLabels !== 0) {
        failures.push(
          `expected 0 visible macro edge labels at rest in hover mode, got ${restMacroLabels}`,
        );
      }
      await popover.locator('[data-testid="layout-macro-edge-always"]').click();
      await settle(page, 250);
      const alwaysMacroLabels = await page.locator('.studio-edge-label').count();
      if (alwaysMacroLabels < 1) {
        failures.push(`expected >=1 macro edge label in always mode, got ${alwaysMacroLabels}`);
      }
      await popover.locator('[data-testid="layout-macro-edge-hidden"]').click();
      await settle(page, 250);
      const hiddenMacroEdges = await page
        .locator('.react-flow__edge:not([data-id^="subref:"])')
        .count();
      if (hiddenMacroEdges !== 0) {
        failures.push(`expected 0 macro edges in hidden mode, got ${hiddenMacroEdges}`);
      }
      await popover.locator('[data-testid="layout-macro-edge-hover"]').click();
      await popover.locator('[data-testid="layout-macro-cols-3"]').click();
      await popover.locator('[data-testid="layout-macro-domain-single"]').click();
      await settle(page, 250);
      await canvasBtn.click();
      await settle(page, 200);
    }

    const assertContainedInGroup = async (phase: string): Promise<void> => {
      const gBox = await domainGroup.boundingBox();
      const cBox = await container.boundingBox();
      if (!gBox || !cBox) {
        failures.push(`${phase}: missing domainGroup or capabilityContainer boundingBox`);
        return;
      }
      const tol = 2;
      if (
        cBox.x < gBox.x - tol ||
        cBox.y < gBox.y - tol ||
        cBox.x + cBox.width > gBox.x + gBox.width + tol ||
        cBox.y + cBox.height > gBox.y + gBox.height + tol
      ) {
        failures.push(
          `${phase}: expanded capabilityContainer escaped domainGroup: container=(${Math.round(cBox.x)},${Math.round(cBox.y)},${Math.round(cBox.width)}x${Math.round(cBox.height)}) group=(${Math.round(gBox.x)},${Math.round(gBox.y)},${Math.round(gBox.width)}x${Math.round(gBox.height)})`,
        );
      }
    };
    await assertContainedInGroup('after-expand');

    const internalEdgeCount = await page.locator('.react-flow__edge[data-id^="subref:"]').count();
    if (internalEdgeCount !== 2) {
      failures.push(`expected 2 internal subref edges, got ${String(internalEdgeCount)}`);
    }

    const bgAlpha = await container.evaluate((el) => {
      const inner = el.firstElementChild as HTMLElement | null;
      const bg = inner ? getComputedStyle(inner).backgroundColor : '';
      const m = bg.match(/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*([0-9.]+)\s*\)/u);
      return m ? Number(m[1]) : 1;
    });
    if (!(bgAlpha < 0.2)) {
      failures.push(`capabilityContainer body should be translucent (alpha<0.2), got ${bgAlpha}`);
    }

    const beforeParent = await container.boundingBox();
    const beforeChild = await subCards.first().boundingBox();
    if (!beforeParent || !beforeChild) {
      failures.push('missing boundingBox before drag');
    } else {
      const startX = beforeParent.x + 80;
      const startY = beforeParent.y + 18;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 120, startY + 70, { steps: 10 });
      await page.mouse.up();
      await settle(page, 400);

      const afterParent = await container.boundingBox();
      const afterChild = await subCards.first().boundingBox();
      if (!afterParent || !afterChild) {
        failures.push('missing boundingBox after drag');
      } else {
        const dParentX = afterParent.x - beforeParent.x;
        const dParentY = afterParent.y - beforeParent.y;
        const dChildX = afterChild.x - beforeChild.x;
        const dChildY = afterChild.y - beforeChild.y;
        if (Math.abs(dParentX) < 30 || Math.abs(dParentY) < 20) {
          failures.push(`container did not move as expected: dx=${dParentX}, dy=${dParentY}`);
        }
        if (Math.abs(dChildX - dParentX) > 3 || Math.abs(dChildY - dParentY) > 3) {
          failures.push(
            `child did not follow parent drag: parent=(${dParentX},${dParentY}) child=(${dChildX},${dChildY})`,
          );
        }
        await assertContainedInGroup('after-drag');
      }
    }

    const invCard = page.locator('.react-flow__node-specCard', { hasText: 'inventory-service' });
    const invOpenBtn = invCard.locator('button', { hasText: '进入 Tab' });
    await invCard.hover();
    await invOpenBtn.click();
    await settle(page, 500);

    const machineCanvasBtn = page.locator('button', { hasText: '画布' }).first();
    const machineCanvasBtnBox = await machineCanvasBtn.boundingBox();
    await machineCanvasBtn.click();
    await settle(page, 250);
    const mPopover = page.locator('[data-testid="canvas-settings-popover"]');
    await assertPopoverInViewport(
      'machine-view',
      mPopover,
      'canvas-settings-popover',
      machineCanvasBtnBox,
    );
    if ((await mPopover.locator('[data-testid="layout-machine-dir-TB"]').count()) !== 1) {
      failures.push('machine-view layout-machine-dir-TB control missing in canvas settings');
    } else {
      await mPopover.locator('[data-testid="layout-machine-dir-TB"]').click();
      await mPopover.locator('[data-testid="layout-machine-wrap-4"]').click();
      await settle(page, 350);
      const stateNodes = page.locator('.react-flow__node-stateNode');
      if ((await stateNodes.count()) >= 2) {
        const b0 = await stateNodes.nth(0).boundingBox();
        const b1 = await stateNodes.nth(1).boundingBox();
        if (b0 && b1 && Math.abs(b1.y - b0.y) <= Math.abs(b1.x - b0.x)) {
          failures.push(
            `expected TB layout to stack states vertically, got s0=(${Math.round(b0.x)},${Math.round(b0.y)}) s1=(${Math.round(b1.x)},${Math.round(b1.y)})`,
          );
        }
      }
      await page.locator('button', { hasText: '画布' }).first().click();
      await settle(page, 200);
    }

    const portalPill = page.locator('button[data-portal-id]').first();
    if ((await portalPill.count()) === 1) {
      const pillBox = await portalPill.boundingBox();
      await portalPill.click();
      await settle(page, 250);
      const portalPop = page.locator('[data-testid="portal-evidence-popover"]');
      if ((await portalPop.count()) !== 1) {
        failures.push('portal-evidence-popover did not open on portal pill click');
      } else {
        await assertPopoverInViewport(
          'machine-view-portal',
          portalPop,
          'portal-evidence-popover',
          pillBox,
        );
        await portalPill.click();
        await settle(page, 200);
        if ((await portalPop.count()) !== 0) {
          failures.push('portal-evidence-popover reopened instead of toggling closed on re-click');
        }
      }
    }

    const firstStateNode = page.locator('.react-flow__node-stateNode').first();
    if ((await firstStateNode.count()) === 1) {
      await firstStateNode.dblclick();
      const inlineInput = page.locator('.inline-canvas-editor input');
      if ((await inlineInput.count()) === 1) {
        await inlineInput.fill('库存已校验');
        await inlineInput.press('Enter');
        await settle(page, 350);

        const wlTrigger = page.locator('button').filter({ hasText: '世界线' }).last();
        if ((await wlTrigger.count()) === 1) {
          await wlTrigger.click();
          await settle(page, 300);
          const wlDrawer = page.locator('aside[aria-label="世界线抽屉"]');
          const compareBtn = wlDrawer.locator('button', { hasText: '与当前对比' }).first();
          if ((await compareBtn.count()) === 1) {
            await compareBtn.click();
            await settle(page, 200);
            if ((await wlDrawer.getByText('对比基准').count()) === 0) {
              failures.push('worldline compare did not mark the baseline entry');
            }
          } else {
            failures.push('worldline drawer missing 与当前对比 button after state edit');
          }
          const switchBtn = wlDrawer.locator('button', { hasText: '切到此节点' }).first();
          if ((await switchBtn.count()) !== 1) {
            failures.push('worldline drawer missing 切到此节点 button after state edit');
          } else {
            const switchBtnBox = await switchBtn.boundingBox();
            const stateNodeCountBeforeDialog = await page
              .locator('.react-flow__node-stateNode')
              .count();
            await switchBtn.click();
            await settle(page, 250);
            const confirmDialog = page.locator('[role="dialog"][aria-label="切换世界线节点确认"]');
            if ((await confirmDialog.count()) !== 1) {
              failures.push('worldline confirmation popover did not open');
            } else {
              await assertPopoverInViewport(
                'worldline-confirm',
                confirmDialog,
                'worldline-confirm-popover',
                switchBtnBox,
              );
              const confirmText = await confirmDialog.innerText();
              if (/\b(BASE|LOCAL|REMOTE|baseHash|409|SSE)\b/u.test(confirmText)) {
                failures.push(
                  `worldline confirmation popover leaked internal token: ${confirmText}`,
                );
              }

              const confirmInitialFocus = await activeFocusLabel();
              if (confirmInitialFocus !== '确认切换') {
                failures.push(
                  `worldline confirmation initial focus expected 确认切换, got ${confirmInitialFocus}`,
                );
              }
              await page.keyboard.press('Tab');
              const confirmTabFocus = await activeFocusLabel();
              if (confirmTabFocus !== '取消切换') {
                failures.push(
                  `worldline confirmation Tab did not stay inside dialog, focus=${confirmTabFocus}`,
                );
              }
              await page.keyboard.press('Shift+Tab');
              const confirmShiftTabFocus = await activeFocusLabel();
              if (confirmShiftTabFocus !== '确认切换') {
                failures.push(
                  `worldline confirmation Shift+Tab did not wrap back to 确认切换, focus=${confirmShiftTabFocus}`,
                );
              }
              await confirmDialog.getByText('切换世界线节点', { exact: true }).first().click();
              await settle(page, 100);
              const containerFocusInside = await confirmDialog.evaluate((el) =>
                el.contains(document.activeElement),
              );
              if (!containerFocusInside) {
                failures.push(
                  'clicking worldline confirmation body did not keep focus inside dialog',
                );
              }
              await page.keyboard.press('Shift+Tab');
              const containerShiftTabFocus = await activeFocusLabel();
              if (containerShiftTabFocus !== '确认切换') {
                failures.push(
                  `worldline confirmation Shift+Tab from container did not wrap to 确认切换, focus=${containerShiftTabFocus}`,
                );
              }
              const stateNodeCountDuringDialog = await page
                .locator('.react-flow__node-stateNode')
                .count();
              if (stateNodeCountDuringDialog !== stateNodeCountBeforeDialog) {
                failures.push(
                  `Tab inside worldline confirmation leaked to canvas shortcut: nodes ${stateNodeCountBeforeDialog} -> ${stateNodeCountDuringDialog}`,
                );
              }

              await page.keyboard.press('Escape');
              await settle(page, 200);
              if ((await confirmDialog.count()) !== 0) {
                failures.push('worldline confirmation popover did not close on Escape');
              }
              if (!(await switchBtn.evaluate((el) => el === document.activeElement))) {
                const activeDesc = await page.evaluate(() => {
                  const el = document.activeElement as HTMLElement | null;
                  if (!el) return 'none';
                  return `${el.tagName}:${el.getAttribute('aria-label') ?? ''}:${(el.textContent ?? '').trim().slice(0, 24)}`;
                });
                failures.push(
                  `worldline confirmation did not return focus to trigger on Escape, active=${activeDesc}`,
                );
              }
              if (
                (await page
                  .locator('.react-flow__node-stateNode', { hasText: '库存已校验' })
                  .count()) === 0
              ) {
                failures.push('Escape on worldline confirmation changed canvas head unexpectedly');
              }

              await switchBtn.click();
              await settle(page, 200);
              await confirmDialog.locator('button', { hasText: '取消' }).click();
              await settle(page, 200);
              if ((await confirmDialog.count()) !== 0) {
                failures.push('worldline confirmation popover did not close on 取消');
              }
              if (!(await switchBtn.evaluate((el) => el === document.activeElement))) {
                failures.push('worldline confirmation did not return focus to trigger on 取消');
              }

              await switchBtn.click();
              await settle(page, 200);
              await page.mouse.click(120, 200);
              await settle(page, 200);
              if ((await confirmDialog.count()) !== 0) {
                failures.push('worldline confirmation popover did not close on outside backdrop');
              }

              await switchBtn.click();
              await settle(page, 200);
              await confirmDialog.locator('button', { hasText: '确认切换' }).click();
              await settle(page, 300);
              if ((await confirmDialog.count()) !== 0) {
                failures.push('worldline confirmation popover did not close after 确认切换');
              }
              if ((await wlDrawer.getByText('对比基准').count()) !== 0) {
                failures.push('worldline confirmation did not clear compare state');
              }
              if (
                (await page
                  .locator('.react-flow__node-stateNode', { hasText: '库存已校验' })
                  .count()) !== 0
              ) {
                const nodeTexts = await page.locator('.react-flow__node-stateNode').allInnerTexts();
                const headText = await wlDrawer
                  .locator('div', { hasText: '画布当前' })
                  .first()
                  .innerText()
                  .catch(() => 'none');
                failures.push(
                  `worldline confirmation did not switch canvas head back to baseline, nodes=${JSON.stringify(nodeTexts)}, headCard=${JSON.stringify(headText)}`,
                );
              }
            }
          }
          await wlTrigger.click();
          await settle(page, 200);
        } else {
          failures.push('multi-graph worldline setup: 世界线 trigger button missing');
        }
      } else {
        failures.push('multi-graph worldline setup: inline state editor input missing');
      }
    } else {
      failures.push('multi-graph worldline setup: state node missing');
    }

    const switcher = page.locator('[aria-label="同 capability 视图切换器"]');
    if ((await switcher.count()) !== 1) {
      failures.push('L2 switcher missing on single-graph capability');
    } else {
      const docBtn = switcher.locator('button', { hasText: '文档规则' });
      if ((await docBtn.count()) !== 1) {
        failures.push('文档规则 button missing on single-graph capability switcher');
      } else {
        await docBtn.click();
        await settle(page, 500);
        const docBg = await docBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
        if (docBg === 'rgba(0, 0, 0, 0)' || docBg === 'transparent') {
          failures.push(`expected 文档规则 button highlighted after click, got bg=${docBg}`);
        }
        const docCanvasBtn = page.locator('button', { hasText: '画布' }).first();
        const docCanvasBtnBox = await docCanvasBtn.boundingBox();
        await docCanvasBtn.click();
        await settle(page, 250);
        await assertPopoverInViewport(
          'doc-view',
          page.locator('[data-testid="canvas-settings-popover"]'),
          'canvas-settings-popover',
          docCanvasBtnBox,
        );
        await page.mouse.click(400, 120);
        await settle(page, 200);
        if ((await page.locator('[data-testid="canvas-settings-popover"]').count()) !== 0) {
          failures.push('canvas-settings-popover did not close on outside pointerdown');
        }
      }
    }

    await page.setViewportSize({ width: 520, height: 640 });
    await settle(page, 250);
    const narrowCanvasBtn = page.locator('button', { hasText: '画布' }).first();
    const narrowCanvasBtnBox = await narrowCanvasBtn.boundingBox();
    await narrowCanvasBtn.click();
    await settle(page, 250);
    await assertPopoverInViewport(
      'narrow-520x640-canvas-settings',
      page.locator('[data-testid="canvas-settings-popover"]'),
      'canvas-settings-popover',
      narrowCanvasBtnBox,
    );
    await page.keyboard.press('Escape');
    await settle(page, 150);
    if ((await page.locator('[data-testid="canvas-settings-popover"]').count()) !== 0) {
      failures.push('narrow-520x640 canvas-settings-popover did not close on Escape');
    }

    const wsBtn = page.locator('button[title="切换工作区或 Git Worktree"]').first();
    if ((await wsBtn.count()) === 1) {
      const wsBtnBox = await wsBtn.boundingBox();
      await wsBtn.click();
      await settle(page, 250);
      const wsPop = page.locator('[data-testid="workspace-switcher-popover"]');
      await assertPopoverInViewport(
        'narrow-520x640-workspace-switcher',
        wsPop,
        'workspace-switcher-popover',
        wsBtnBox,
      );
      await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });
      await page.keyboard.press('?');
      await settle(page, 200);
      const shortcutModalZ = await page.evaluate(() => {
        const ws = document.querySelector<HTMLElement>(
          '[data-testid="workspace-switcher-popover"]',
        );
        const modalBackdrop = Array.from(
          document.querySelectorAll<HTMLElement>('div.fixed.inset-0'),
        ).find((el) => el.textContent?.includes('快捷键'));
        if (!ws || !modalBackdrop) return null;
        return {
          wsZ: Number(getComputedStyle(ws).zIndex || 0),
          modalZ: Number(getComputedStyle(modalBackdrop).zIndex || 0),
        };
      });
      if (!shortcutModalZ || !(shortcutModalZ.modalZ > shortcutModalZ.wsZ)) {
        failures.push(
          `expected modal zIndex > popover zIndex, got ${JSON.stringify(shortcutModalZ)}`,
        );
      }
      await page.keyboard.press('Escape');
      await settle(page, 150);
      if ((await wsPop.count()) !== 0) {
        failures.push('workspace-switcher-popover did not close on Escape');
      }
    }

    await page.setViewportSize({ width: 1280, height: 480 });
    await settle(page, 250);
    const shortCanvasBtn = page.locator('button', { hasText: '画布' }).first();
    const shortCanvasBtnBox = await shortCanvasBtn.boundingBox();
    await shortCanvasBtn.click();
    await settle(page, 250);
    await assertPopoverInViewport(
      'short-1280x480-canvas-settings',
      page.locator('[data-testid="canvas-settings-popover"]'),
      'canvas-settings-popover',
      shortCanvasBtnBox,
    );
    await page.keyboard.press('Escape');
    await settle(page, 150);
    if ((await page.locator('[data-testid="canvas-settings-popover"]').count()) !== 0) {
      failures.push('short-1280x480 canvas-settings-popover did not close on Escape');
    }

    await context.close();
  } finally {
    if (browser) await browser.close();
    if (hub) await hub.close();
    rmSync(dir, { recursive: true, force: true });
  }

  if (failures.length > 0) {
    console.error(`[qa-studio-e2e multi-graph] FAILED (${failures.length}):`);
    for (const f of failures) console.error(`  - ${f}`);
    return 1;
  }
  console.log(
    '[qa-studio-e2e multi-graph] PASS (L0/L1 parent-child drag, internal edges, L2 doc switcher)',
  );
  return 0;
}

process.exit(await main());
