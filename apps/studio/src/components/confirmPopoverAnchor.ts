/** Pure edge-avoiding anchor for the Worldline head-switch confirmation popover (studio-web r197). */

export interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PopoverPanelSize {
  width: number;
  height: number;
}

export interface PopoverViewportSize {
  width: number;
  height: number;
}

export type ConfirmPopoverPlacement = 'right' | 'left' | 'below' | 'above' | 'clamped';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Prefer right, then left, then below, then above; clamp the fallback inside the viewport. */
export function anchorConfirmPopover(input: {
  anchor: AnchorRect;
  panel: PopoverPanelSize;
  viewport: PopoverViewportSize;
  gap?: number;
  margin?: number;
}): { left: number; top: number; placement: ConfirmPopoverPlacement } {
  const gap = input.gap ?? 8;
  const margin = input.margin ?? 12;
  const { anchor, panel, viewport } = input;
  const maxLeft = Math.max(margin, viewport.width - panel.width - margin);
  const maxTop = Math.max(margin, viewport.height - panel.height - margin);

  const rightLeft = anchor.right + gap;
  if (rightLeft + panel.width <= viewport.width - margin) {
    return {
      left: rightLeft,
      top: clamp(anchor.top, margin, maxTop),
      placement: 'right',
    };
  }

  const leftLeft = anchor.left - gap - panel.width;
  if (leftLeft >= margin) {
    return {
      left: leftLeft,
      top: clamp(anchor.top, margin, maxTop),
      placement: 'left',
    };
  }

  const belowTop = anchor.bottom + gap;
  if (belowTop + panel.height <= viewport.height - margin) {
    return {
      left: clamp(anchor.left, margin, maxLeft),
      top: belowTop,
      placement: 'below',
    };
  }

  const aboveTop = anchor.top - gap - panel.height;
  if (aboveTop >= margin) {
    return {
      left: clamp(anchor.left, margin, maxLeft),
      top: aboveTop,
      placement: 'above',
    };
  }

  return {
    left: clamp(rightLeft, margin, maxLeft),
    top: clamp(anchor.top, margin, maxTop),
    placement: 'clamped',
  };
}
