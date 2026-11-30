/**
 * Demo `startDragSession`: one window-level mouse session at a time.
 * Self-heals if the left button is released outside the window, on blur, or on contextmenu.
 */

export type DragMoveHandler = (event: MouseEvent) => void;
export type DragEndHandler = (cancelled: boolean) => void;

let activeDragCleanup: ((cancelled: boolean) => void) | null = null;
let windowGuardsBound = false;

function bindWindowGuards(): void {
  if (windowGuardsBound || typeof window === 'undefined') return;
  windowGuardsBound = true;
  window.addEventListener('blur', () => cancelActiveDrag(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelActiveDrag(true);
  });
  window.addEventListener('contextmenu', () => cancelActiveDrag(true), true);
  window.addEventListener('dragstart', (ev) => {
    if (!(ev.target instanceof HTMLElement) || !ev.target.closest('input, textarea')) {
      ev.preventDefault();
    }
  });
}

export function cancelActiveDrag(cancelled = true): void {
  if (!activeDragCleanup) return;
  const fn = activeDragCleanup;
  activeDragCleanup = null;
  fn(cancelled);
}

export function startDragSession(onMove: DragMoveHandler, onEnd?: DragEndHandler): () => void {
  bindWindowGuards();
  cancelActiveDrag(true);
  let finished = false;
  const finish = (cancelled = false): void => {
    if (finished) return;
    finished = true;
    window.removeEventListener('mousemove', handleMove);
    window.removeEventListener('mouseup', handleUp);
    if (activeDragCleanup === finish) activeDragCleanup = null;
    onEnd?.(cancelled);
  };
  const handleMove = (m: MouseEvent): void => {
    if ((m.buttons & 1) === 0) {
      finish(false);
      return;
    }
    onMove(m);
  };
  const handleUp = (): void => {
    finish(false);
  };
  activeDragCleanup = finish;
  window.addEventListener('mousemove', handleMove);
  window.addEventListener('mouseup', handleUp);
  return () => finish(true);
}
