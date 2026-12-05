import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { activityCalendar, heatColor, japanDay, maxLevel } from './activity';
import { useI18n } from './I18nContext';
import { intlTag } from './i18n';
import type { Locale } from './i18n';

/** 日曜から土曜までの曜日名（2023-01-01 は日曜日）。 */
const weekdayNames = (locale: Locale, weekday: 'narrow' | 'short') => Array.from({ length: 7 }, (_, day) =>
  new Intl.DateTimeFormat(intlTag[locale], { weekday, timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + day)));
const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };

/** dates は視聴完了した動画の視聴日（日本時間の YYYY-MM-DD）。 */
export function ActivityCalendar({ dates }: { dates: readonly string[] }) {
  const { locale, t } = useI18n();
  const axis = useMemo(() => weekdayNames(locale, 'narrow'), [locale]);
  const names = useMemo(() => weekdayNames(locale, 'short'), [locale]);
  const today = japanDay(Date.now());
  const { weeks, activeDays, total } = useMemo(() => activityCalendar(dates, today), [dates, today]);
  const [selection, setSelection] = useState(today);
  const selectedDay = Math.max(today - 364, Math.min(selection, today));
  const selected = weeks.flat().find(cell => cell?.day === selectedDay)!;
  const scroll = useRef<HTMLDivElement>(null);
  const [before, strong, after] = t.activity.summary(total, activeDays);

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
    <div className="section-heading"><h2 id="activity-title">{t.activity.title}</h2>
      <span>{before}<strong>{strong}</strong>{after}</span>
    </div>
    <p className="activity-caption">{t.activity.caption}</p>
    <div className="activity-layout">
      <div className="activity-axis" aria-hidden="true"><span/>{axis.map((label, i) =>
        <span key={i}>{i % 2 === 1 ? label : ''}</span>)}</div>
      <div className="activity-scroll" ref={scroll}>
        <div className="activity-weeks">{weeks.map((week, index) => {
          const monthStart = week.find(cell => cell?.date === 1);
          return <div className="activity-week" key={index}>
            <span className="activity-month" aria-hidden="true">{monthStart && t.activity.month(monthStart.month)}</span>
            {week.map((cell, weekday) => {
              if (!cell) return <span key={weekday}/>;
              const label = t.activity.cell(cell.label, names[weekday], cell.count);
              return <button key={weekday} type="button" className="activity-cell" style={{background: heatColor(cell.count)}}
                data-day={cell.day} title={label} aria-label={label} aria-pressed={cell.day === selectedDay}
                tabIndex={cell.day === selectedDay ? 0 : -1} onKeyDown={event => navigate(event, cell.day)}
                onFocus={() => setSelection(cell.day)} onClick={() => setSelection(cell.day)}/>;
            })}
          </div>;
        })}</div>
      </div>
    </div>
    <div className="activity-footer"><span>{t.activity.selected(selected.label, selected.count)}</span>
      <span className="activity-legend" aria-label={t.activity.legend(maxLevel, maxLevel + 1)}>
        {t.activity.zero} {Array.from({ length: maxLevel + 1 }, (_, level) =>
          <i key={level} className="activity-cell" style={{background: heatColor(level)}}/>)} {t.activity.orMore(maxLevel)}
      </span>
    </div>
  </section>;
}
