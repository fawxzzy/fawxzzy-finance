// The only place the app reads the device clock. The domain never does; it is always handed `today`.
import type { IsoDate } from '../domain';

export function localToday(now: Date = new Date()): IsoDate {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}
