export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function localeTimeOf(milliseconds: number, locale: string): string {
  const date = milliseconds > 0 ? new Date(milliseconds) : new Date();
  return date.toLocaleTimeString(locale);
}
