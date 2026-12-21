import {
  computePosition,
  flip,
  offset,
  shift,
  size,
  type Middleware,
  type Placement,
  type Platform,
  type VirtualElement,
} from '@floating-ui/react-dom';

export interface VirtualAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FloatingBoxSize {
  width: number;
  height: number;
}

export interface FloatingPositionOptions {
  offsetPx?: number;
  viewportPadding?: number;
  fallbackPlacements?: readonly Placement[];
  flipCrossAxis?: boolean;
  fallbackStrategy?: 'bestFit' | 'initialPlacement';
  shiftMainAxis?: boolean;
  maxHeightCap?: number;
  applySize?: boolean;
}

export const CONFIRM_POPOVER_PLACEMENT: Placement = 'right-start';

export const CONFIRM_POPOVER_FLOATING_OPTIONS: Readonly<
  Omit<FloatingPositionOptions, 'applySize'>
> = {
  offsetPx: 8,
  viewportPadding: 12,
  fallbackPlacements: ['left-start', 'bottom-start', 'top-start'],
  flipCrossAxis: false,
  fallbackStrategy: 'initialPlacement',
  shiftMainAxis: true,
  maxHeightCap: 420,
};

export function toVirtualElement(rect: VirtualAnchorRect): VirtualElement {
  const width = Math.max(0, rect.right - rect.left);
  const height = Math.max(0, rect.bottom - rect.top);
  return {
    getBoundingClientRect: () => ({
      x: rect.left,
      y: rect.top,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width,
      height,
      toJSON: () => ({}),
    }),
  };
}

export function buildFloatingMiddleware(opts: FloatingPositionOptions = {}): Middleware[] {
  const offsetPx = opts.offsetPx ?? 8;
  const viewportPadding = opts.viewportPadding ?? 12;
  const flipCrossAxis = opts.flipCrossAxis ?? true;
  const fallbackStrategy = opts.fallbackStrategy ?? 'bestFit';
  const shiftMainAxis = opts.shiftMainAxis ?? true;
  const applySize = opts.applySize ?? true;
  const maxHeightCap = opts.maxHeightCap;

  const list: Middleware[] = [
    offset(offsetPx),
    flip({
      padding: viewportPadding,
      crossAxis: flipCrossAxis,
      fallbackPlacements: opts.fallbackPlacements ? [...opts.fallbackPlacements] : undefined,
      fallbackStrategy,
    }),
    shift({
      padding: viewportPadding,
      mainAxis: shiftMainAxis,
      crossAxis: true,
    }),
  ];

  if (applySize) {
    list.push(
      size({
        padding: viewportPadding,
        apply({ availableWidth, availableHeight, elements }) {
          const maxWidth = Math.max(0, Math.floor(availableWidth));
          const rawHeight = Math.max(0, Math.floor(availableHeight));
          const maxHeight = maxHeightCap ? Math.min(maxHeightCap, rawHeight) : rawHeight;
          elements.floating.style.maxWidth = `${String(maxWidth)}px`;
          elements.floating.style.maxHeight = `${String(maxHeight)}px`;
        },
      }),
    );
  }

  return list;
}

export async function computeAnchoredPosition(input: {
  anchor: VirtualAnchorRect;
  panel: FloatingBoxSize;
  viewport: FloatingBoxSize;
  placement?: Placement;
  options?: Omit<FloatingPositionOptions, 'applySize'>;
}): Promise<{ left: number; top: number; placement: Placement }> {
  const { anchor, panel, viewport, placement = 'bottom-start', options } = input;
  const reference = toVirtualElement(anchor);
  const floatingEl = {} as HTMLElement;
  const headlessPlatform: Platform = {
    getElementRects: () => ({
      reference: reference.getBoundingClientRect(),
      floating: { x: 0, y: 0, width: panel.width, height: panel.height },
    }),
    getClippingRect: () => ({ x: 0, y: 0, width: viewport.width, height: viewport.height }),
    getDimensions: () => ({ width: panel.width, height: panel.height }),
    getDocumentElement: () => ({}) as HTMLElement,
    getOffsetParent: () => ({}) as Window,
    getClientRects: () => [reference.getBoundingClientRect()],
    getScale: () => ({ x: 1, y: 1 }),
    convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => rect,
    isElement: () => false,
    isRTL: () => false,
  };
  const result = await computePosition(reference, floatingEl, {
    placement,
    strategy: 'fixed',
    middleware: buildFloatingMiddleware({ ...options, applySize: false }),
    platform: headlessPlatform,
  });
  return {
    left: result.x,
    top: result.y,
    placement: result.placement,
  };
}
