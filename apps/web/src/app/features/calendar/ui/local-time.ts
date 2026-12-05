const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of an instant in the browser's time zone. */
export function localDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `HH:mm` of an instant in the browser's time zone. */
export function localTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Value for an `<input type="datetime-local">`. */
export function toLocalInput(iso: string): string {
  return `${localDate(iso)}T${localTime(iso)}`;
}

/** A `datetime-local` value as an ISO instant. */
export function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}
