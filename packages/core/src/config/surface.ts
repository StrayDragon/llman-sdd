/**
 * `config` command surface: read-only overview. Skill install is `init --update`.
 */

import { loadConfig } from './load.ts';
import { enabledModuleIds, resolveModules } from './modules.ts';

/** Render the overview (schema, locale, specs, archive, modules). */
export function renderConfigOverview(source: string): string[] {
  const config = loadConfig(source);
  const archive = config.archive;
  const archiveConfigured =
    archive !== null && archive !== undefined && archive.strict_defer === true;
  const modulesLine =
    config.modules === null || config.modules === undefined
      ? '可选模块配置 (modules)：全部启用（缺省）'
      : `可选模块配置 (modules)：${enabledModuleIds(resolveModules(config)).join('、') || '无（全部关闭）'}`;
  return [
    `schema：${config.schema}`,
    `语言：${config.locale}`,
    `规格 (specs)：${config.specs ? '开启' : '关闭'}`,
    `归档：${archiveConfigured ? '已配置' : '默认'}`,
    modulesLine,
  ];
}
