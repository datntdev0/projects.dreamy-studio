export function formatCount(value: number): string {
  return Number(value).toLocaleString('en-US');
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatMonthDay(iso: string): string {
  return formatStamp(iso).slice(5, 10);
}
