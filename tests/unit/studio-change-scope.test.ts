import { expect, describe, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  bootstrapResponseSchema,
  computeFeatureChangeDiff,
  resolveChangeScopeActivation,
  type SpecIndexEdge,
  type SpecIndexItem,
  type SpecRuleItem,
  type StudioChangeScope,
} from '@llman-sdd/core';

import { createStudioHubApp } from '../../apps/cli/src/studio-server/server.ts';
import {
  computeAutoExpandedSpecIds,
  filterDocRulesForChangeScope,
  projectMacroSpecsForChangeScope,
} from '../../apps/studio/src/routing/changeScopeView.ts';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

const BASE_FEATURE = `# language: zh-CN
# purpose: 样例能力规格

功能: demo-cap

  @req:r1
  规则: 保留规则
    既有规则正文。

  @req:r2
  规则: 将被修改的状态机规则
    状态机描述。

    @state
    场景大纲: 主态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待处理 | 提交 | 已完成 |

  @req:r3
  规则: 将被删除的规则
    即将删除的正文。
`;

const CURRENT_FEATURE = `# language: zh-CN
# purpose: 样例能力规格

功能: demo-cap

  @req:r1
  规则: 保留规则
    既有规则正文。

  @req:r2
  规则: 将被修改的状态机规则
    状态机描述已更新。

    @state
    场景大纲: 主态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待处理 | 提交 | 审核中 |
        | 审核中 | 通过 | 已完成 |

  @req:r4
  规则: 新增决策表规则
    新增决策逻辑。

    @decision_table
    场景大纲: 审批判定
      例子:
        | 金额 | 结果 |
        | 小于一百 | 自动通过 |
        | 大于等于一百 | 人工复核 |
`;

describe('studio-change-scope pure domain & activation', () => {
  test('computeFeatureChangeDiff extracts added/modified/deleted reqs and graph anchors', () => {
    const diff = computeFeatureChangeDiff(BASE_FEATURE, CURRENT_FEATURE, 'demo-cap');
    expect(diff.touchedReqIds).toEqual(['r2', 'r4', 'r3']);
    expect(diff.reqStatuses).toEqual({
      r2: 'modified',
      r4: 'added',
      r3: 'deleted',
    });
    expect(diff.touchedGraphIds.length).toBe(2);
    const stateGraphId = diff.touchedGraphIds.find((id) => id.includes('r2'))!;
    const decisionGraphId = diff.touchedGraphIds.find((id) => id.startsWith('decision:'))!;
    expect(diff.graphStatuses[stateGraphId]).toBe('modified');
    expect(diff.graphStatuses[decisionGraphId]).toBe('added');
  });

  test('resolveChangeScopeActivation matches r199 decision table', () => {
    expect(
      resolveChangeScopeActivation({
        isDefaultBranch: true,
        hasCommittedSpecDiff: false,
        hasUncommittedSpecDiff: false,
      }),
    ).toEqual({ active: false, defaultViewMode: 'all' });

    expect(
      resolveChangeScopeActivation({
        isDefaultBranch: true,
        hasCommittedSpecDiff: false,
        hasUncommittedSpecDiff: true,
      }),
    ).toEqual({ active: true, defaultViewMode: 'changed' });

    expect(
      resolveChangeScopeActivation({
        isDefaultBranch: false,
        hasCommittedSpecDiff: false,
        hasUncommittedSpecDiff: false,
      }),
    ).toEqual({ active: true, defaultViewMode: 'all' });

    expect(
      resolveChangeScopeActivation({
        isDefaultBranch: false,
        hasCommittedSpecDiff: true,
        hasUncommittedSpecDiff: false,
      }),
    ).toEqual({ active: true, defaultViewMode: 'changed' });
  });
});

describe('studio-change-scope frontend projection selectors', () => {
  const specs: SpecIndexItem[] = [
    {
      id: 'studio-workbench',
      title: 'studio-workbench',
      file: 'llmanspec/specs/studio-workbench.feature',
      kind: 'composite',
      hardness: 'tested',
      ruleCount: 4,
      scenarioCount: 6,
      decisionTableCount: 1,
      machineKeys: ['studio-workbench/r143/主态'],
      summary: 'Studio Web',
      reqPreview: ['@req:r143'],
      tags: [],
      stale: false,
    },
    {
      id: 'studio-ir',
      title: 'studio-ir',
      file: 'llmanspec/specs/studio-ir.feature',
      kind: 'doc',
      hardness: 'tested',
      ruleCount: 3,
      scenarioCount: 3,
      decisionTableCount: 0,
      machineKeys: [],
      summary: 'Studio Core',
      reqPreview: ['@req:r128'],
      tags: [],
      stale: false,
    },
    {
      id: 'unrelated',
      title: 'unrelated',
      file: 'llmanspec/specs/unrelated.feature',
      kind: 'doc',
      hardness: 'doc',
      ruleCount: 1,
      scenarioCount: 0,
      decisionTableCount: 0,
      machineKeys: [],
      summary: 'Unrelated',
      reqPreview: ['@req:r999'],
      tags: [],
      stale: false,
    },
  ];
  const edges: SpecIndexEdge[] = [
    { id: 'e1', from: 'studio-workbench', to: 'studio-ir', label: '@req:r128', kind: 'spec-ref' },
  ];
  const changeScope: StudioChangeScope = {
    active: true,
    branch: 'sdd/test-change',
    baseBranch: 'main',
    mergeBaseSha: 'abc1234',
    boundChangeId: 'test-change',
    boundChangeTitle: '测试变更',
    touchedSpecs: [
      {
        capId: 'studio-workbench',
        status: 'modified',
        hasUncommitted: true,
        touchedReqIds: ['r199'],
        reqStatuses: { r199: 'added' },
        touchedGraphIds: ['studio-workbench/r143/主态'],
        graphStatuses: { 'studio-workbench/r143/主态': 'modified' },
      },
    ],
  };

  test('projects changed specs, auto-expands composite when <=4, and toggles related specs', () => {
    const changedOnly = projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'changed',
      includeRelated: false,
    });
    expect(changedOnly.visibleSpecs.map((s) => s.id)).toEqual(['studio-workbench']);
    expect(changedOnly.autoExpandedCapIds).toEqual(['studio-workbench']);
    expect(changedOnly.relatedCapIds.size).toBe(0);

    const withRelated = projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'changed',
      includeRelated: true,
    });
    expect(withRelated.visibleSpecs.map((s) => s.id)).toEqual(['studio-workbench', 'studio-ir']);
    expect([...withRelated.relatedCapIds]).toEqual(['studio-ir']);

    const allMode = projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'all',
      includeRelated: false,
    });
    expect(allMode.visibleSpecs.length).toBe(3);
    expect(computeAutoExpandedSpecIds(specs, changeScope)).toEqual(['studio-workbench']);
  });

  test('distinguishes @req-level exact related specs from broad whole-capability neighbors', () => {
    const richEdges: SpecIndexEdge[] = [
      {
        id: 'e-exact',
        from: 'studio-workbench',
        to: 'studio-ir',
        label: '@req:r128',
        kind: 'spec-ref',
        evidence: [{ sourceReqId: 'r199', targetReqId: 'r128', summary: 'r199 references r128' }],
      },
      {
        id: 'e-legacy',
        from: 'studio-workbench',
        to: 'unrelated',
        label: '@req:r999',
        kind: 'spec-ref',
        evidence: [
          {
            sourceReqId: 'r144',
            targetReqId: 'r999',
            summary: 'untouched old rule r144 references r999',
          },
        ],
      },
    ];

    const exactProj = projectMacroSpecsForChangeScope({
      specs,
      edges: richEdges,
      changeScope,
      mode: 'changed',
      relatedMode: 'exact',
    });
    expect(exactProj.visibleSpecs.map((s) => s.id)).toEqual(['studio-workbench', 'studio-ir']);
    expect([...exactProj.exactRelatedCapIds]).toEqual(['studio-ir']);
    expect([...exactProj.broadRelatedCapIds].sort()).toEqual(['studio-ir', 'unrelated']);

    const broadProj = projectMacroSpecsForChangeScope({
      specs,
      edges: richEdges,
      changeScope,
      mode: 'changed',
      relatedMode: 'broad',
    });
    expect(broadProj.visibleSpecs.map((s) => s.id)).toEqual([
      'studio-workbench',
      'studio-ir',
      'unrelated',
    ]);
  });

  test('filterDocRulesForChangeScope filters touched reqs and computes hidden count', () => {
    const rules: SpecRuleItem[] = [
      {
        reqId: 'r199',
        title: '新增',
        description: 'a',
        hardness: 'tested',
        scenarioCount: 1,
        scenarios: [],
      },
      {
        reqId: 'r143',
        title: '既有',
        description: 'b',
        hardness: 'doc',
        scenarioCount: 0,
        scenarios: [],
      },
      {
        reqId: 'r144',
        title: '既有2',
        description: 'c',
        hardness: 'tested',
        scenarioCount: 1,
        scenarios: [],
      },
    ];
    const changed = filterDocRulesForChangeScope(rules, changeScope.touchedSpecs[0]!, 'changed');
    expect(changed.visibleRules.map((r) => r.reqId)).toEqual(['r199']);
    expect(changed.hiddenUnchangedCount).toBe(2);

    const all = filterDocRulesForChangeScope(rules, changeScope.touchedSpecs[0]!, 'all');
    expect(all.visibleRules.length).toBe(3);
    expect(all.hiddenUnchangedCount).toBe(0);
  });
});

describe('studio-server /api/bootstrap changeScope integration', () => {
  test('reports inactive on clean main, active on feature branch & uncommitted diff, and works in worktree', async () => {
    const repoDir = mkdtempSync(join(tmpdir(), 'llman-sdd-scope-'));
    const wtDir = `${repoDir}-wt`;
    try {
      runGit(repoDir, ['init', '-b', 'main']);
      mkdirSync(join(repoDir, 'llmanspec', 'specs'), { recursive: true });
      mkdirSync(join(repoDir, 'llmanspec', 'changes', 'demo-feat'), { recursive: true });
      writeFileSync(join(repoDir, 'llmanspec', 'config.yaml'), 'version: "1"\nlocale: zh-Hans\n');
      const specPath = join(repoDir, 'llmanspec', 'specs', 'demo-cap.feature');
      writeFileSync(specPath, BASE_FEATURE);
      runGit(repoDir, ['add', '.']);
      runGit(repoDir, ['commit', '-m', 'init']);

      // 1) Clean main -> inactive
      const hubMain = createStudioHubApp({ initialDirectory: repoDir });
      try {
        const res = await hubMain.app.fetch(
          new Request('http://127.0.0.1:4710/api/bootstrap', {
            headers: { host: '127.0.0.1:4710' },
          }),
        );
        expect(res.status).toBe(200);
        const boot = bootstrapResponseSchema.parse(await res.json());
        expect(boot.changeScope.active).toBe(false);
        expect(boot.changeScope.touchedSpecs).toEqual([]);
      } finally {
        hubMain.cleanup();
      }

      // 2) Feature branch in a separate git worktree with committed + uncommitted spec edits
      runGit(repoDir, ['worktree', 'add', '-b', 'sdd/demo-feat', wtDir, 'main']);
      const wtProposal = join(wtDir, 'llmanspec', 'changes', 'demo-feat', 'proposal.md');
      mkdirSync(join(wtDir, 'llmanspec', 'changes', 'demo-feat'), { recursive: true });
      writeFileSync(
        wtProposal,
        `---\ndepends_on: []\ntitle: "测试特性变更"\nbranch: sdd/demo-feat\nbase_branch: main\nbase_sha: ${runGit(wtDir, ['rev-parse', 'HEAD'])}\n---\n# 测试特性变更\n`,
      );
      const wtSpecPath = join(wtDir, 'llmanspec', 'specs', 'demo-cap.feature');
      writeFileSync(wtSpecPath, CURRENT_FEATURE);
      runGit(wtDir, ['add', '.']);
      runGit(wtDir, ['commit', '-m', 'feat: update demo-cap']);

      // Also add an uncommitted new feature file
      const wtNewSpec = join(wtDir, 'llmanspec', 'specs', 'extra-cap.feature');
      const extraContent = `# language: zh-CN\n# purpose: 未提交新增能力\n\n功能: extra-cap\n\n  @req:r99\n  规则: 未提交规则\n    测试正文。\n`;
      writeFileSync(wtNewSpec, extraContent);
      const beforeSpec = readFileSync(wtSpecPath, 'utf8');

      const hubWt = createStudioHubApp({ initialDirectory: wtDir });
      try {
        const res = await hubWt.app.fetch(
          new Request('http://127.0.0.1:4710/api/bootstrap', {
            headers: { host: '127.0.0.1:4710' },
          }),
        );
        expect(res.status).toBe(200);
        const boot = bootstrapResponseSchema.parse(await res.json());
        expect(boot.changeScope.active).toBe(true);
        expect(boot.changeScope.branch).toBe('sdd/demo-feat');
        expect(boot.changeScope.baseBranch).toBe('main');
        expect(boot.changeScope.boundChangeId).toBe('demo-feat');
        expect(boot.changeScope.boundChangeTitle).toBe('测试特性变更');

        const demoTouched = boot.changeScope.touchedSpecs.find((t) => t.capId === 'demo-cap')!;
        expect(demoTouched.status).toBe('modified');
        expect(demoTouched.hasUncommitted).toBe(false);
        expect(demoTouched.touchedReqIds).toEqual(['r2', 'r4', 'r3']);

        const extraTouched = boot.changeScope.touchedSpecs.find((t) => t.capId === 'extra-cap')!;
        expect(extraTouched.status).toBe('added');
        expect(extraTouched.hasUncommitted).toBe(true);
        expect(extraTouched.touchedReqIds).toEqual(['r99']);

        // Verify specs directory untouched by bootstrap
        expect(readFileSync(wtSpecPath, 'utf8')).toBe(beforeSpec);
        expect(existsSync(wtNewSpec)).toBe(true);
      } finally {
        hubWt.cleanup();
      }
    } finally {
      try {
        runGit(repoDir, ['worktree', 'remove', '--force', wtDir]);
      } catch {
        // ignore cleanup failure
      }
      rmSync(wtDir, { recursive: true, force: true });
      rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
