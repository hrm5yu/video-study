import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { activityCalendar, heatColor, japanDay, maxLevel } from './activity';

const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };

/** dates は視聴完了した動画の視聴日（日本時間の YYYY-MM-DD）。 */
export function ActivityCalendar({ dates }: { dates: readonly string[] }) {
  const today = japanDay(Date.now());
  const { weeks, activeDays, total } = useMemo(() => activityCalendar(dates, today), [dates, today]);
  const [selection, setSelection] = useState(today);
  const selectedDay = Math.max(today - 364, Math.min(selection, today));
  const selected = weeks.flat().find(cell => cell?.day === selectedDay)!;
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth;
  }, [today]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: number) {
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    const next = day + steps[event.key];
    scroll.current?.querySelector<HTMLButtonElement>(`button[data-day="${next}"]`)?.focus();
  }

  return <section className="panel activity" aria-labelledby="activity-title">
    <div className="section-heading"><h2 id="activity-title">学習の芝生</h2>
      <span>過去365日で視聴 <strong>{total}本</strong>（{activeDays}日）</span>
    </div>
    <p className="activity-caption">視聴完了した動画の本数を、ノートの視聴日ごとに集計します。</p>
    <div className="activity-layout">
      <div className="activity-axis" aria-hidden="true"><span/>{weekdays.map((label, i) =>
        <span key={label}>{i % 2 === 1 ? label : ''}</span>)}</div>
      <div className="activity-scroll" ref={scroll}>
        <div className="activity-weeks">{weeks.map((week, index) => {
          const monthStart = week.find(cell => cell?.date === 1);
          return <div className="activity-week" key={index}>
            <span className="activity-month" aria-hidden="true">{monthStart && `${monthStart.month}月`}</span>
            {week.map((cell, weekday) => {
              if (!cell) return <span key={weekday}/>;
              const label = `${cell.label}（${weekdays[weekday]}） ${cell.count}本`;
              return <button key={weekday} type="button" className="activity-cell" style={{background: heatColor(cell.count)}}
                data-day={cell.day} title={label} aria-label={label} aria-pressed={cell.day === selectedDay}
                tabIndex={cell.day === selectedDay ? 0 : -1} onKeyDown={event => navigate(event, cell.day)}
                onFocus={() => setSelection(cell.day)} onClick={() => setSelection(cell.day)}/>;
            })}
          </div>;
        })}</div>
      </div>
    </div>
    <div className="activity-footer"><span>{selected.label} · {selected.count}本</span>
      <span className="activity-legend" aria-label={`色の濃さは0本から${maxLevel}本以上までの${maxLevel + 1}段階`}>
        0本 {Array.from({ length: maxLevel + 1 }, (_, level) =>
          <i key={level} className="activity-cell" style={{background: heatColor(level)}}/>)} {maxLevel}本以上
      </span>
    </div>
  </section>;
}
