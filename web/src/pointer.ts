// Let the browser synthesize a single click, including for assistive input.
// Never cancel pointerdown or touchmove: scrolling and pinch zoom stay native.
export function guardClicks() {
  const active = new Set<number>();
  let start: PointerEvent | undefined;
  let released = false;
  let previous: MouseEvent | undefined;
  const cancel = () => {
    start = undefined;
    released = false;
  };
  const down = (e: PointerEvent) => {
    active.add(e.pointerId);
    cancel();
    if (e.isPrimary && active.size === 1 && e.button === 0) start = e;
  };
  const move = (e: PointerEvent) => {
    if (
      start &&
      start.pointerId === e.pointerId &&
      Math.hypot(start.clientX - e.clientX, start.clientY - e.clientY) > 10
    )
      cancel();
  };
  const end = (e: PointerEvent) => {
    active.delete(e.pointerId);
    move(e);
    released = e.type === 'pointerup' && start?.pointerId === e.pointerId;
    start = undefined;
  };
  const reset = () => {
    active.clear();
    cancel();
    previous = undefined;
  };
  const click = (e: MouseEvent) => {
    if (
      !e.detail ||
      !(e.target instanceof Element) ||
      !e.target.closest('.session')
    )
      return;
    const duplicate =
      previous &&
      e.timeStamp - previous.timeStamp < 300 &&
      Math.hypot(previous.clientX - e.clientX, previous.clientY - e.clientY) <
        8;
    if (!released || duplicate) {
      e.stopImmediatePropagation();
      e.preventDefault();
    } else {
      previous = e;
      // Return the arrow keys to the board after using the toolbar.
      if (e.target instanceof HTMLButtonElement && e.target.closest('footer'))
        e.target.blur();
    }
    cancel();
  };
  const events = {
    pointerdown: down,
    pointermove: move,
    pointerup: end,
    pointercancel: end,
    blur: (e: Event) => {
      if (e.target === window) reset();
    },
    resize: reset,
    scroll: cancel,
    click,
  };
  const controller = new AbortController();
  for (const [name, handler] of Object.entries(events))
    window.addEventListener(name, handler as EventListener, {
      capture: true,
      signal: controller.signal,
    });
  return () => controller.abort();
}
