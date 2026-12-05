const dayMs = 86_400_000;
const jstOffset = 9 * 60 * 60 * 1000;

export function japanDay(time: number) {
  return Math.floor((time + jstOffset) / dayMs);
}

/** この本数以上で一番濃い色になる。 */
export const maxLevel = 10;
// 1本の薄い空色から、空色・青灰を経て maxLevel 本以上のインクまでをつなぐ。
const ramp = ['#c3d4e8', '#8fb0d4', '#5f7f9f', '#282828'].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));

/** 視聴本数に応じたマスの色。0本は undefined（CSS の空マスの色を使う）。 */
export function heatColor(count: number) {
  if (count <= 0) return undefined;
  const t = (Math.min(count, maxLevel) - 1) / (maxLevel - 1) * (ramp.length - 1);
  const i = Math.min(Math.floor(t), ramp.length - 2), f = t - i;
  return `rgb(${ramp[i].map((v, k) => Math.round(v + (ramp[i + 1][k] - v) * f)).join(' ')})`;
}

/** dates は日本時間の日付（YYYY-MM-DD）。1件を1本として日ごとに数える。 */
export function activityCalendar(dates: readonly string[], today: number) {
  const start = today - 364;
  const counts = new Map<number, number>();
  let total = 0;
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const day = Date.parse(`${date}T00:00:00Z`) / dayMs;
    if (day >= start && day <= today) {
      counts.set(day, (counts.get(day) ?? 0) + 1);
      total++;
    }
  }

  const firstSunday = start - new Date(start * dayMs).getUTCDay();
  const weeks = [];
  for (let sunday = firstSunday; sunday <= today; sunday += 7) {
    const days = Array.from({ length: 7 }, (_, weekday) => {
      const day = sunday + weekday;
      if (day < start || day > today) return null;
      const date = new Date(day * dayMs);
      return {
        day, month: date.getUTCMonth() + 1, date: date.getUTCDate(),
        label: date.toISOString().slice(0, 10), count: counts.get(day) ?? 0,
      };
    });
    weeks.push(days);
  }
  return { weeks, activeDays: counts.size, total };
}
