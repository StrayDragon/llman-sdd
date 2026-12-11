/**
 * `config` command surface: read-only overview. Skill install is `init --update`.
 */

import { loadConfig } from './load.ts';

/** Render the overview (schema, locale, specs, archive). */
export function renderConfigOverview(source: string): string[] {
  const config = loadConfig(source);
  const archive = config.archive;
  const archiveConfigured =
    archive !== null && archive !== undefined && archive.strict_defer === true;
  return [
    `schema：${config.schema}`,
    `语言：${config.locale}`,
    `规格 (specs)：${config.specs ? '开启' : '关闭'}`,
    `归档：${archiveConfigured ? '已配置' : '默认'}`,
  ];
}
