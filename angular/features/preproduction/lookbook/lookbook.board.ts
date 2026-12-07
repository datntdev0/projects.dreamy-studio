export function commitInlineName(input: HTMLInputElement, current: string): string | null {
  const name = input.value.trim();
  if (name) {
    return name === current ? null : name;
  }
  input.value = current;
  return null;
}
