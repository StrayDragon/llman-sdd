import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const fail = (message: string): never => {
  console.error(`core-purity: ${message}`);
  process.exit(1);
};

const oxlint = JSON.parse(
  readFileSync('.oxlintrc.json', 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n'),
) as {
  ignorePatterns?: string[];
};
const ignorePatterns = oxlint.ignorePatterns ?? [];
for (const need of ['.agents/skills/', 'packages/core/templates/', 'dist/']) {
  if (!ignorePatterns.includes(need)) fail(`ignorePatterns 缺 ${need}`);
}

const SIDE_EFFECT_MODULES = [
  'node:fs',
  'node:child_process',
  'node:net',
  'node:http',
  'node:https',
  'node:dgram',
  'node:tls',
  'node:dns',
] as const;
const ADAPTER_ALLOWLIST = new Set(['packages/core/src/git/spawnGit.ts']);

/** 剥离 // 行注释与块注释后的源码(注释里的 process./Date 不计违规)。 */
function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/u, ''))
    .join('\n');
}

const CORE_SRC = 'packages/core/src';
const files: string[] = [];
const walk = (rel: string): void => {
  for (const name of readdirSync(join(CORE_SRC, rel))) {
    const child = rel === '' ? name : `${rel}/${name}`;
    if (statSync(join(CORE_SRC, child)).isDirectory()) walk(child);
    else if (child.endsWith('.ts')) files.push(child);
  }
};
walk('');
for (const file of files) {
  const fullPath = `${CORE_SRC}/${file}`;
  if (ADAPTER_ALLOWLIST.has(fullPath)) continue;
  const source = readFileSync(join(CORE_SRC, file), 'utf8');
  const code = stripComments(source);
  for (const moduleName of SIDE_EFFECT_MODULES) {
    const quoted = [`'${moduleName}'`, `"${moduleName}"`];
    if (
      quoted.some(
        (q) =>
          code.includes(`from ${q}`) ||
          code.includes(`require(${q}`) ||
          code.includes(`import(${q}`),
      )
    ) {
      fail(`${fullPath} 直连 ${moduleName}(MUST 经 ports 注入)`);
    }
  }
  if (/\bprocess\./u.test(code)) {
    fail(`${fullPath} 读取 process.*(MUST 经参数/接口注入)`);
  }
  if (/\bDate\.now\(\)|new Date\(\s*\)/u.test(code)) {
    fail(`${fullPath} 使用无参墙钟 Date(MUST 经参数/接口注入)`);
  }
  if (/\bperformance\.now\(\)/u.test(code)) {
    fail(`${fullPath} 使用墙钟 performance.now()(MUST 经参数/接口注入)`);
  }
}
const dualRuntimeFiles: string[] = [];
const collectDualRuntime = (root: string): void => {
  const walkRoot = (rel: string): void => {
    for (const name of readdirSync(join(root, rel))) {
      const child = rel === '' ? name : `${rel}/${name}`;
      if (statSync(join(root, child)).isDirectory()) walkRoot(child);
      else if (child.endsWith('.ts')) dualRuntimeFiles.push(`${root}/${child}`);
    }
  };
  walkRoot('');
};
collectDualRuntime('apps/cli/src');
for (const name of readdirSync('packages')) {
  if (statSync(join('packages', name)).isDirectory() && existsSync(join('packages', name, 'src'))) {
    collectDualRuntime(`packages/${name}/src`);
  }
}

for (const fullPath of dualRuntimeFiles) {
  const code = stripComments(readFileSync(fullPath, 'utf8'));
  const bunApi = /\bBun\s*\./u.exec(code);
  if (bunApi) {
    fail(`${fullPath} 使用 Bun 专属 API「${bunApi[0]}」(双运行时面只准 node:/Web 标准 API)`);
  }
  const metaDir = /\bimport\.meta\.dir(?!name)/u.exec(code);
  if (metaDir) {
    fail(`${fullPath} 使用 import.meta.dir(须归一为 import.meta.dirname)`);
  }
}
if (dualRuntimeFiles.length === 0) fail('双运行时面扫描未找到任何文件(路径失效)');

console.log(
  `core-purity: r3 contract ok (${String(files.length)} core files, ${String(dualRuntimeFiles.length)} dual-runtime files scanned)`,
);
