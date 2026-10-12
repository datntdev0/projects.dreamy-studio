export interface ExporterLaneHit {
  trackId: string;
  offsetX: number;
}

export function capturePointer(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    return;
  }
}

export function laneAt(clientX: number, clientY: number): ExporterLaneHit | null {
  const lane = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.exp-lane');
  const trackId = lane?.dataset['trackId'];
  if (!lane || !trackId) {
    return null;
  }
  return { trackId, offsetX: clientX - lane.getBoundingClientRect().left };
}
