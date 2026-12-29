import { formatJst } from "@/lib/filament/calc";

/** `14:52`。日本時間 */
export const formatTime = (date: Date) => formatJst(date).slice(11, 16);

/** `今日 10:12` / `12/26 18:00`。日本時間 */
export function formatDateTime(date: Date, now: Date): string {
  const value = formatJst(date);
  const day = value.slice(0, 10) === formatJst(now).slice(0, 10)
    ? "今日"
    : `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}`;
  return `${day} ${value.slice(11, 16)}`;
}

/** `2026-12-20`。日本時間 */
export const formatDay = (date: Date) => formatJst(date).slice(0, 10);

export function formatAge(seconds: number): string {
  if (seconds < 60) return `${Math.max(seconds, 0)}秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分前`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}時間前`;
  return `${Math.floor(seconds / 86_400)}日前`;
}

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}時間${minutes % 60}分` : `${minutes}分`;
}
