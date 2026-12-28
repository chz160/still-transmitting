/** How far outside a button, in CSS px, a thumb may lift and still press it. */
const SLACK = 12;

/**
 * Calls back when a button inside `root` is tapped. Browsers send no `click` for a second finger while the first is down, so
 * with `click` alone the camera and pause buttons would be dead while walking. Unlike clicks, pointers also come from buttons that are disabled.
 */
export function onTap(root: HTMLElement, act: (button: HTMLElement, at: number) => void): void {
  const down = new Map<number, HTMLButtonElement>();
  const find = (e: Event) => (e.target as Element).closest('button');
  root.addEventListener('pointerdown', (e) => {
    const b = find(e);
    if (!b || b.disabled || e.button !== 0) return;
    b.setPointerCapture(e.pointerId);
    b.classList.add('down');
    down.set(e.pointerId, b);
  });
  const end = (e: PointerEvent) => {
    const b = down.get(e.pointerId);
    if (!b) return;
    down.delete(e.pointerId);
    b.classList.remove('down');
    const r = b.getBoundingClientRect();
    const inside = e.clientX > r.left - SLACK && e.clientX < r.right + SLACK && e.clientY > r.top - SLACK && e.clientY < r.bottom + SLACK;
    // Another finger may have been faster.
    if (e.type === 'pointerup' && inside && !b.disabled) act(b, e.timeStamp);
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) root.addEventListener(t, end);
  // Keyboard and screen readers click without a pointer, which shows as a click count of zero.
  root.addEventListener('click', (e) => {
    const b = find(e);
    if (b && e.detail === 0) act(b, e.timeStamp);
  });
}
