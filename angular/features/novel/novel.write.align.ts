function blocksOf(doc: HTMLElement): HTMLElement[] {
  return Array.from(doc.children) as HTMLElement[];
}

function clearHeight(block: HTMLElement): void {
  block.style.minHeight = '';
}

export function clearAlignment(doc: HTMLElement): void {
  blocksOf(doc).forEach(clearHeight);
}

export function alignDocs(left: HTMLElement, right: HTMLElement): void {
  const leftBlocks = blocksOf(left);
  const rightBlocks = blocksOf(right);
  leftBlocks.forEach(clearHeight);
  rightBlocks.forEach(clearHeight);
  const count = Math.min(leftBlocks.length, rightBlocks.length);
  const heights: number[] = [];
  for (let index = 0; index < count; index += 1) {
    heights.push(Math.max(leftBlocks[index].offsetHeight, rightBlocks[index].offsetHeight));
  }
  for (let index = 0; index < count; index += 1) {
    leftBlocks[index].style.minHeight = `${heights[index]}px`;
    rightBlocks[index].style.minHeight = `${heights[index]}px`;
  }
}
