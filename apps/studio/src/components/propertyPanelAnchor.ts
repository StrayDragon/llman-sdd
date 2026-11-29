/**
 * Viewport-clamped anchor for the machine property panel (studio-web r179).
 * Places the panel beside a selected node/edge screen rect without panning the canvas.
 */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PanelSize {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface PanelAnchor {
  left: number;
  top: number;
}

const DEFAULT_GAP = 12;
const DEFAULT_MARGIN = 8;

export function anchorPropertyPanel(input: {
  focus: ScreenRect;
  viewport: ViewportSize;
  panel: PanelSize;
  gap?: number;
  margin?: number;
}): PanelAnchor {
  const gap = input.gap ?? DEFAULT_GAP;
  const margin = input.margin ?? DEFAULT_MARGIN;
  const { focus, viewport, panel } = input;
  const right = focus.x + focus.width + gap;
  const leftOf = focus.x - gap - panel.width;
  let left = right + panel.width <= viewport.width - margin ? right : leftOf;
  if (left < margin) left = margin;
  if (left + panel.width > viewport.width - margin) {
    left = Math.max(margin, viewport.width - margin - panel.width);
  }
  let top = focus.y;
  if (top + panel.height > viewport.height - margin) {
    top = viewport.height - margin - panel.height;
  }
  if (top < margin) top = margin;
  return { left, top };
}

export function clampPanelPosition(
  pos: PanelAnchor,
  viewport: ViewportSize,
  panel: PanelSize,
  margin = DEFAULT_MARGIN,
): PanelAnchor {
  let left = pos.left;
  let top = pos.top;
  if (left + panel.width > viewport.width - margin) {
    left = Math.max(margin, viewport.width - margin - panel.width);
  }
  if (left < margin) left = margin;
  if (top + panel.height > viewport.height - margin) {
    top = Math.max(margin, viewport.height - margin - panel.height);
  }
  if (top < margin) top = margin;
  return { left, top };
}

export function queryFocusScreenRect(kind: 'state' | 'edge', id: string): ScreenRect | null {
  const pick = (el: Element | null): ScreenRect | null => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) return null;
    return { x: r.x, y: r.y, width: Math.max(r.width, 1), height: Math.max(r.height, 1) };
  };
  if (kind === 'state') {
    return pick(document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`));
  }
  return (
    pick(document.querySelector(`[data-testid="studio-edge-${CSS.escape(id)}"]`)) ??
    pick(document.querySelector(`[data-edge-id="${CSS.escape(id)}"]`)) ??
    pick(document.querySelector(`.react-flow__edge[data-id="${CSS.escape(id)}"]`))
  );
}
