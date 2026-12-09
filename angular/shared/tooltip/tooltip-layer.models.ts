export type TipSide = 'bottom' | 'right' | 'top';

export interface TipRequest {
  text: string;
  side: TipSide;
  anchor: DOMRect;
}

export interface TipPoint {
  left: number;
  top: number;
}
