import {
  chmodSync,
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

import {
  DEFAULT_LOCALE,
  addReq,
  addScenario,
  buildUnboundFeed,
  detectScenarioRenames,
  formatLlmanspecAnchor,
  insertAnchorCommentIdempotent,
  planAnchorSyncRewrites,
  resolveAnchorTarget,
  type AnchorSyncMapInput,
  nextReqId,
  resolveReq,
  scaffoldSpec,
  TRANSITIONS_INTROSPECTION,
  type UnboundFeed,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  addReportOutputOptions,
  addSpecDirOption,
  assertModuleEnabledForWrite,
  CliError,
  loadCliConfig,
  loadRootSpecEntries,
  emitReport,
  noteDisabledModuleRead,
  resolveCommandRoot,
  resolveRootSpecsDir,
  resolveOutMode,
  type CliContext,
} from '../cli-shared.ts';
import { collectWorkspaceAnchorFiles, loadSpecEntriesAtGitRef } from '../workspaceAnchors.ts';

export function registerSpec(program: Command, ctx: CliContext): void {
  let atomicWriteSeq = 0;

  function removeQuietly(path: string): void {
    try {
      rmSync(path, { force: true });
    } catch {
      return;
    }
  }

  function chmodQuietly(path: string, mode: number): void {
    try {
      chmodSync(path, mode);
    } catch {
      return;
    }
  }

  function writeFileAtomic(path: string, content: string): void {
    atomicWriteSeq += 1;
    let mode: number | undefined;
    try {
      mode = statSync(path).mode & 0o7777;
    } catch {
      mode = undefined;
    }
    const tmp = `${path}.tmp.${String(process.pid)}.${String(atomicWriteSeq)}`;
    try {
      writeFileSync(tmp, content, { encoding: 'utf8', mode });
      if (mode !== undefined) chmodQuietly(tmp, mode);
      renameSync(tmp, path);
    } catch {
      removeQuietly(tmp);
      throw new CliError(`无法写入目标文件：${path}`);
    }
  }

  function hasUnclosedFrontmatter(path: string, content: string): boolean {
    const ext = extname(path).toLowerCase();
    if (ext !== '.md' && ext !== '.markdown' && ext !== '.mdx' && ext !== '.astro') return false;
    const lines = content.split(/\r?\n/u);
    if (lines[0]?.trim() !== '---') return false;
    return !lines.some((line, idx) => idx > 0 && line.trim() === '---');
  }

  const spec = program.command('spec').description('Spec authoring helpers');

  const skeleton = spec
    .command('new')
    .description('Generate a single-track spec skeleton for a capability')
    .argument('<capability>')
    .option('--force', 'overwrite an existing spec file');
  addSpecDirOption(skeleton);
  skeleton.action((capability: string, options: { force?: boolean; directory?: string }) => {
    assertModuleEnabledForWrite(resolveCommandRoot(ctx, options.directory), 'specs');
    const locale =
      loadCliConfig(resolveCommandRoot(ctx, options.directory))?.locale ?? DEFAULT_LOCALE;
    const specsDir = resolveRootSpecsDir(options.directory, ctx.io);
    const path = join(specsDir, `${capability}.feature`);
    if (!options.force && existsSync(path)) {
      throw new CliError(`spec already exists: ${path} (use --force to overwrite)`);
    }
    const written = scaffoldSpec(ctx.io, specsDir, capability, locale, {
      force: options.force,
    });
    console.log(`已写入 ${written}`);
  });

  const nextReq = spec
    .command('next-req-id')
    .description('Allocate the next global req id (max in use + 1, rN)');
  addReportOutputOptions(nextReq, { outputHint: 'json {reqId}; toon default' });
  addSpecDirOption(nextReq);
  nextReq.action(
    (options: { json?: boolean; output?: string; compactJson?: boolean; directory?: string }) => {
      const reqId = nextReqId(ctx.io, resolveRootSpecsDir(options.directory, ctx.io));
      emitReport({ reqId }, options, () => reqId);
    },
  );

  const addReqCmd = spec
    .command('add-req')
    .alias('add-requirement')
    .description('Append a 规则: block (with @req handle) to a capability spec')
    .argument('<capability>')
    .argument('<req_id>')
    .requiredOption('--title <title>', 'rule title')
    .requiredOption(
      '--statement <statement>',
      'rule statement (free text; multiple lines via \\n)',
    );
  addSpecDirOption(addReqCmd);
  addReqCmd.action(
    (
      capability: string,
      reqId: string,
      options: { title: string; statement: string; directory?: string },
    ) => {
      assertModuleEnabledForWrite(resolveCommandRoot(ctx, options.directory), 'specs');
      const io = ctx.io;
      const path = addReq(
        io,
        resolveRootSpecsDir(options.directory, ctx.io),
        loadRootSpecEntries(options.directory, ctx.io),
        {
          capability,
          reqId,
          title: options.title,
          statement: options.statement,
        },
      );
      console.log(path);
    },
  );

  const addScenarioCmd = spec
    .command('add-scenario')
    .description('Insert a nested 场景: under the named rule in a spec')
    .argument('<capability>')
    .argument('<req_id>')
    .argument('<scenario_id>')
    .option('--given <given>', 'Given step (optional)')
    .requiredOption('--when <when>', 'When step')
    .requiredOption('--then <then>', 'Then step')
    .option('--emit-anchor', 'emit the canonical @llmanspec:req: anchor snippet after adding');
  addSpecDirOption(addScenarioCmd);
  addScenarioCmd.action(
    (
      capability: string,
      reqId: string,
      scenarioId: string,
      options: {
        given?: string;
        when: string;
        then: string;
        emitAnchor?: boolean;
        directory?: string;
      },
    ) => {
      assertModuleEnabledForWrite(resolveCommandRoot(ctx, options.directory), 'specs');
      const io = ctx.io;
      if (/["\r\n]/u.test(scenarioId)) {
        throw new CliError('场景名不能包含双引号或换行', 2);
      }
      const path = addScenario(
        io,
        resolveRootSpecsDir(options.directory, ctx.io),
        loadRootSpecEntries(options.directory, ctx.io),
        {
          capability,
          reqId,
          scenarioId,
          given: options.given,
          when: options.when,
          thenText: options.then,
        },
      );
      console.log(path);
      if (options.emitAnchor === true) {
        console.log(formatLlmanspecAnchor(reqId, scenarioId));
      }
    },
  );

  const resolveReqCmd = spec
    .command('resolve-req')
    .description('Resolve an rN to its capability and statement')
    .argument('<req_id>');
  addSpecDirOption(resolveReqCmd);
  resolveReqCmd.action((reqId: string, options: { directory?: string }) => {
    noteDisabledModuleRead(resolveCommandRoot(ctx, options.directory), 'specs');
    const resolved = resolveReq(loadRootSpecEntries(options.directory, ctx.io), reqId);
    if (resolved === null) {
      throw new CliError(`req id not found: ${reqId}`);
    }
    console.log(`需求 id：${resolved.reqId}`);
    console.log(`所属规格 (spec)：${resolved.capability}`);
    console.log(`标题：${resolved.title}`);
    console.log(`描述：${resolved.statement.replaceAll('\n', ' ')}`);
    console.log('验证入口：');
    for (const h of resolved.harness) console.log(`  - ${h}`);
  });

  const transitions = spec
    .command('transitions')
    .description('Show transition-table validation rules: alias families, tags, gates');
  addSpecDirOption(transitions);
  transitions.action((options: { directory?: string }) => {
    if (options.directory !== undefined) resolveCommandRoot(ctx, options.directory);
    const info = TRANSITIONS_INTROSPECTION;
    console.log(info.note);
    console.log('列定义：');
    for (const [role, fam] of Object.entries(info.columnFamilies)) {
      console.log(`  ${role}: ${fam.required.join(' | ')}`);
      if (fam.optional.length > 0) console.log(`    可选列：${fam.optional.join(' | ')}`);
    }
    console.log(`发现规则：${info.discovery}`);
    console.log('标签：');
    for (const t of info.tags) console.log(`  ${t.tag} — ${t.semantics}`);
    console.log('门禁：');
    for (const g of info.gates) console.log(`  - ${g}`);
  });

  const unbound = spec
    .command('unbound')
    .description('List unbound requirements (no runnable nested scenario) for implementation')
    .option('--limit <N>', 'max entries to return (default 1; 0 = all)');
  addReportOutputOptions(unbound);
  addSpecDirOption(unbound);
  unbound.action(
    (options: {
      limit?: string;
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      const raw = options.limit ?? '1';
      if (!/^\d+$/u.test(raw)) {
        throw new CliError(`invalid --limit: ${raw} (non-negative integer)`, 2);
      }
      const limit = Number(raw);
      noteDisabledModuleRead(
        resolveCommandRoot(ctx, options.directory),
        'specs',
        resolveOutMode(options.output, options.json, options.compactJson),
      );
      const feed: UnboundFeed = buildUnboundFeed(
        loadRootSpecEntries(options.directory, ctx.io),
        limit,
      );
      emitReport(feed, options, () => {
        const lines = [`spec unbound: ${feed.returned} shown of ${feed.total} total`];
        for (const r of feed.requirements) {
          lines.push(`  - [${r.reqId}] ${r.featurePath} :: ${r.title}`);
          for (const line of r.statement.split('\n')) lines.push(`      ${line}`);
        }
        if (feed.hint !== '') lines.push(feed.hint);
        return lines.join('\n');
      });
    },
  );

  const anchor = spec.command('anchor').description('Code @llmanspec:req: anchor helpers');

  const anchorAdd = anchor
    .command('add')
    .description('Emit or idempotently insert a @llmanspec:req: comment anchor')
    .argument('<req_id>')
    .option('--scene <title>', 'optional scenario title under the requirement')
    .option('--file <path>', 'target source file to insert the anchor comment idempotently');
  addSpecDirOption(anchorAdd);
  anchorAdd.action(
    (reqId: string, options: { scene?: string; file?: string; directory?: string }) => {
      if (options.file !== undefined) {
        assertModuleEnabledForWrite(resolveCommandRoot(ctx, options.directory), 'specs');
      }
      const entries = loadRootSpecEntries(options.directory, ctx.io);
      if (options.scene !== undefined && /["\r\n]/u.test(options.scene)) {
        throw new CliError('场景名不能包含双引号或换行', 2);
      }
      const checked = resolveAnchorTarget(entries, reqId, options.scene ?? null);
      if (!checked.ok) {
        if (checked.reason === 'missing_req') {
          throw new CliError(`需求 ${reqId} 不存在于当前规格`);
        }
        throw new CliError(`需求 ${reqId} 下不存在场景「${options.scene ?? ''}」`);
      }
      if (options.file === undefined) {
        console.log(formatLlmanspecAnchor(reqId, options.scene ?? null));
        return;
      }
      const rootDir = resolveCommandRoot(ctx, options.directory);
      const linkPath = resolve(rootDir, options.file);
      const linkRel = relative(rootDir, linkPath);
      if (linkRel.startsWith('..') || isAbsolute(linkRel)) {
        throw new CliError(`目标文件必须位于工作区内：${options.file}`, 2);
      }
      if (!existsSync(linkPath)) {
        throw new CliError(`目标文件不存在：${linkPath}`);
      }
      let targetPath = linkPath;
      try {
        targetPath = realpathSync(linkPath);
      } catch {
        throw new CliError(`无法解析目标文件路径：${options.file}`);
      }
      const rel = relative(rootDir, targetPath);
      if (rel.startsWith('..') || isAbsolute(rel)) {
        throw new CliError(`目标文件（含符号链接解析）必须位于工作区内：${options.file}`, 2);
      }
      let stat;
      try {
        stat = statSync(targetPath);
      } catch {
        throw new CliError(`无法读取目标文件：${targetPath}`);
      }
      if (!stat.isFile()) {
        throw new CliError(`目标不是可读文件：${targetPath}`);
      }
      let buf: Buffer;
      try {
        buf = readFileSync(targetPath);
      } catch {
        throw new CliError(`无法读取目标文件：${targetPath}`);
      }
      if (buf.includes(0)) {
        throw new CliError(`目标文件为二进制，不支持写入锚点：${options.file}`);
      }
      const current = buf.toString('utf8');
      if (hasUnclosedFrontmatter(targetPath, current)) {
        throw new CliError(
          `目标 Markdown 的 YAML frontmatter 未闭合，拒绝插入锚点：${options.file}`,
        );
      }
      const result = insertAnchorCommentIdempotent(
        targetPath,
        current,
        reqId,
        options.scene ?? null,
      );
      if (result === null) {
        throw new CliError(`不支持为该文件类型写入锚点：${options.file}`);
      }
      if (result.changed) {
        writeFileAtomic(targetPath, result.content);
        console.log(`已写入代码锚点 ${result.comment} → ${options.file}`);
      } else {
        console.log(`代码锚点已存在（零改动）：${options.file}`);
      }
    },
  );

  const anchorSync = anchor
    .command('sync')
    .description('Sync renamed scenario @llmanspec:req: anchors across workspace files')
    .requiredOption('--since <ref>', 'git ref to compare spec scenario titles against')
    .option('--dry-run', 'preview planned anchor rewrites without writing files')
    .option(
      '--map <mapping>',
      'explicit rename mapping (<old>=<new> or <reqId>#<old>=<new>); repeatable',
      (val: string, prev: string[]) => [...prev, val],
      [] as string[],
    );
  addReportOutputOptions(anchorSync);
  addSpecDirOption(anchorSync);
  anchorSync.action(
    (options: {
      since: string;
      dryRun?: boolean;
      map: string[];
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      const rootDir = resolveCommandRoot(ctx, options.directory);
      if (options.dryRun !== true) assertModuleEnabledForWrite(rootDir, 'specs');
      const parsedMaps: AnchorSyncMapInput[] = [];
      for (const item of options.map) {
        const eq = item.indexOf('=');
        if (eq <= 0 || eq === item.length - 1) {
          throw new CliError(`无效的 --map 映射（需为 old=new 或 rN#old=new）：${item}`, 2);
        }
        const left = item.slice(0, eq).trim();
        const newScene = item.slice(eq + 1).trim();
        const hash = left.indexOf('#');
        if (hash > 0 && /^r\d+$/u.test(left.slice(0, hash))) {
          parsedMaps.push({
            reqId: left.slice(0, hash),
            oldScene: left.slice(hash + 1).trim(),
            newScene,
          });
        } else {
          parsedMaps.push({ oldScene: left, newScene });
        }
      }
      const globalOld = new Set<string>();
      const reqOld = new Set<string>();
      for (const m of parsedMaps) {
        if (m.oldScene === '' || m.newScene === '') {
          throw new CliError('--map 的旧场景与新场景均不能为空', 2);
        }
        if (/["\r\n]/u.test(m.oldScene) || /["\r\n]/u.test(m.newScene)) {
          throw new CliError('--map 的场景名不能包含双引号或换行', 2);
        }
        if (m.reqId === undefined) {
          if (globalOld.has(m.oldScene)) {
            throw new CliError(`--map 冲突：同一旧场景被映射多次（${m.oldScene}）`, 2);
          }
          globalOld.add(m.oldScene);
        } else {
          const key = `${m.reqId}\u0000${m.oldScene}`;
          if (reqOld.has(key)) {
            throw new CliError(`--map 冲突：同一旧场景被映射多次（${m.reqId}#${m.oldScene}）`, 2);
          }
          reqOld.add(key);
        }
      }
      for (const m of parsedMaps) {
        if (m.reqId !== undefined && globalOld.has(m.oldScene)) {
          throw new CliError(
            `--map 冲突：'${m.reqId}#${m.oldScene}' 与无 reqId 的 '${m.oldScene}' 指向同一旧场景`,
            2,
          );
        }
      }

      const baseSpecs = loadSpecEntriesAtGitRef(rootDir, options.since);
      const currentSpecs = loadRootSpecEntries(options.directory, ctx.io);
      const detected = detectScenarioRenames(baseSpecs, currentSpecs, parsedMaps);
      const cfg = loadCliConfig(rootDir)?.specs?.anchors ?? null;
      const files = collectWorkspaceAnchorFiles(rootDir, {
        roots: cfg?.roots ?? null,
        ignore: cfg?.ignore ?? null,
      });
      const rewrites = planAnchorSyncRewrites(files, detected.pairs);
      const unmatchedMaps = parsedMaps.filter((m) => {
        return !detected.pairs.some(
          (pair) =>
            pair.source === 'map' &&
            pair.oldScene === m.oldScene &&
            (m.reqId === undefined || pair.reqId === m.reqId),
        );
      });

      if (options.dryRun !== true) {
        for (const rw of rewrites) {
          writeFileAtomic(resolve(rootDir, rw.file), rw.nextContent);
        }
      }

      const payload = {
        since: options.since,
        dryRun: options.dryRun === true,
        pairs: detected.pairs,
        ambiguous: detected.ambiguous,
        removedOnly: detected.removedOnly,
        unmatchedMaps,
        rewrites: rewrites.map((rw) => ({
          file: rw.file,
          changes: rw.changes,
        })),
      };

      emitReport(payload, options, () => {
        const lines: string[] = [];
        const modeLabel = options.dryRun === true ? '预演，--dry-run 零写盘' : '已同步';
        const totalChanges = rewrites.reduce((sum, rw) => sum + rw.changes.length, 0);
        lines.push(
          `spec anchor sync（${modeLabel}）：${rewrites.length} 个文件，${totalChanges} 处锚点`,
        );
        for (const rw of rewrites) {
          for (const ch of rw.changes) {
            lines.push(`  - ${rw.file}:${ch.line} [${ch.reqId}] ${ch.oldScene} → ${ch.newScene}`);
          }
        }
        for (const amb of detected.ambiguous) {
          lines.push(
            `[WARNING] 歧义跳过（ambiguous）[${amb.reqId}]：删除 [${amb.removed.join(', ')}]，新增 [${amb.added.join(', ')}]；请传 --map "${amb.reqId}#<旧名>=<新名>"`,
          );
        }
        for (const rem of detected.removedOnly) {
          lines.push(
            `[INFO] 仅删除场景（removed）[${rem.reqId}]：[${rem.removed.join(', ')}]，未改写，交由 validate --anchors 告警`,
          );
        }
        for (const m of unmatchedMaps) {
          lines.push(
            `[WARNING] --map 未命中任何锚点：${m.reqId === undefined ? '' : `${m.reqId}#`}${m.oldScene}=${m.newScene}`,
          );
        }
        return lines.join('\n');
      });
    },
  );
}
