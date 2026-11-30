# Design: 从基线重建三方结果，而不是给画布打补丁

遵守 `core-zero-io`、`studio-production-hygiene`、`cli-dual-runtime`。内部仍可用 base / ours / theirs；生产界面禁止这些词。

## 根因（不要在「去掉」分支打补丁）

签名是 `(from, event, guard, to)`。画布把守卫从「门禁全绿」改成「验收条件-门禁」时：

| 相对 base | 画布 | 文件（未改 = base） |
| --- | --- | --- |
| 新签名 | 有 | 无 |
| 旧签名 | 无 | 有 |

今天 `buildSyncItems` 把它拆成两条「仅画布」：加上新边、去掉旧边。去掉那条的文件侧是空的——尽管文件里还有旧边。`oursRemoved` 循环**只在文件仍持有该签名时**才生成「去掉」项，却把 `theirsPresent` 设为 false。

`applySyncPicks` 从 `draft.current`（画布已去掉旧边、已加上新边）开始：

- 选文件 + 加上新边 → 删掉新边（对）
- 选文件 + 去掉旧边 → 因 `labelOurs` 是「去掉」且没有 `theirsTransition`，什么都不做

两条边都没了。E3/E4。随后仍刷新了 `baseHashes`，冲突条不再出现，残图被当成已对齐。

在「去掉 + 选文件」里补一次 `addTransition(base)` 能挡住这一次，但同类问题还在：任意「画布删了、文件还在」只要从 current 上做差量都补不回来。根上应换成 **3-way 现值 + 从 baseline 重建**。

```mermaid
flowchart LR
  base[公共基线]
  ours[画布现值]
  theirs[文件现值]
  picks[每条勾选]
  out[新的 current]
  base --> out
  ours --> picks
  theirs --> picks
  picks --> out
```

## D1 条目：比现值，不比「相对 base 的差量空位」

配对键 `(from, event, to)`（含 `to`，避免同事件不同到达被捏成一条）。

对每条配对看 ours / theirs **现在**有没有、守卫是什么。base 只用来算 defaultPick 和「谁动过」：

| 画布现值 | 文件现值 | 展示 | 默认勾选 |
| --- | --- | --- | --- |
| 新守卫 | 旧守卫（可等于 base） | 两侧都写出完整边句 | 仅画布相对 base 动过 → 画布；仅文件动过 → 文件；两侧都动且不同 → 不默认 |
| 有 | 无 | 文件侧「没有」仅当文件**当前**确无此边 | 画布 |
| 无 | 有 | 画布「去掉…」，文件侧是文件那条边，**禁止空** | 画布（本会话改过时） |

禁止：文件当前仍有该边时，文件侧文案为「没有」。

`applySyncPicks`：

1. `next = clone(baseline)`（无基线则空图）。
2. 先拷入「未进入待勾选列表」的状态/边（三方一致的部分）。
3. 再按 picks 写入该项选中侧的有无与载荷。
4. 全选文件 ⇒ `current` 转移签名集合与磁盘重解析相等。
5. 不得在第 4 条不成立时更新该文件 `baseHashes`。

both / 同签名禁止 both 保持 r164。

## D2 隔次打开 vs 正在改图

| | 正在改图 | 隔次打开 |
| --- | --- | --- |
| 判据 | 本会话 `dirtyState`（init 之后有画布写入）且哈希前进 | 启动时哈希前进，本会话尚未动手 |
| 文案 | 维持 r165 | 「仓库里的规格已经更新。本地还有上次没写回的画布草稿。」 |
| 默认 | 留画布 | 用文件 |
| 确认 | 「本画布 / 文件」预填，「做完了」提交 | 「用现在的文件」一次提交等价全选文件 + 做完了；「接着改上次的草稿」关闭条并留画布，只刷新哈希以免反复打断 |

无待勾选语义条目（只有哈希过期）→ 不弹条，只刷新 `baseHashes`。

世界线仍可拍「刚才在画布上的版本」，隔次打开选文件后可从该格反悔。

## D3 本地时间与折叠

存储：ISO-8601 UTC，经 `nowIso` 注入。

展示：`formatStudioDateTime(iso, timeZone, locale)` 纯函数，输出必须含**本地日期**、时刻、时区或偏移（例如 `2026-11-30 14:11 UTC+8`）。禁止 `createdAt.slice(11, 19)`。

`partitionTimelineEntries(entries, nowIso, timeZone)`：

- `recent`：浏览器用时区下，含今天在内共 7 个本地日历日
- `older`：其余仍保留的格子，UI 默认折叠为「更早」，可展开

`pruneTimelineEntries(timeline, nowIso, { retainDays: 30, headId })`：

- 保留：当前 head、其祖先链、以及本地日历 30 天内的格子
- 可删：更早且不在祖先链上的分叉
- 不把用户新提交截成「只留 N 格」；r146 追加语义不变

活动条、冲突快照格用同一格式化函数。
