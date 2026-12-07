/**
 * Meta-foundation step definitions (BDD executable 化 LOWER 批):
 *   - init-generators r17/r18 — render semantics + locale fallback chain,
 *     driving @llman-sdd/core pure functions directly (assertions rewritten
 *     from tests/unit/templates.test.ts).
 *   - review-freeze r24 — freeze cold-backup contract through the real CLI in
 *     a temp workspace (7z capability comes from the bundled 7z-wasm
 *     dependency).
 * This module is imported by run.test.ts AFTER smoke/domain/context so
 * first-match dispatch keeps pre-existing step texts authoritative.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  MAX_UNIT_NESTING_DEPTH,
  loadLocaleResource,
  loadUnitRegistry,
  localeFallbacks,
  normalizeLocale,
  renderTemplate,
  renderWithUnits,
  runInit,
} from '@llman-sdd/core';

import { makeNodeIo } from '../../helpers/nodeIo.ts';
import { bdd } from '../runner.ts';

/** Capture an expected throw into a tagged result record. */
function captureThrow(run: () => unknown): { threw: boolean; message: string } {
  try {
    run();
    return { threw: false, message: '' };
  } catch (error) {
    return { threw: true, message: (error as Error).message };
  }
}

interface RenderSample {
  lenient: string;
  injected: string;
  unitExpanded: string;
  missingUnit: { threw: boolean; message: string };
  depthCap: { threw: boolean; message: string };
  trimmed: string;
  withUnitsTrimmed: string;
  written: string;
}

bdd.given('模板引擎与样例单元表', (ctx) => {
  const units = new Map([
    ['a', 'A{{ unit("b") }}'],
    ['b', 'B'],
  ]);
  ctx.fixtures['渲染样例'] = { units };
  return ctx.fixtures['渲染样例'];
});

bdd.when('渲染样例模板并经 init 落盘临时工作区', (ctx) => {
  const { units } = ctx.fixtures['渲染样例'] as { units: Map<string, string> };
  const sample: RenderSample = {
    lenient: renderTemplate('a={{ nope }}', units, {}),
    injected: renderTemplate('v={{ llman_version }}', units, { llman_version: '9.9.9' }),
    unitExpanded: renderTemplate('{{ unit("a") }}', units, {}),
    missingUnit: captureThrow(() => renderTemplate('{{ unit("nope") }}', units, {})),
    depthCap: captureThrow(() =>
      renderTemplate('{{ unit("x") }}', new Map([['x', 'X{{ unit("x") }}']]), {}),
    ),
    trimmed: renderTemplate('x  \n\n', units, {}),
    withUnitsTrimmed: renderWithUnits('x\n', units, {}),
    written: '',
  };
  const root = mkdtempSync(join(tmpdir(), 'llman-sdd-r17-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
  runInit(
    makeNodeIo(root),
    { exists: (p) => existsSync(p), readText: (p) => readFileSync(p, 'utf8') },
    { update: true, skills: true, version: '0.1.0' },
  );
  sample.written = readFileSync(
    join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'),
    'utf8',
  );
  ctx.fixtures['渲染样例'] = { sample };
});

bdd.thenStep('未定义变量渲染为空且字符串变量注入一致', (ctx) => {
  const { sample } = ctx.fixtures['渲染样例'] as { sample: RenderSample };
  if (sample.lenient !== 'a=')
    throw new Error(`lenient render broken: ${JSON.stringify(sample.lenient)}`);
  if (sample.injected !== 'v=9.9.9') {
    throw new Error(`string injection broken: ${JSON.stringify(sample.injected)}`);
  }
});

bdd.thenStep('unit 递归展开且缺失 id 与嵌套超限均报错', (ctx) => {
  const { sample } = ctx.fixtures['渲染样例'] as { sample: RenderSample };
  if (sample.unitExpanded !== 'AB') {
    throw new Error(`unit recursion broken: ${JSON.stringify(sample.unitExpanded)}`);
  }
  if (!sample.missingUnit.threw || !/missing template unit/u.test(sample.missingUnit.message)) {
    throw new Error(`missing unit id did not error: ${JSON.stringify(sample.missingUnit)}`);
  }
  if (!sample.depthCap.threw || !/nesting exceeded/u.test(sample.depthCap.message)) {
    throw new Error(`depth cap did not error: ${JSON.stringify(sample.depthCap)}`);
  }
  if (MAX_UNIT_NESTING_DEPTH !== 32) {
    throw new Error(`depth cap drifted: ${String(MAX_UNIT_NESTING_DEPTH)}`);
  }
});

bdd.thenStep('渲染产物无尾随空白且落盘产物以单一换行结尾', (ctx) => {
  const { sample } = ctx.fixtures['渲染样例'] as { sample: RenderSample };
  if (sample.trimmed !== 'x' || sample.withUnitsTrimmed !== 'x') {
    throw new Error(
      `trailing-whitespace trim broken: ${JSON.stringify(sample.trimmed)}/${JSON.stringify(sample.withUnitsTrimmed)}`,
    );
  }
  if (!sample.written.endsWith('\n') || sample.written.endsWith('\n\n')) {
    const tail = JSON.stringify(sample.written.slice(-8));
    throw new Error(`written product must end with exactly one newline, tail=${tail}`);
  }
});

interface LocaleSample {
  normalized: Record<string, string>;
  chains: Record<string, string[]>;
  unitResource: string | null;
  skillResource: string | null;
  registryHit: string | null;
}

bdd.given('locale 输入集与双语资源桩', (ctx) => {
  const files = new Set([
    'templates/zh-Hans/units/skills/cli-footer.md',
    'templates/zh-Hans/skills/llman-sdd-specs/SKILL.md',
  ]);
  const io = {
    exists: (p: string): boolean => files.has(p),
    readText: (p: string): string => {
      if (!files.has(p)) throw new Error(`stub io missing: ${p}`);
      return p.includes('units/') ? 'UNIT-FROM-ZH-HANS' : 'SKILL-FROM-ZH-HANS';
    },
  };
  ctx.fixtures['locale样例'] = { io };
  return ctx.fixtures['locale样例'];
});

bdd.when('计算 locale 归一化、回退链与资源回退', (ctx) => {
  const { io } = ctx.fixtures['locale样例'] as {
    io: { exists(p: string): boolean; readText(p: string): string };
  };
  const normalized = {
    'zh-Hans': normalizeLocale('zh-Hans'),
    'zh-CN': normalizeLocale('zh-CN'),
    zh: normalizeLocale('zh'),
    en_US: normalizeLocale('en_US'),
    empty: normalizeLocale(''),
  };
  const chains = {
    'zh-Hans': localeFallbacks('zh-Hans'),
    zh: localeFallbacks('zh'),
    en: localeFallbacks('en'),
  };
  const locales = localeFallbacks('zh-CN');
  const unitResource = loadLocaleResource(io, 'templates', locales, 'units/skills/cli-footer.md');
  const skillResource = loadLocaleResource(
    io,
    'templates',
    locales,
    'skills/llman-sdd-specs/SKILL.md',
  );
  const registry = loadUnitRegistry(io, 'templates', locales, ['skills/cli-footer.md']);
  ctx.fixtures['locale样例'] = {
    sample: {
      normalized,
      chains,
      unitResource,
      skillResource,
      registryHit: registry.get('skills/cli-footer') ?? null,
    } satisfies LocaleSample,
  };
});

bdd.thenStep('zh 与 en 前缀、空值与未知取值均归一为 zh-Hans', (ctx) => {
  const { sample } = ctx.fixtures['locale样例'] as { sample: LocaleSample };
  const expected: Record<string, string> = {
    'zh-Hans': 'zh-Hans',
    'zh-CN': 'zh-Hans',
    zh: 'zh-Hans',
    en_US: 'zh-Hans',
    empty: 'zh-Hans',
  };
  for (const [input, want] of Object.entries(expected)) {
    if (sample.normalized[input] !== want) {
      throw new Error(`normalizeLocale(${input}) = ${sample.normalized[input]}, want ${want}`);
    }
  }
});

bdd.thenStep('回退链为去重的归一化值语言主部与 zh-Hans 序列', (ctx) => {
  const { sample } = ctx.fixtures['locale样例'] as { sample: LocaleSample };
  const expected: Record<string, string[]> = {
    'zh-Hans': ['zh-Hans', 'zh'],
    zh: ['zh-Hans', 'zh'],
    en: ['zh-Hans', 'zh'],
  };
  for (const [input, want] of Object.entries(expected)) {
    if (JSON.stringify(sample.chains[input]) !== JSON.stringify(want)) {
      throw new Error(
        `localeFallbacks(${input}) = ${JSON.stringify(sample.chains[input])}, want ${JSON.stringify(want)}`,
      );
    }
  }
});

bdd.thenStep('资源按 unit 级独立回退且首个命中 locale 生效', (ctx) => {
  const { sample } = ctx.fixtures['locale样例'] as { sample: LocaleSample };
  if (sample.unitResource !== 'UNIT-FROM-ZH-HANS') {
    throw new Error(`unit resource did not resolve from zh-Hans: ${String(sample.unitResource)}`);
  }
  if (sample.skillResource !== 'SKILL-FROM-ZH-HANS') {
    throw new Error(`skill resource first-hit broken: ${String(sample.skillResource)}`);
  }
  if (sample.registryHit !== 'UNIT-FROM-ZH-HANS') {
    throw new Error(`unit registry fallback broken: ${String(sample.registryHit)}`);
  }
});
