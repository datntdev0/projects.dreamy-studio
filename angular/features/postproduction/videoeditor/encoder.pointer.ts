export interface EncoderLaneHit {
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

export function laneAt(clientX: number, clientY: number): EncoderLaneHit | null {
  const lane = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.enc-lane');
  const trackId = lane?.dataset['trackId'];
  if (!lane || !trackId) {
    return null;
  }
  return { trackId, offsetX: clientX - lane.getBoundingClientRect().left };
}
