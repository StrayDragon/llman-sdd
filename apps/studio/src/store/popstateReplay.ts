import { parseStudioDeepLink, type StudioDeepLink } from '@llman-sdd/core/studio';

export interface PopStateLocation {
  search: string;
  hash: string;
}

export async function replayPopStateDeepLink(
  readLocation: () => PopStateLocation,
  load: () => Promise<boolean>,
  apply: (link: StudioDeepLink) => void,
): Promise<void> {
  const location = readLocation();
  const link = parseStudioDeepLink(location.search, location.hash);
  const ok = await load();
  if (!ok) return;
  const hasDeep = link.target !== 'default' || link.nest.length > 0 || link.focus !== null;
  if (hasDeep) apply(link);
}
