// BDD acceptance steps for monorepo-architecture r204 (repo-local capability DDD naming gate).
import { expect } from 'bun:test';
import { join } from 'node:path';

import {
  collectRepoCapabilityIds,
  validateCapabilityIds,
  type CapabilityNamingViolation,
} from '../../helpers/capabilityNaming.ts';
import { bdd } from '../runner.ts';

const SPECS_DIR = join(import.meta.dirname, '..', '..', '..', 'llmanspec', 'specs');

bdd.given('扫描当前仓库 llmanspec/specs 下全部 .feature 的 specId', (ctx) => {
  ctx.fixtures['capabilityIds'] = collectRepoCapabilityIds(SPECS_DIR);
});

bdd.given(
  '一组包含单词名 "{单词}"、未登记前缀 "{前缀}" 与禁用主题 "{主题}" 的 capability 列表',
  (ctx, 单词: string, 前缀: string, 主题: string) => {
    ctx.fixtures['capabilityIds'] = [单词, 前缀, 主题];
  },
);

bdd.when('运行本仓 capability DDD 命名门禁校验', (ctx) => {
  const ids = ctx.fixtures['capabilityIds'] as string[];
  ctx.fixtures['capabilityViolations'] = validateCapabilityIds(ids);
});

bdd.thenStep('全部 capability 校验通过且违规清单为空', (ctx) => {
  const ids = ctx.fixtures['capabilityIds'] as string[];
  expect(ids.length).toBeGreaterThan(0);
  expect(ctx.fixtures['capabilityViolations']).toEqual([]);
});

bdd.thenStep('门禁失败并逐条报告违规 capability id 与原因', (ctx) => {
  const violations = ctx.fixtures['capabilityViolations'] as CapabilityNamingViolation[];
  expect(violations.map((violation) => violation.id).toSorted()).toEqual([
    'foo-bar',
    'spec-utils',
    'validation',
  ]);
  for (const violation of violations) {
    expect(violation.reason.length).toBeGreaterThan(0);
  }
});
