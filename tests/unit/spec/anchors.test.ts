import { describe, expect, test } from 'bun:test';

import {
  detectScenarioRenames,
  formatAnchorComment,
  formatLlmanspecAnchor,
  insertAnchorCommentIdempotent,
  parseCapability,
  planAnchorSyncRewrites,
  scanLlmanspecAnchors,
  scanLlmanspecAnchorsDetailed,
  validateWorkspaceAnchors,
  type SpecEntry,
} from '@llman-sdd/core';

function makeSpec(featureText: string, fileName = 'llmanspec/specs/sample.feature'): SpecEntry {
  return { fileName, doc: parseCapability(featureText, fileName) };
}

function specWithScenes(scenes: string[], reqId = 'r1'): SpecEntry {
  const body = scenes
    .map((scene) => `    场景: ${scene}\n      假如 a\n      当 b\n      那么 c\n`)
    .join('\n');
  return makeSpec(
    `# language: zh-CN\n# purpose: 示例规格\n\n功能: sample\n\n  @req:${reqId}\n  规则: 示例规则\n    规则说明。\n\n${body}`,
  );
}

const SAMPLE_SPEC = makeSpec(`# language: zh-CN
# purpose: 示例规格

功能: sample

  @req:r1
  规则: 示例规则
    规则说明。

    场景: 正常提交
      假如 初始状态
      当 触发提交
      那么 返回成功

    场景: 带空格 场景
      假如 初始状态
      当 触发异常
      那么 返回错误
`);

describe('spec/anchors', () => {
  test('scans Python docstrings, multiline block comments, and reports malformed tokens', () => {
    const py = [
      'def run():',
      '    """',
      '    @llmanspec:req:r1#正常提交',
      '    @llmanspec:req:r1-bad',
      '    """',
      '    return 1',
    ].join('\n');

    const detailed = scanLlmanspecAnchorsDetailed('src/app.py', py);
    expect(detailed.anchors.map((a) => `${a.line}:${a.target}`)).toEqual(['3:r1#正常提交']);
    expect(detailed.malformed.map((m) => `${m.line}:${m.rawToken}`)).toEqual([
      '4:@llmanspec:req:r1-bad',
    ]);
    expect(scanLlmanspecAnchors('src/app.py', py).map((a) => a.target)).toEqual(['r1#正常提交']);

    const tsBlock = ['/*', '  @llmanspec:req:r1#"带空格 场景"', '*/', 'export const x = 1;'].join(
      '\n',
    );
    expect(scanLlmanspecAnchors('src/x.ts', tsBlock).map((a) => a.target)).toEqual([
      'r1#"带空格 场景"',
    ]);
  });

  test('validateWorkspaceAnchors flags malformed, missing_req, missing_scene with WARNING/strict', () => {
    const files = [
      {
        file: 'src/ok.ts',
        content:
          '// @llmanspec:req:r1\n// @llmanspec:req:r1#正常提交\n// @llmanspec:req:r1#"带空格 场景"\n',
      },
      {
        file: 'src/bad.py',
        content: '# @llmanspec:req:r999\n# @llmanspec:req:r1#不存在场景\n# @llmanspec:req:r1#\n',
      },
    ];

    const warnRes = validateWorkspaceAnchors(files, [SAMPLE_SPEC], { strict: false });
    expect(warnRes.ok).toBe(true);
    expect(warnRes.issues.map((i) => `${i.file}:${i.line}:${i.reason}:${i.level}`)).toEqual([
      'src/bad.py:1:missing_req:WARNING',
      'src/bad.py:2:missing_scene:WARNING',
      'src/bad.py:3:malformed:WARNING',
    ]);

    const strictRes = validateWorkspaceAnchors(files, [SAMPLE_SPEC], { strict: true });
    expect(strictRes.ok).toBe(false);
    expect(strictRes.issues.every((i) => i.level === 'ERROR')).toBe(true);
  });

  test('formatLlmanspecAnchor, formatAnchorComment and idempotent insertion', () => {
    expect(formatLlmanspecAnchor('r1')).toBe('@llmanspec:req:r1');
    expect(formatLlmanspecAnchor('r1', '正常提交')).toBe('@llmanspec:req:r1#正常提交');
    expect(formatLlmanspecAnchor('r1', '带空格 场景')).toBe('@llmanspec:req:r1#"带空格 场景"');

    expect(formatAnchorComment('a.ts', 'r1')).toBe('// @llmanspec:req:r1');
    expect(formatAnchorComment('a.py', 'r1')).toBe('# @llmanspec:req:r1');
    expect(formatAnchorComment('a.sql', 'r1')).toBe('-- @llmanspec:req:r1');
    expect(formatAnchorComment('a.html', 'r1')).toBe('<!-- @llmanspec:req:r1 -->');
    expect(formatAnchorComment('a.css', 'r1')).toBe('/* @llmanspec:req:r1 */');
    expect(formatAnchorComment('a.ini', 'r1')).toBe('# @llmanspec:req:r1');
    expect(formatAnchorComment('a.graphql', 'r1')).toBe('# @llmanspec:req:r1');
    expect(formatAnchorComment('a.json', 'r1')).toBeNull();

    const pyWithShebang = '#!/usr/bin/env python3\nprint(1)\n';
    const first = insertAnchorCommentIdempotent('script.py', pyWithShebang, 'r1', '正常提交');
    expect(first).not.toBeNull();
    expect(first!.changed).toBe(true);
    expect(first!.content).toBe('#!/usr/bin/env python3\n# @llmanspec:req:r1#正常提交\nprint(1)\n');

    const second = insertAnchorCommentIdempotent('script.py', first!.content, 'r1', '正常提交');
    expect(second).not.toBeNull();
    expect(second!.changed).toBe(false);
    expect(second!.content).toBe(first!.content);

    expect(insertAnchorCommentIdempotent('data.json', '{"a": 1}\n', 'r1')).toBeNull();
  });

  test('extension-aware profiles skip strings, .md prose and .json', () => {
    const stringLiteral = scanLlmanspecAnchorsDetailed(
      'src/a.ts',
      "const s = '// @llmanspec:req:r12';\n",
    );
    expect(stringLiteral.anchors).toEqual([]);
    expect(stringLiteral.malformed).toEqual([]);

    const json = scanLlmanspecAnchorsDetailed('x.json', '{"a":"// @llmanspec:req:r1"}');
    expect(json.anchors).toEqual([]);
    expect(json.malformed).toEqual([]);

    const mdFence = scanLlmanspecAnchorsDetailed('x.md', '```\n// @llmanspec:req:r1\n```\n');
    expect(mdFence.anchors).toEqual([]);
    expect(mdFence.malformed).toEqual([]);

    const mdComment = scanLlmanspecAnchorsDetailed('x.md', '<!-- @llmanspec:req:r1 -->\n');
    expect(mdComment.anchors.map((a) => a.target)).toEqual(['r1']);

    const glob = scanLlmanspecAnchorsDetailed(
      'src/a.ts',
      'const g = "src/*.ts";\nfoo("@llmanspec:req:r1");\n',
    );
    expect(glob.anchors).toEqual([]);
    expect(glob.malformed).toEqual([]);
  });

  test('block comment closing line keeps scanning the remainder', () => {
    const block = scanLlmanspecAnchorsDetailed('src/a.ts', '/*\n * x\n */ // @llmanspec:req:r1\n');
    expect(block.anchors.map((a) => a.target)).toEqual(['r1']);

    const html = scanLlmanspecAnchorsDetailed(
      'src/a.html',
      '<!--\n x\n--> <!-- @llmanspec:req:r1 -->\n',
    );
    expect(html.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('malformed detection only reports attempted rN references', () => {
    const doc = scanLlmanspecAnchorsDetailed(
      'src/a.ts',
      '// @llmanspec:req:rN\n// @llmanspec:req:\n// `@llmanspec:req:r12`\n',
    );
    expect(doc.anchors).toEqual([]);
    expect(doc.malformed).toEqual([]);

    const bad = scanLlmanspecAnchorsDetailed(
      'src/a.ts',
      '// @llmanspec:req:r12-sub\n// @llmanspec:req:@req:r1\n',
    );
    expect(bad.malformed.map((m) => m.rawToken)).toEqual([
      '@llmanspec:req:r12-sub',
      '@llmanspec:req:@req:r1',
    ]);
  });

  test('detectScenarioRenames handles 1:1 auto, ambiguous multi, removedOnly, and explicit map', () => {
    const base = specWithScenes(['旧场景']);
    const current = specWithScenes(['新 场景']);

    const detected = detectScenarioRenames([base], [current]);
    expect(detected.pairs).toEqual([
      { reqId: 'r1', oldScene: '旧场景', newScene: '新 场景', source: 'auto' },
    ]);

    const rewrites = planAnchorSyncRewrites(
      [{ file: 'src/a.ts', content: '// @llmanspec:req:r1#旧场景\nexport const a = 1;\n' }],
      detected.pairs,
    );
    expect(rewrites).toHaveLength(1);
    expect(rewrites[0]!.nextContent).toBe('// @llmanspec:req:r1#"新 场景"\nexport const a = 1;\n');

    const baseMulti = specWithScenes(['场景A', '场景B']);
    const currentMulti = specWithScenes(['场景X', '场景Y']);
    const ambiguous = detectScenarioRenames([baseMulti], [currentMulti]);
    expect(ambiguous.pairs).toEqual([]);
    expect(ambiguous.ambiguous).toEqual([
      { reqId: 'r1', removed: ['场景A', '场景B'], added: ['场景X', '场景Y'] },
    ]);

    const mapped = detectScenarioRenames(
      [baseMulti],
      [currentMulti],
      [{ reqId: 'r1', oldScene: '场景A', newScene: '场景X' }],
    );
    expect(mapped.pairs).toEqual([
      { reqId: 'r1', oldScene: '场景A', newScene: '场景X', source: 'map' },
    ]);
    expect(mapped.ambiguous).toEqual([]);
    expect(mapped.removedOnly).toEqual([{ reqId: 'r1', removed: ['场景B'] }]);
  });

  test('explicit --map wins over auto pairing for that requirement', () => {
    const base = specWithScenes(['A', 'B']);
    const current = specWithScenes(['C']);
    const detected = detectScenarioRenames(
      [base],
      [current],
      [{ reqId: 'r1', oldScene: 'A', newScene: 'C' }],
    );
    expect(detected.pairs).toEqual([{ reqId: 'r1', oldScene: 'A', newScene: 'C', source: 'map' }]);
    expect(detected.removedOnly).toEqual([{ reqId: 'r1', removed: ['B'] }]);

    const rewrites = planAnchorSyncRewrites(
      [{ file: 'src/a.ts', content: '// @llmanspec:req:r1#A\n// @llmanspec:req:r1#B\n' }],
      detected.pairs,
    );
    expect(rewrites[0]!.nextContent).toBe('// @llmanspec:req:r1#C\n// @llmanspec:req:r1#B\n');
  });

  test('replacement treats $ as a literal and markdown insertion lands after frontmatter', () => {
    const pairs = [{ reqId: 'r1', oldScene: 'A', newScene: '新$&名', source: 'auto' as const }];
    const rewrites = planAnchorSyncRewrites(
      [{ file: 'src/a.ts', content: '// @llmanspec:req:r1#A\n' }],
      pairs,
    );
    expect(rewrites[0]!.nextContent).toBe('// @llmanspec:req:r1#新$&名\n');

    const md = insertAnchorCommentIdempotent('x.md', '---\ntitle: t\n---\nbody\n', 'r1');
    expect(md).not.toBeNull();
    expect(md!.content).toBe('---\ntitle: t\n---\n<!-- @llmanspec:req:r1 -->\nbody\n');
  });

  test('markdown fences and inline code skip HTML comment examples', () => {
    const fenced = scanLlmanspecAnchorsDetailed(
      'x.md',
      '```html\n<!-- @llmanspec:req:r999 -->\n```\n<!-- @llmanspec:req:r1 -->\n',
    );
    expect(fenced.anchors.map((a) => a.target)).toEqual(['r1']);

    const inline = scanLlmanspecAnchorsDetailed(
      'x.md',
      'text `<!-- @llmanspec:req:r999 -->` end\n',
    );
    expect(inline.anchors).toEqual([]);

    const mdx = scanLlmanspecAnchorsDetailed('x.mdx', '```\n<!-- @llmanspec:req:r999 -->\n```\n');
    expect(mdx.anchors).toEqual([]);
  });

  test('cross-line strings, heredocs and YAML block scalars are not comments', () => {
    const template = scanLlmanspecAnchorsDetailed(
      'a.ts',
      'const s = `\n// @llmanspec:req:r999\n`;\n// @llmanspec:req:r1\n',
    );
    expect(template.anchors.map((a) => a.target)).toEqual(['r1']);

    const pyString = scanLlmanspecAnchorsDetailed(
      'a.py',
      'x = """\n# @llmanspec:req:r999\n"""\n# @llmanspec:req:r1\n',
    );
    expect(pyString.anchors.map((a) => a.target)).toEqual(['r1']);

    const pyDoc = scanLlmanspecAnchorsDetailed(
      'a.py',
      'def f():\n    """\n    @llmanspec:req:r1\n    """\n',
    );
    expect(pyDoc.anchors.map((a) => a.target)).toEqual(['r1']);

    const heredoc = scanLlmanspecAnchorsDetailed(
      'a.sh',
      'cat <<EOF\n# @llmanspec:req:r999\nEOF\n# @llmanspec:req:r1\n',
    );
    expect(heredoc.anchors.map((a) => a.target)).toEqual(['r1']);

    const yaml = scanLlmanspecAnchorsDetailed(
      'a.yaml',
      'key: |\n  # @llmanspec:req:r999\n# @llmanspec:req:r1\n',
    );
    expect(yaml.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('extensionless and html-script files are recognized', () => {
    expect(
      scanLlmanspecAnchorsDetailed('Makefile', '# @llmanspec:req:r1\nall:\n').anchors.map(
        (a) => a.target,
      ),
    ).toEqual(['r1']);
    expect(
      scanLlmanspecAnchorsDetailed('bin/deploy', '#!/bin/bash\n# @llmanspec:req:r1\n').anchors.map(
        (a) => a.target,
      ),
    ).toEqual(['r1']);
    expect(
      scanLlmanspecAnchorsDetailed('a.zig', '// @llmanspec:req:r1\n').anchors.map((a) => a.target),
    ).toEqual(['r1']);
    expect(
      scanLlmanspecAnchorsDetailed(
        'a.vue',
        '<script>\n// @llmanspec:req:r1\n</script>\n',
      ).anchors.map((a) => a.target),
    ).toEqual(['r1']);
  });

  test('reqId-less --map only applies to requirements whose old scene was removed', () => {
    const feature = (r1Scene: string): SpecEntry =>
      makeSpec(
        `# language: zh-CN\n# purpose: 示例规格\n\n功能: sample\n\n  @req:r1\n  规则: r1\n    说明。\n\n    场景: ${r1Scene}\n      假如 a\n      当 b\n      那么 c\n\n  @req:r2\n  规则: r2\n    说明。\n\n    场景: A\n      假如 a\n      当 b\n      那么 c\n`,
      );
    const detected = detectScenarioRenames(
      [feature('A')],
      [feature('C')],
      [{ oldScene: 'A', newScene: 'C' }],
    );
    expect(detected.pairs).toEqual([{ reqId: 'r1', oldScene: 'A', newScene: 'C', source: 'map' }]);
  });

  test('explicit map for a scene that no longer exists is not applied', () => {
    const detected = detectScenarioRenames(
      [specWithScenes(['A'])],
      [specWithScenes(['C'])],
      [{ reqId: 'r1', oldScene: '不存在', newScene: 'C' }],
    );
    expect(detected.pairs).toEqual([{ reqId: 'r1', oldScene: 'A', newScene: 'C', source: 'auto' }]);
  });

  test('validateWorkspaceAnchors counts only valid anchors', () => {
    const files = [
      { file: 'src/bad.ts', content: '// @llmanspec:req:r1#\n// @llmanspec:req:r1\n' },
    ];
    const res = validateWorkspaceAnchors(files, [SAMPLE_SPEC], { strict: false });
    expect(res.totalAnchors).toBe(1);
    expect(res.issues.map((i) => i.reason)).toEqual(['malformed']);
  });

  test('regex literals, rust lifetimes, yaml |2 and quoted heredoc markers', () => {
    const regex = scanLlmanspecAnchorsDetailed(
      'a.ts',
      'const re = /[/*]/;\nconst s = "@llmanspec:req:r1";\n',
    );
    expect(regex.anchors).toEqual([]);
    expect(regex.malformed).toEqual([]);

    const rust = scanLlmanspecAnchorsDetailed(
      'a.rs',
      'let x: &\'static str = "a"; // @llmanspec:req:r1\n',
    );
    expect(rust.anchors.map((a) => a.target)).toEqual(['r1']);

    const yaml = scanLlmanspecAnchorsDetailed(
      'a.yaml',
      'key: |2\n  # @llmanspec:req:r999\n# @llmanspec:req:r1\n',
    );
    expect(yaml.anchors.map((a) => a.target)).toEqual(['r1']);

    const heredoc = scanLlmanspecAnchorsDetailed('a.sh', 'echo "<<EOF"\n# @llmanspec:req:r1\n');
    expect(heredoc.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('html script variants scan script comments and keep html comments', () => {
    const sameLine = scanLlmanspecAnchorsDetailed(
      'a.html',
      '<script>// @llmanspec:req:r1</script>\n',
    );
    expect(sameLine.anchors.map((a) => a.target)).toEqual(['r1']);
    expect(sameLine.malformed).toEqual([]);

    const upper = scanLlmanspecAnchorsDetailed(
      'a.html',
      '<SCRIPT>\n// @llmanspec:req:r1\n</SCRIPT >\n',
    );
    expect(upper.anchors.map((a) => a.target)).toEqual(['r1']);

    const commentBefore = scanLlmanspecAnchorsDetailed(
      'a.html',
      '<!-- @llmanspec:req:r1 --> <script>// @llmanspec:req:r2</script>\n',
    );
    expect(commentBefore.anchors.map((a) => a.target)).toEqual(['r1', 'r2']);

    const commentScript = scanLlmanspecAnchorsDetailed(
      'a.html',
      '<!-- <script> -->\n<!-- @llmanspec:req:r1 -->\n',
    );
    expect(commentScript.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('same-line multiple anchors are rewritten in one pass', () => {
    const pairs = [
      { reqId: 'r1', oldScene: 'A', newScene: 'B', source: 'auto' as const },
      { reqId: 'r1', oldScene: 'B', newScene: 'C', source: 'auto' as const },
    ];
    const rewrites = planAnchorSyncRewrites(
      [{ file: 'a.ts', content: '// @llmanspec:req:r1#A @llmanspec:req:r1#B\n' }],
      pairs,
    );
    expect(rewrites[0]!.nextContent).toBe('// @llmanspec:req:r1#B @llmanspec:req:r1#C\n');
  });

  test('unquotable scenario names are rejected', () => {
    expect(() => formatLlmanspecAnchor('r1', 'A"B')).toThrow();
    expect(() => formatLlmanspecAnchor('r1', 'A\nB')).toThrow();
  });

  test('prologue-aware insertion keeps xml, php and astro valid', () => {
    const xml = insertAnchorCommentIdempotent('a.xml', '<?xml version="1.0"?>\n<root/>\n', 'r1');
    expect(xml!.content).toBe('<?xml version="1.0"?>\n<!-- @llmanspec:req:r1 -->\n<root/>\n');

    const php = insertAnchorCommentIdempotent('a.php', '<?php\necho 1;\n', 'r1');
    expect(php!.content).toBe('<?php\n// @llmanspec:req:r1\necho 1;\n');

    const astro = insertAnchorCommentIdempotent('a.astro', '---\ntitle: t\n---\n<div/>\n', 'r1');
    expect(astro!.content).toBe('---\ntitle: t\n---\n<!-- @llmanspec:req:r1 -->\n<div/>\n');
  });

  test('regex literals after control parens and identifiers do not leak', () => {
    const control = scanLlmanspecAnchorsDetailed(
      'a.ts',
      'if (x) /[/*]/;\nconst s = "@llmanspec:req:r1";\n',
    );
    expect(control.anchors).toEqual([]);
    expect(control.malformed).toEqual([]);

    const ident = scanLlmanspecAnchorsDetailed(
      'a.ts',
      'foo /[/*]/;\nconst s = "@llmanspec:req:r1";\n',
    );
    expect(ident.anchors).toEqual([]);
    expect(ident.malformed).toEqual([]);
  });

  test('division with metacharacters before a comment is not a regex', () => {
    const cases = [
      'const area = w / h * k; // @llmanspec:req:r2',
      'a / b + c // @llmanspec:req:r2',
      'a / b.toFixed(2) // @llmanspec:req:r2',
    ];
    for (const line of cases) {
      const r = scanLlmanspecAnchorsDetailed('a.ts', `${line}\n`);
      expect(r.anchors.map((a) => a.target)).toEqual(['r2']);
    }
  });

  test('astro frontmatter js comments are scanned', () => {
    const r = scanLlmanspecAnchorsDetailed(
      'a.astro',
      '---\nconst x = 1;\n// @llmanspec:req:r1\n---\n<div/>\n',
    );
    expect(r.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('script text inside a multi-line html comment does not enter script mode', () => {
    const r = scanLlmanspecAnchorsDetailed(
      'a.html',
      '<!--\n<script>\n-->\n<!-- @llmanspec:req:r1 -->\n',
    );
    expect(r.anchors.map((a) => a.target)).toEqual(['r1']);
  });

  test('php shebang keeps the anchor inside php tags', () => {
    const r = insertAnchorCommentIdempotent('a.php', '#!/usr/bin/env php\n<?php\necho 1;\n', 'r1');
    expect(r!.content).toBe('#!/usr/bin/env php\n<?php\n// @llmanspec:req:r1\necho 1;\n');
  });
});
