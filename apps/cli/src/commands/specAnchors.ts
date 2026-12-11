/** Map validation anchors (`<capability>/...`) back to the longest matching capability id. */
export function capabilityForAnchor(
  anchor: string,
  capabilities: readonly string[],
): string | null {
  let best: string | null = null;
  for (const cap of capabilities) {
    if (anchor === cap || anchor.startsWith(`${cap}/`)) {
      if (best === null || cap.length > best.length) best = cap;
    }
  }
  return best;
}
