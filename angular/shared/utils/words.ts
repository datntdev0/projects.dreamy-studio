const CJK = /[぀-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿\u{20000}-\u{2fa1f}\u{30000}-\u{3134f}]/u;
const SPACE = /\s/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;

export function countWords(text: string | null | undefined): number {
  let words = 0;
  let inToken = false;
  for (const character of String(text ?? '')) {
    if (CJK.test(character)) {
      words += 1;
      inToken = false;
    } else if (SPACE.test(character)) {
      inToken = false;
    } else if (WORD_CHAR.test(character) && !inToken) {
      words += 1;
      inToken = true;
    }
  }
  return words;
}
