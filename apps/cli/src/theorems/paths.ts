/**
 * Convert an absolute path to an instance-relative POSIX path, normalizing
 * Windows separators and a trailing slash on the instance root.
 */
export function toInstanceRelativePosixPath(root: string, absolute: string): string {
  const normalizedRoot = root.replace(/\\/gu, '/').replace(/\/+$/u, '');
  const normalized = absolute.replace(/\\/gu, '/');
  return normalized.startsWith(`${normalizedRoot}/`)
    ? normalized.slice(normalizedRoot.length + 1)
    : normalized;
}
