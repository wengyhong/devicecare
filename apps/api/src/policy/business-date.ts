export function getBusinessDate(instant: Date): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const result = formatter.formatToParts(instant);

  const parts = Object.fromEntries(
    result.map(({ type, value }) => [type, value]),
  );

  const customFormat = `${parts.year}-${parts.month}-${parts.day}`;

  return customFormat;
}

export function addCalendarDays(date: string, days: number): string {
  const newDate = new Date(`${date}T00:00:00.000Z`);

  newDate.setUTCDate(newDate.getUTCDate() + days);
  return newDate.toISOString().slice(0, 10);
}

export function addCalendarMonths(date: string, months: number): string {
  const newDate = new Date(`${date}T00:00:00.000Z`);
  const originalDay = newDate.getUTCDate();

  newDate.setUTCDate(1);
  newDate.setUTCMonth(newDate.getUTCMonth() + months);

  const lastDay = new Date(newDate);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);

  newDate.setUTCDate(Math.min(originalDay, lastDay.getUTCDate()));

  return newDate.toISOString().slice(0, 10);
}
