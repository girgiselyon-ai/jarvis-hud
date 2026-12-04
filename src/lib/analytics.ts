/** GA4 for JARVIS.
 *
 *  The tag itself lives in index.html (one script for the whole app, skipped on localhost), so the
 *  measurement ID is visible in the served HTML. What index.html cannot do is count client-side
 *  navigation: JARVIS is a Vite SPA with hash routes, so Google's automatic page_view only ever sees the
 *  first load. This module sends one page_view per hash route change, and nothing else.
 *
 *  Property: JARVIS, id 567259832, stream "JARVIS HUD", created 2026-12-04.
 */

export const GA_ID = 'G-R2S3BY3P1C';

/** The route we report: the hash route without the leading #, no query string, never empty. */
export function gaPath(href: string): string {
  const i = href.indexOf('#');
  const raw = i >= 0 ? href.slice(i + 1) : href.replace(/^[a-z]+:\/\/[^/]+/i, '');
  const clean = (raw || '/').split('?')[0].split('&')[0].trim().slice(0, 200);
  if (!clean) return '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/** True when this page is allowed to report: never from localhost or a local file. */
export function gaAllowed(hostname: string): boolean {
  const h = (hostname || '').toLowerCase();
  if (!h || h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]') return false;
  return !h.endsWith('.local');
}

type Gtag = (...args: unknown[]) => void;

/** Send one page_view for the current route. Silent when the tag is absent (localhost, blocked, SSR). */
export function trackPageview(href: string, send: Gtag | undefined = (globalThis as { gtag?: Gtag }).gtag): void {
  if (typeof send !== 'function') return;
  const path = gaPath(href);
  send('event', 'page_view', { page_path: path, page_location: `${typeof location !== 'undefined' ? location.origin : ''}${path}` });
}

/** Count every hash route change once. Returns the remover so a test or a remount can stop it. */
export function watchRouteChanges(win: { location: { href: string }; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void } = globalThis as never): () => void {
  const onHash = () => trackPageview(win.location.href);
  win.addEventListener('hashchange', onHash);
  return () => win.removeEventListener('hashchange', onHash);
}
