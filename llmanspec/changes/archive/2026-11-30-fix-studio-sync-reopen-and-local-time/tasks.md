# Tasks

> 验收 seam：① `applySyncPicks` 从 baseline 重建；画布改守卫 + 全选文件后签名集合等于磁盘，且不出现双侧皆无；② 隔次打开（会话未 dirty）默认用文件，无语义条目则静默刷哈希；③ 时间戳含本地日期与时区，世界线默认 7 日展开、30 日回收且保留 head 祖先。前后对比在 change 分支上相对 merge-base 测量。收口不列入任务。

- [x] T1 规格：`studio-core` r164 补「现值 + 从基线重建」场景；新增世界线时间格式与 30 日回收规则。`studio-web` 限定 r165 为会话内 dirty，新增隔次打开与本地日期/7 日折叠。`studio-cli` r167 补「全选文件后草稿与磁盘语义等价才刷哈希」。BDD 字面与步骤在本 change 内一起改。

- [x] T2 `[blocked-by: T1]` 纯域：`buildSyncItems` 按 `(from, event, to)` 对现值；`applySyncPicks` 从 baseline 重建；`formatStudioDateTime` / `partitionTimelineEntries` / `pruneTimelineEntries`（`nowIso`+`timeZone` 注入）。单测覆盖改守卫全选文件、画布删除文件仍在的边、静默无条目。

- [x] T3 `[blocked-by: T2]` Hub：`sync-apply` 全选文件后校验签名集合再写 `baseHashes`；不成立不刷哈希。CLI/BDD 覆盖。

- [x] T4 `[blocked-by: T2]` Web：本页未改图且有语义差则拍世界线并采用文件、不展开逐条冲突；本页已改图走 r165 两步；世界线本地日期与 7 日折叠。禁 `slice(11, 19)`。e2e：采用文件后不得变 E3/E4。
