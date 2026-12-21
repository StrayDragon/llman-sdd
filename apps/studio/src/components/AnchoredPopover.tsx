import { autoUpdate, useFloating, type Placement } from '@floating-ui/react-dom';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import {
  buildFloatingMiddleware,
  toVirtualElement,
  type VirtualAnchorRect,
} from './floatingPosition.ts';

export type { VirtualAnchorRect };

export const FLOATING_Z_INDEX = {
  popover: 48,
  confirm: 70,
  contextMenu: 79,
} as const;

export type FloatingLayer = keyof typeof FLOATING_Z_INDEX;

export type AnchoredPopoverAnchorProps =
  | {
      anchorRef: RefObject<HTMLElement | null>;
      anchorEl?: HTMLElement | null;
      virtualRect?: VirtualAnchorRect | null;
    }
  | {
      anchorRef?: RefObject<HTMLElement | null>;
      anchorEl: HTMLElement | null;
      virtualRect?: VirtualAnchorRect | null;
    }
  | {
      anchorRef?: RefObject<HTMLElement | null>;
      anchorEl?: HTMLElement | null;
      virtualRect: VirtualAnchorRect | null;
    };

export type AnchoredPopoverProps = AnchoredPopoverAnchorProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placement?: Placement;
  fallbackPlacements?: readonly Placement[];
  flipCrossAxis?: boolean;
  fallbackStrategy?: 'bestFit' | 'initialPlacement';
  shiftMainAxis?: boolean;
  offsetPx?: number;
  viewportPadding?: number;
  maxHeightCap?: number;
  layer?: FloatingLayer;
  backdrop?: boolean;
  backdropClassName?: string;
  className?: string;
  style?: CSSProperties;
  role?: string;
  ariaLabel?: string;
  ariaModal?: boolean;
  dataTestId?: string;
  closeOnOutsideClick?: boolean;
  closeOnEscape?: boolean;
  children: ReactNode;
};

export function AnchoredPopover({
  open,
  onOpenChange,
  anchorRef,
  anchorEl,
  virtualRect,
  placement = 'bottom-start',
  fallbackPlacements,
  flipCrossAxis = true,
  fallbackStrategy = 'bestFit',
  shiftMainAxis = true,
  offsetPx = 8,
  viewportPadding = 12,
  maxHeightCap,
  layer = 'popover',
  backdrop = false,
  backdropClassName = '',
  className = '',
  style,
  role,
  ariaLabel,
  ariaModal,
  dataTestId,
  closeOnOutsideClick = true,
  closeOnEscape = true,
  children,
}: AnchoredPopoverProps) {
  const fallbackKey = fallbackPlacements?.join(',') ?? '';

  const middleware = useMemo(
    () =>
      buildFloatingMiddleware({
        offsetPx,
        viewportPadding,
        fallbackPlacements:
          fallbackKey.length > 0 ? (fallbackKey.split(',') as Placement[]) : undefined,
        flipCrossAxis,
        fallbackStrategy,
        shiftMainAxis,
        maxHeightCap,
        applySize: true,
      }),
    [
      offsetPx,
      viewportPadding,
      fallbackKey,
      flipCrossAxis,
      fallbackStrategy,
      shiftMainAxis,
      maxHeightCap,
    ],
  );

  const { refs, floatingStyles, isPositioned } = useFloating({
    open,
    placement,
    strategy: 'fixed',
    middleware,
    whileElementsMounted: autoUpdate,
  });

  const vLeft = virtualRect?.left;
  const vTop = virtualRect?.top;
  const vRight = virtualRect?.right;
  const vBottom = virtualRect?.bottom;

  useLayoutEffect(() => {
    if (!open) return;
    if (
      vLeft !== undefined &&
      vTop !== undefined &&
      vRight !== undefined &&
      vBottom !== undefined
    ) {
      refs.setReference(
        toVirtualElement({ left: vLeft, top: vTop, right: vRight, bottom: vBottom }),
      );
      return;
    }
    if (anchorEl) {
      refs.setReference(anchorEl);
      return;
    }
    if (anchorRef?.current) {
      refs.setReference(anchorRef.current);
    }
  }, [open, anchorRef, anchorEl, vLeft, vTop, vRight, vBottom, refs]);

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent): void => {
      if (backdrop || !closeOnOutsideClick) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (refs.floating.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onOpenChangeRef.current(false);
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!closeOnEscape) return;
      if (event.key === 'Escape') {
        onOpenChangeRef.current(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, backdrop, closeOnOutsideClick, closeOnEscape, anchorRef, anchorEl, refs.floating]);

  if (!open || typeof document === 'undefined') return null;

  const zIndex = FLOATING_Z_INDEX[layer];

  return createPortal(
    <>
      {backdrop && (
        <div
          className={`fixed inset-0 ${backdropClassName}`.trim()}
          style={{ zIndex: zIndex - 1 }}
          onClick={() => onOpenChange(false)}
          onContextMenu={(event) => {
            event.preventDefault();
            onOpenChange(false);
          }}
          aria-hidden="true"
        />
      )}
      <div
        ref={refs.setFloating}
        role={role}
        aria-label={ariaLabel}
        aria-modal={ariaModal}
        data-testid={dataTestId}
        className={`studio-float ${className}`.trim()}
        style={{
          ...floatingStyles,
          zIndex,
          opacity: isPositioned ? 1 : 0,
          pointerEvents: isPositioned ? undefined : 'none',
          ...style,
        }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
