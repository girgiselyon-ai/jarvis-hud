import type { ReactNode } from 'react';

/**
 * The one scrolling body for every window in the app.
 *
 * A window frames its content and keeps its header and its primary action visible; the body inside
 * is the only thing that scrolls. Doing that per window is how content got clipped in one window and
 * not another, so every window body renders this instead of its own div.
 *
 * The rules that make it work, and that the test checks: the body must be allowed to shrink
 * (min-height: 0) or a flex child grows past the window and gets cut by the frame's overflow: hidden.
 */
export function ScrollBody({ children, className = '', label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={`scroll-body ${className}`.trim()} tabIndex={0} role={label ? 'region' : undefined} aria-label={label}>
      {children}
    </div>
  );
}
