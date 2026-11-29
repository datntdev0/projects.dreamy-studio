import { NodeMetrics, Point } from './canvas.geometry';

export const SOCKET_SELECTOR = '.sk';

export function measureNode(element: HTMLElement): NodeMetrics {
  const box = element.getBoundingClientRect();
  const scale = box.width / (element.offsetWidth || box.width || 1);
  const inputs: Point[] = [];
  const outputs: Point[] = [];
  for (const socket of element.querySelectorAll<HTMLElement>(SOCKET_SELECTOR)) {
    const rect = socket.getBoundingClientRect();
    const point = {
      x: (rect.left + rect.width / 2 - box.left) / scale,
      y: (rect.top + rect.height / 2 - box.top) / scale,
    };
    const list = socket.dataset['dir'] === 'in' ? inputs : outputs;
    list[Number(socket.dataset['slot'])] = point;
  }
  return { w: element.offsetWidth, h: element.offsetHeight, inputs, outputs };
}
