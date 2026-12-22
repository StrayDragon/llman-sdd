#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, type Browser, type Page } from 'playwright-core';

import {
  startStudioHub,
  type RunningStudioHub,
} from '../../../apps/cli/src/studio-server/server.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DIST_DIR = join(REPO_ROOT, 'apps', 'studio', 'dist');

interface Failure {
  scope: string;
  detail: string;
}

function git(cwd: string, args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

function makeFixtureRepo(name: string, branch = 'main'): string {
  const dir = mkdtempSync(join(tmpdir(), `llman-sdd-hub-e2e-${name}-`));
  cpSync(join(REPO_ROOT, 'llmanspec', 'specs'), join(dir, 'llmanspec', 'specs'), {
    recursive: true,
  });
  cpSync(join(REPO_ROOT, 'llmanspec', 'config.yaml'), join(dir, 'llmanspec', 'config.yaml'));
  if (existsSync(join(REPO_ROOT, 'llmanspec', 'theorems'))) {
    cpSync(join(REPO_ROOT, 'llmanspec', 'theorems'), join(dir, 'llmanspec', 'theorems'), {
      recursive: true,
    });
  }
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.name=e2e', '-c', 'user.email=e2e@local', 'commit', '-qm', 'fixture']);
  if (branch !== 'main') git(dir, ['checkout', '-qb', branch]);
  return dir;
}

async function registerWorkspace(hub: RunningStudioHub, directory: string): Promise<string> {
  const response = await fetch(`${hub.url}/api/workspaces`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ directory }),
  });
  if (!response.ok) throw new Error(`register failed: ${response.status} ${await response.text()}`);
  const body = (await response.json()) as { workspace: { wsKey: string } };
  return body.workspace.wsKey;
}

async function waitForCards(page: Page, count: number): Promise<number> {
  const deadline = Date.now() + 8_000;
  let current = 0;
  while (Date.now() < deadline) {
    current = await page.locator('[data-testid^="home-project-card-"]').count();
    if (current === count) return current;
    await page.waitForTimeout(100);
  }
  return current;
}

async function runScenario(
  browser: Browser,
  hub: RunningStudioHub,
  cleanups: Array<() => void>,
): Promise<Failure[]> {
  const failures: Failure[] = [];
  const fail = (scope: string, detail: string) => failures.push({ scope, detail });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    const alpha = makeFixtureRepo('alpha');
    const beta = makeFixtureRepo('beta', 'feature-zeta');
    const gammaWorktree = `${alpha}-feature-gamma`;
    cleanups.push(() => rmSync(beta, { recursive: true, force: true }));
    cleanups.push(() => rmSync(alpha, { recursive: true, force: true }));
    cleanups.push(() => rmSync(gammaWorktree, { recursive: true, force: true }));
    git(alpha, ['worktree', 'add', '-b', 'feature-gamma', gammaWorktree, 'HEAD']);
    try {
      await registerWorkspace(hub, alpha);
      const betaKey = await registerWorkspace(hub, beta);

      await page.goto(`${hub.url}/`);
      await page.waitForSelector('[data-testid="workspace-home-page"]', { timeout: 15_000 });
      const initialCards = await waitForCards(page, 2);
      if (initialCards !== 2) fail('home', `expected 2 recent project cards, got ${initialCards}`);
      await page.locator('input[placeholder*="筛选最近项目"]').fill('alpha');
      const filteredCards = await page.locator('[data-testid^="home-project-card-"]').count();
      if (filteredCards !== 1) fail('home', `home search expected 1 card, got ${filteredCards}`);
      await page.locator('input[placeholder*="筛选最近项目"]').fill('');

      const gamma = makeFixtureRepo('gamma');
      await registerWorkspace(hub, gamma);
      cleanups.push(() => rmSync(gamma, { recursive: true, force: true }));
      const afterSse = await waitForCards(page, 3);
      if (afterSse !== 3) {
        fail('sse', `workspaces-updated SSE did not refresh home cards: count=${afterSse}`);
      }
      const cards = page.locator('[data-testid^="home-project-card-"]');
      const gammaCardIndex = await cards.evaluateAll(
        (elements, targetName) =>
          elements.findIndex((el) => el.textContent?.includes(targetName) ?? false),
        gamma.split('/').at(-1)!,
      );
      if (gammaCardIndex < 0) {
        fail('delete', 'new project card not found before removal');
      } else {
        await cards.nth(gammaCardIndex).locator('button[title*="从最近列表移除"]').click();
        const afterRemove = await waitForCards(page, 2);
        if (afterRemove !== 2) {
          fail('delete', `removing project card left ${afterRemove} cards`);
        }
        if (!existsSync(gamma)) fail('delete', 'removing recent project deleted files on disk');
      }

      await page.goto(`${hub.url}/p/${encodeURIComponent(betaKey)}`);
      await page.waitForSelector('.react-flow__node', { timeout: 15_000 });
      const trigger = page.locator('button[title="切换工作区或 Git Worktree"]');
      await trigger.click();
      const popover = page.locator('[data-testid="workspace-switcher-popover"]');
      await popover.waitFor({ state: 'visible', timeout: 5_000 });
      const dialogRole = await popover.getAttribute('role');
      const ariaModal = await popover.getAttribute('aria-modal');
      if (dialogRole !== 'dialog' || ariaModal !== 'true') {
        fail(
          'switcher-focus',
          `expected dialog aria-modal, got role=${String(dialogRole)} modal=${String(ariaModal)}`,
        );
      }
      const focusedLabel = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? '',
      );
      if (focusedLabel !== '搜索工作区') {
        fail('switcher-focus', `search input not focused on open: ${focusedLabel}`);
      }
      for (let i = 0; i < 16; i += 1) await page.keyboard.press('Tab');
      const stillInside = await page.evaluate(
        () =>
          document.activeElement?.closest('[data-testid="workspace-switcher-popover"]') !== null,
      );
      if (!stillInside) fail('switcher-focus', 'Tab focus escaped the modal popover');
      await page.keyboard.press('Escape');
      await popover.waitFor({ state: 'detached', timeout: 5_000 });
      const focusRestored = await page.evaluate(
        () => document.activeElement?.getAttribute('title') ?? '',
      );
      if (focusRestored !== '切换工作区或 Git Worktree') {
        fail('switcher-focus', `focus not restored to trigger: ${focusRestored}`);
      }

      await trigger.click();
      await popover.waitFor({ state: 'visible', timeout: 5_000 });
      await popover.getByRole('button', { name: /添加本地工作区目录/ }).click();
      const dirInput = popover.locator('input[placeholder*="输入本地项目路径"]');
      await dirInput.waitFor({ state: 'visible', timeout: 5_000 });
      await page
        .waitForFunction(
          () =>
            (document.activeElement?.getAttribute('placeholder') ?? '').includes(
              '输入本地项目路径',
            ),
          undefined,
          { timeout: 2_000 },
        )
        .catch(() => {});
      const dirFocused = await page.evaluate(
        () => document.activeElement?.getAttribute('placeholder') ?? '',
      );
      if (!dirFocused.includes('输入本地项目路径')) {
        fail('switcher-focus', `directory input not focused: ${dirFocused}`);
      }
      await page.keyboard.press('Escape');
      if ((await dirInput.count()) !== 0) {
        fail('switcher-focus', 'Escape did not leave directory add mode');
      }
      const backToSearch = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? '',
      );
      if (backToSearch !== '搜索工作区') {
        fail('switcher-focus', `focus did not return to search after add cancel: ${backToSearch}`);
      }
      await popover.getByRole('button', { name: /添加本地工作区目录/ }).click();
      await dirInput.waitFor({ state: 'visible', timeout: 5_000 });
      await page
        .waitForFunction(
          () =>
            (document.activeElement?.getAttribute('placeholder') ?? '').includes(
              '输入本地项目路径',
            ),
          undefined,
          { timeout: 2_000 },
        )
        .catch(() => {});
      await page.keyboard.press('Tab');
      const addButtonFocused = await page.evaluate(
        () => document.activeElement?.textContent?.trim() ?? '',
      );
      if (addButtonFocused !== '打开') {
        fail('switcher-focus', `Tab from directory input did not focus 打开: ${addButtonFocused}`);
      }
      await page.keyboard.press('Escape');
      if ((await dirInput.count()) !== 0) {
        fail('switcher-focus', 'Escape from add-mode button did not leave directory add mode');
      }
      if (!(await popover.isVisible())) {
        fail('switcher-focus', 'Escape from add-mode button closed the whole switcher');
      }
      const backToSearchFromButton = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? '',
      );
      if (backToSearchFromButton !== '搜索工作区') {
        fail(
          'switcher-focus',
          `focus did not return to search after button cancel: ${backToSearchFromButton}`,
        );
      }
      await popover.getByRole('button', { name: /添加本地工作区目录/ }).click();
      await dirInput.waitFor({ state: 'visible', timeout: 5_000 });
      await popover.focus();
      await page.keyboard.press('Escape');
      if ((await dirInput.count()) !== 0 || !(await popover.isVisible())) {
        fail('switcher-focus', 'Escape from dialog root did not stay in the switcher');
      }
      const rootEscapeFocus = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? '',
      );
      if (rootEscapeFocus !== '搜索工作区') {
        fail('switcher-focus', `root Escape did not focus search: ${rootEscapeFocus}`);
      }
      await popover.getByRole('button', { name: /添加本地工作区目录/ }).click();
      await dirInput.waitFor({ state: 'visible', timeout: 5_000 });
      await page
        .waitForFunction(
          () =>
            (document.activeElement?.getAttribute('placeholder') ?? '').includes(
              '输入本地项目路径',
            ),
          undefined,
          { timeout: 2_000 },
        )
        .catch(() => {});
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      const bodyFocused = await page.evaluate(() => document.activeElement === document.body);
      if (!bodyFocused) {
        fail('switcher-focus', 'could not move focus to body for Escape regression');
      }
      await page.keyboard.press('Escape');
      if ((await dirInput.count()) !== 0 || !(await popover.isVisible())) {
        fail('switcher-focus', 'Escape with body focus did not stay in the switcher');
      }
      const bodyEscapeFocus = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? '',
      );
      if (bodyEscapeFocus !== '搜索工作区') {
        fail('switcher-focus', `body-focus Escape did not focus search: ${bodyEscapeFocus}`);
      }
      const search = popover.locator('input[aria-label="搜索工作区"]');
      await search.waitFor({ state: 'visible', timeout: 5_000 });
      await search.fill('feature-gamma');
      const gammaTarget = popover.locator('[data-ws-key*="feature-gamma"]');
      await gammaTarget.waitFor({ state: 'visible', timeout: 8_000 });
      if ((await popover.textContent())?.includes('alpha') !== true) {
        fail('search-targets', 'switcher did not surface the alpha project for feature-gamma');
      }
      await page.keyboard.press('Enter');
      await page.waitForURL(/\/p\/[^/]*feature-gamma/, { timeout: 10_000 });
      await page.waitForSelector('.react-flow__node', { timeout: 15_000 });
      const activePath = new URL(page.url()).pathname.split('/')[2] ?? '';
      const activeWsKey = decodeURIComponent(activePath);
      const boot = (await (
        await fetch(`${hub.url}/api/p/${encodeURIComponent(activeWsKey)}/bootstrap`)
      ).json()) as {
        specs?: Array<{ machineKeys?: string[] }>;
        stateDoc?: {
          machines?: Record<string, { current?: { states?: Array<{ uid: string }> } }>;
        };
      };
      const machineKeys: string[] = [];
      for (const spec of boot.specs ?? []) {
        for (const key of spec.machineKeys ?? []) {
          if (boot.stateDoc?.machines?.[key] && !machineKeys.includes(key)) {
            machineKeys.push(key);
          }
        }
      }
      const [k0, k1, k2] = machineKeys;
      const focusId = k0 ? boot.stateDoc?.machines?.[k0]?.current?.states?.[0]?.uid : undefined;
      if (!k0 || !k1 || !k2 || !focusId) {
        fail('popstate', 'fixture machine keys missing for deep-link replay');
      } else {
        const nestedUrl =
          `/p/${encodeURIComponent(activeWsKey)}?kind=machine&target=${encodeURIComponent(k0)}` +
          `&nest=${encodeURIComponent(`${k0},${k1},${k2}`)}` +
          `&focus=${encodeURIComponent(`state:${focusId}`)}`;
        await page.evaluate((url) => {
          window.history.pushState({}, '', url);
        }, nestedUrl);
        await page.evaluate(() => {
          window.history.pushState({}, '', '/');
        });
        await page.goBack();
        await page.waitForSelector('[data-nest-level="L3"]', { timeout: 10_000 });
        const focusAttr = await page
          .locator('[data-canvas-focus]')
          .getAttribute('data-canvas-focus');
        if (focusAttr !== `state:${focusId}`) {
          fail('popstate', `popstate focus mismatch: ${String(focusAttr)}`);
        }
        const nestStepCount = await page
          .locator('.parent-context-frame [data-nest-crumb] [data-nest-step]')
          .count();
        if (nestStepCount < 3) {
          fail('popstate', `popstate nest steps expected >=3, got ${String(nestStepCount)}`);
        }

        const betaDeepUrl = `/p/${encodeURIComponent(betaKey)}?kind=doc&target=studio-hub`;
        await page.evaluate((url) => {
          window.history.pushState({}, '', url);
        }, betaDeepUrl);
        await page.evaluate(() => {
          window.history.pushState({}, '', '/');
        });
        await page.goBack();
        await page.locator('h1', { hasText: 'studio-hub' }).first().waitFor({
          state: 'visible',
          timeout: 10_000,
        });
        const workspaceLabel = await trigger.textContent();
        const betaName = beta.split('/').at(-1) ?? 'beta';
        if (!workspaceLabel?.includes(`${betaName} · feature-zeta`)) {
          fail(
            'popstate',
            `cross-workspace popstate landed on unexpected workspace: ${String(workspaceLabel)}`,
          );
        }
      }
    } finally {
      await context.close();
    }
  } catch (error) {
    fail('scenario', error instanceof Error ? error.message : String(error));
  }
  return failures;
}

async function main(): Promise<number> {
  let browser: Browser | null = null;
  let hub: RunningStudioHub | null = null;
  const cleanups: Array<() => void> = [];
  try {
    try {
      browser = await chromium.launch({ headless: true });
    } catch (error) {
      console.error(
        `[qa-studio-e2e workspace-hub] Chromium for playwright-core is not installed: ${(error as Error).message.split('\n')[0]}`,
      );
      console.error(
        '[qa-studio-e2e workspace-hub] install with: bunx playwright-core install chromium',
      );
      return 2;
    }
    const nonWs = mkdtempSync(join(tmpdir(), 'llman-sdd-hub-e2e-nonws-'));
    const home = mkdtempSync(join(tmpdir(), 'llman-sdd-hub-e2e-home-'));
    cleanups.push(() => rmSync(nonWs, { recursive: true, force: true }));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    hub = await startStudioHub({
      initialDirectory: nonWs,
      host: '127.0.0.1',
      port: 0,
      writeHubFile: false,
      recentWorkspacesFilePath: join(home, 'studio-workspaces.json'),
      persistRecentWorkspaces: true,
      studioDistDir: DIST_DIR,
    });
    const failures = await runScenario(browser, hub, cleanups);
    if (failures.length > 0) {
      console.error(`[qa-studio-e2e workspace-hub] ${failures.length} failure(s):`);
      for (const failure of failures) {
        console.error(`  - ${failure.scope}: ${failure.detail}`);
      }
      return 1;
    }
    console.log('[pass] qa-studio-e2e workspace-hub (home, switcher keyboard/search, SSE, delete)');
    return 0;
  } finally {
    await browser?.close();
    await hub?.close();
    for (const cleanup of cleanups.reverse()) cleanup();
  }
}

process.exitCode = await main();
