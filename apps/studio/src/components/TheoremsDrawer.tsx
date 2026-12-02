// Read-only right-anchor Human Theorems drawer (studio-web r162).
//
// Pure presentation: it never writes a theorem file and never offers a mutation
// action. Humans edit theorems through the CLI (`llman-sdd theorem edit <id>`),
// which is why the footer prints that exact command. No emoji, no window.prompt.
import { useMemo, useState } from 'react';

import { useStudioStore } from '../store/studioStore.ts';

const LOCK_LABEL: Record<string, string> = {
  strong: 'OS 强锁',
  weak: '弱只读',
  none: '未加锁',
};

const STATE_LABEL: Record<string, string> = {
  S0_ABSENT: '未启用',
  S1_EMPTY: '空目录',
  S2_LOCKED_STRONG: '已强锁',
  S3_LOCKED_WEAK: '弱只读降级',
  S4_UNLOCKED: '未加锁',
  S5_SPLIT_BRAIN: '裂脑或野文件',
  S6_SCHEMA_INVALID: '格式损坏',
  S7_LEGACY_CONFLICT: '旧版待迁',
  S8_UNSUPPORTED_FS: '环境不支持强锁',
};

export function TheoremsDrawer() {
  const { theoremsOpen, theorems, theoremProtectionSummary, setTheoremsOpen } = useStudioStore();
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return theorems;
    return theorems.filter((theorem) => {
      const haystack = [
        theorem.id,
        theorem.title,
        theorem.statement,
        theorem.rationale,
        ...(theorem.scope ?? []),
        ...(theorem.tags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [theorems, query]);

  if (!theoremsOpen) return null;

  const stateLabel =
    STATE_LABEL[theoremProtectionSummary.stateCode] ?? theoremProtectionSummary.stateCode;

  return (
    <aside
      aria-label="人类定理抽屉"
      className="studio-island fixed right-3 top-14 bottom-3 w-[380px] z-30 flex flex-col text-xs"
      style={{ color: 'var(--ink)' }}
    >
      <header
        className="flex items-center justify-between px-3 py-2 border-b"
        style={{ borderColor: 'var(--line)' }}
      >
        <span className="font-semibold truncate">人类定理（只读 · {theorems.length}）</span>
        <button
          type="button"
          onClick={() => setTheoremsOpen(false)}
          className="px-2 py-0.5 rounded cursor-pointer"
          style={{ background: 'var(--surface-subtle)' }}
        >
          关闭
        </button>
      </header>

      <div
        className="px-3 py-2 border-b text-[11px] flex flex-wrap gap-x-3 gap-y-1"
        style={{ borderColor: 'var(--line)' }}
      >
        <span>防护状态：{stateLabel}</span>
        <span>总数：{theoremProtectionSummary.total}</span>
        <span>强锁：{theoremProtectionSummary.strongLocked}</span>
        <span>弱锁：{theoremProtectionSummary.weakLocked}</span>
        <span>未锁：{theoremProtectionSummary.unlocked}</span>
      </div>

      <div className="px-3 py-2 border-b" style={{ borderColor: 'var(--line)' }}>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="筛选定理（id / 标题 / 正文 / 标签）"
          className="w-full px-2 py-1 rounded border text-xs"
          style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
        />
      </div>

      <div className="flex-1 overflow-auto px-3 py-2 flex flex-col gap-2">
        {visible.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>当前工作区未声明人类定理，或筛选无命中。</div>
        ) : (
          visible.map((theorem) => (
            <article
              key={theorem.id}
              className="rounded border p-2 flex flex-col gap-1"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px]">theorem:{theorem.id}</span>
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {theorem.severity} · {theorem.status} ·{' '}
                  {LOCK_LABEL[theorem.lockStrength] ?? theorem.lockStrength}
                </span>
              </div>
              <div className="font-medium">{theorem.title}</div>
              <div style={{ color: 'var(--text-secondary)' }}>{theorem.statement}</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                依据：{theorem.rationale}
              </div>
              {theorem.scope !== undefined && theorem.scope.length > 0 ? (
                <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                  scope: {theorem.scope.join(', ')}
                </div>
              ) : null}
              {theorem.verify !== undefined ? (
                <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                  verify: {theorem.verify.command}（{theorem.verify.timeout_sec}s）
                </div>
              ) : null}
              <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                {theorem.filePath}
              </div>
            </article>
          ))
        )}
      </div>

      <footer
        className="px-3 py-2 border-t text-[11px]"
        style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
      >
        人类编辑：llman-sdd theorem edit &lt;id&gt;（Agent 只读，禁止改写定理文件）
      </footer>
    </aside>
  );
}
