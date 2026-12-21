export function formatDurationMMSS(seconds: number | undefined | null): string {
  const safe = Number.isFinite(seconds) && (seconds as number) > 0 ? Math.round(seconds as number) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
