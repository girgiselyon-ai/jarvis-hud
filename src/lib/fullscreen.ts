/** Browser fullscreen for the cosmos, from any view: the full-screen stage if it is on screen, else the big canvas card. */
export function toggleCosmosExpand(): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return;
  }
  const el = (document.querySelector('.cosmos-stage') ??
    document.querySelector('canvas[aria-label*="orbiting"]')?.parentElement) as HTMLElement | null;
  void el?.requestFullscreen?.();
}

export const isCosmosExpanded = (): boolean => Boolean(document.fullscreenElement);
