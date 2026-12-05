import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { youtubePlayerApi } from './youtubePlayer';
import type { Player } from './youtubePlayer';
import { useI18n } from './I18nContext';
import { formatPosition, videoLink, youtubeEmbedUrl, youtubeVideoId } from './model';
import type { Entry, PlaybackPosition } from './model';

type Props = {
  note: Entry;
  editSource: () => void;
  remember: (id: string, position: PlaybackPosition) => void;
  /** 視聴後に開く動画。未定義なら次の動画の登録に進む。 */
  upNext?: Entry;
  autoplay?: boolean;
  busy?: boolean;
  finishHint?: string;
  /** 登録順で1つ前の動画。 */
  upPrev?: Entry;
  /** watched が true なら、ノートを視聴済みにしてから次の動画へ移る。 */
  next: (watched: boolean) => void;
  previous: () => void;
  keepNoting: () => void;
  /** 再開位置の保存でサーバーが学習状態を「視聴中」に進めたときに呼ばれる。 */
  promoted: (id: string, revision: number) => void;
};

const rates = [0.75, 1, 1.25, 1.5, 1.75, 2];
const hideDelay = 1200;
const shareKey = 'study-video-share';
const volumeKey = 'study-video-volume';
const defaultShare = 1.45 / 2.45;
const memoMinWidth = 305;
const clampShare = (value: number, max = .85) => Math.min(max, Math.max(.3, value));

function readShare() {
  try {
    const value = Number(localStorage.getItem(shareKey));
    return value > 0 ? clampShare(value) : defaultShare;
  } catch { return defaultShare; }
}
function saveShare(value: number) {
  try { localStorage.setItem(shareKey, String(value)); } catch { /* 保存できなくても調整は続ける */ }
}
function readVolume() {
  try {
    const value = localStorage.getItem(volumeKey);
    return value !== null && Number(value) >= 0 && Number(value) <= 100 ? Number(value) : null;
  } catch { return null; }
}
function saveVolume(value: number) {
  try { localStorage.setItem(volumeKey, String(value)); } catch { /* 保存できなくても調整は続ける */ }
}

export function StudyVideo({ note, editSource, remember, upNext, upPrev, autoplay = false, busy = false, finishHint, next, previous, keepNoting, promoted }: Props) {
  const { t } = useI18n();
  const tRef = useRef(t);
  useLayoutEffect(() => { tRef.current = t; });
  const [seconds, setSeconds] = useState(note.resumeSeconds);
  const link = videoLink({...note, resumeSeconds:seconds});
  const [embed] = useState(() => youtubeEmbedUrl(link));
  const [autostart] = useState(autoplay);
  const promotedRef = useRef(promoted);
  useLayoutEffect(() => { promotedRef.current = promoted; });
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | undefined>(undefined);
  const captionChoice = useRef(false);
  const hideTimer = useRef(0);
  const scrubbing = useRef(false);
  const pointerType = useRef('mouse');
  const [warning, setWarning] = useState('');
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState({current:0, duration:0});
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [native, setNative] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [active, setActive] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [share, setShare] = useState(readShare);
  const [resizing, setResizing] = useState(false);
  const [finished, setFinished] = useState(false);
  const [completed, setCompleted] = useState(false);
  const {id, resumeGeneration = 0} = note;

  useEffect(() => {
    const host = container.current;
    if (!embed || !host) return;
    const url = new URL(embed);
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', window.location.origin);
    url.searchParams.set('controls', '0');
    url.searchParams.set('cc_load_policy', '0');
    url.searchParams.set('iv_load_policy', '3');
    url.searchParams.set('rel', '0');
    if (autostart || Number(url.searchParams.get('start')) > 0) url.searchParams.set('autoplay', '1');
    const frame = document.createElement('iframe');
    frame.title = tRef.current.video.frameTitle;
    frame.src = url.href;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    host.appendChild(frame);

    let player: Player | undefined;
    let disposed = false;
    let started = false;
    let ended = false;
    let captionsChecked = false;
    let lastSeconds: number | undefined;
    let lastAt = 0;
    const timers: number[] = [];

    function checkpoint() {
      if (!started || !player) return;
      const value = ended ? 0 : Math.floor(player.getCurrentTime());
      if (!Number.isSafeInteger(value) || value < 0 || value === lastSeconds) return;
      lastSeconds = value;
      const at = Math.max(Date.now(), lastAt + 1);
      lastAt = at;
      remember(id, {resumeSeconds:value, resumeAt:at, resumeGeneration});
      if (!disposed) setSeconds(value);
      void fetch('/api/playback', {
        method:'POST', keepalive:true, headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id, seconds:value, at, generation:resumeGeneration}),
      }).then(async response => {
        if (!response.ok) throw new Error();
        if (!disposed && lastAt === at) setWarning('');
        if (response.status === 200) {
          const result = await response.json().catch(() => null) as {revision?: unknown} | null;
          if (typeof result?.revision === 'number') promotedRef.current(id, result.revision);
        }
      }).catch(() => {
        if (lastAt !== at) return;
        lastSeconds = undefined;
        if (!disposed) setWarning(tRef.current.video.syncFailed);
      });
    }
    // 視聴者の YouTube 設定で字幕が自動表示されても、最初は消しておく。字幕モジュールは再生開始後に読み込まれるため、少し後にも確認する。
    function hideCaptions() {
      if (disposed || captionChoice.current) return;
      player?.unloadModule?.('captions');
      player?.unloadModule?.('cc');
    }
    void youtubePlayerApi().then(api => {
      if (disposed) return;
      player = new api.Player(frame, {events:{
        onReady(event) {
          if (disposed) return;
          playerRef.current = event.target;
          setRate(event.target.getPlaybackRate());
          // 前回の音量を引き継ぐ（スマートフォンでは端末の音量が優先される）。
          const saved = readVolume();
          if (saved !== null) event.target.setVolume(saved);
          setVolume(saved ?? event.target.getVolume());
          setMuted(event.target.isMuted());
          setReady(true);
        },
        onStateChange(event) {
          if (disposed) return;
          if (event.data === 1) {
            started = true;
            ended = false;
            setStarted(true);
            setFinished(false);
            setPlaying(true);
            if (!captionsChecked) {
              captionsChecked = true;
              hideCaptions();
              timers.push(window.setTimeout(hideCaptions, 800), window.setTimeout(hideCaptions, 2500));
            }
          }
          if (event.data === 0) {
            ended = true;
            setFinished(true);
            setCompleted(true);
          }
          if (event.data === 0 || event.data === 2) {
            setPlaying(false);
            checkpoint();
          }
        },
      }});
    }).catch(() => {
      if (disposed) return;
      setWarning(tRef.current.video.autoFailed);
      // 独自の操作バーが使えないので、YouTube 標準の操作に戻す。
      url.searchParams.set('controls', '1');
      frame.src = url.href;
      setNative(true);
    });
    const timer = window.setInterval(checkpoint, 10000);
    const hide = () => { if (document.hidden) checkpoint(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', checkpoint);
    return () => {
      disposed = true;
      checkpoint();
      clearInterval(timer);
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', checkpoint);
      playerRef.current = undefined;
      player?.destroy();
      frame.remove();
    };
  }, [embed, autostart, id, resumeGeneration, remember]);

  useEffect(() => {
    if (!ready) return;
    const poll = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || scrubbing.current) return;
      const current = player.getCurrentTime() || 0;
      const duration = player.getDuration() || 0;
      setTime(previous => Math.abs(previous.current - current) < .2 && previous.duration === duration ? previous : {current, duration});
    }, 250);
    return () => clearInterval(poll);
  }, [ready]);

  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', change);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      clearTimeout(hideTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    setActive(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setActive(false), hideDelay);
  }, [playing]);

  useLayoutEffect(() => {
    const body = section.current?.parentElement;
    if (!body) return;
    body.style.setProperty('--video-fr', share + 'fr');
    body.style.setProperty('--memo-fr', (1 - share) + 'fr');
    return () => {
      body.style.removeProperty('--video-fr');
      body.style.removeProperty('--memo-fr');
    };
  }, [share]);

  function poke(autoHide = true) {
    setActive(true);
    clearTimeout(hideTimer.current);
    if (autoHide) hideTimer.current = window.setTimeout(() => setActive(false), hideDelay);
  }
  function togglePlay() {
    const player = playerRef.current;
    if (!player) return;
    if (playing) player.pauseVideo(); else player.playVideo();
    poke();
  }
  function seek(value: number) {
    const player = playerRef.current;
    if (!player) return;
    const target = Math.max(0, Math.min(value, time.duration || value));
    player.seekTo(target, true);
    setTime(previous => ({...previous, current:target}));
    poke();
  }
  function changeRate(value: number) {
    playerRef.current?.setPlaybackRate(value);
    setRate(value);
  }
  function toggleMute() {
    const player = playerRef.current;
    if (!player) return;
    if (muted || volume === 0) {
      player.unMute();
      setMuted(false);
      // 音量0のままミュートを解除しても聞こえないので、半分まで戻す。
      if (volume === 0) {
        player.setVolume(50);
        setVolume(50);
        saveVolume(50);
      }
    } else {
      player.mute();
      setMuted(true);
    }
  }
  function changeVolume(value: number) {
    const player = playerRef.current;
    if (!player) return;
    const level = Math.round(Math.max(0, Math.min(100, value)));
    player.setVolume(level);
    if (level > 0 && muted) { player.unMute(); setMuted(false); }
    if (level === 0 && !muted) { player.mute(); setMuted(true); }
    setVolume(level);
    saveVolume(level);
  }
  function toggleCaptions() {
    const player = playerRef.current;
    if (!player) return;
    captionChoice.current = true;
    if (captions) {
      player.unloadModule?.('captions');
      player.unloadModule?.('cc');
    } else {
      player.loadModule?.('captions');
    }
    setCaptions(!captions);
  }
  function toggleFullscreen() {
    const element = stage.current;
    if (!element) return;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (expanded) { setExpanded(false); return; }
    // iPhone などで要素の全画面表示が使えないときは、画面いっぱいに広げて代用する。
    if (document.fullscreenEnabled && element.requestFullscreen) void element.requestFullscreen().catch(() => setExpanded(true));
    else setExpanded(true);
  }
  function stageKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      setExpanded(false);
      return;
    }
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || !playerRef.current) return;
    if (event.shiftKey && (event.key === 'N' || event.key === 'P')) {
      event.preventDefault();
      if (busy) return;
      if (event.key === 'N' && (upNext || completed)) next(completed);
      if (event.key === 'P' && upPrev) previous();
      return;
    }
    const actions: Record<string, () => void> = {
      ' ': togglePlay, k: togglePlay,
      ArrowLeft: () => seek(time.current - 5), ArrowRight: () => seek(time.current + 5),
      j: () => seek(time.current - 10), l: () => seek(time.current + 10),
      f: toggleFullscreen, m: toggleMute, c: toggleCaptions,
      ArrowUp: () => changeVolume((muted ? 0 : volume) + 5), ArrowDown: () => changeVolume((muted ? 0 : volume) - 5),
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    action();
    poke();
  }

  function exitFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    setExpanded(false);
  }
  function replay() {
    const player = playerRef.current;
    if (!player) return;
    setFinished(false);
    player.seekTo(0, true);
    player.playVideo();
  }
  function continueNoting() {
    setFinished(false);
    exitFullscreen();
    keepNoting();
    // 動画の後にすぐメモを書けるようにする。
    section.current?.parentElement?.querySelector<HTMLTextAreaElement>('#field-learned')?.focus({preventScroll:true});
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    const current = section.current;
    const body = current?.parentElement;
    if (!current || !body || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const pointer = event.pointerId;
    handle.setPointerCapture(pointer);
    const style = getComputedStyle(body);
    const free = body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (parseFloat(style.columnGap) || 0);
    const left = current.getBoundingClientRect().left;
    const max = Math.min(.85, (free - memoMinWidth) / free);
    let latest = share;
    setResizing(true);
    const move = (moveEvent: PointerEvent) => {
      latest = clampShare((moveEvent.clientX - left) / free, max);
      setShare(latest);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      setResizing(false);
      saveShare(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }
  function resizeKey(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {ArrowLeft:-.03, ArrowRight:.03, ArrowDown:-.03, ArrowUp:.03};
    let next: number;
    if (event.key in steps) next = clampShare(share + steps[event.key]);
    else if (event.key === 'Home') next = .3;
    else if (event.key === 'End') next = .85;
    else return;
    event.preventDefault();
    setShare(next);
    saveShare(next);
  }
  function resetSize() {
    setShare(defaultShare);
    saveShare(defaultShare);
  }

  const custom = ready && started;
  const visible = !playing || active;
  const stageClass = ['video-stage', custom && 'is-custom', native && 'is-native', visible ? 'controls-on' : 'controls-off', expanded && 'is-expanded'].filter(Boolean).join(' ');
  const level = muted ? 0 : volume;
  const videoId = youtubeVideoId(link);
  const fullLabel = fullscreen || expanded ? t.video.exitFullscreen : t.video.fullscreen;

  return <section ref={section} className={resizing ? 'study-video resizing' : 'study-video'} aria-label={t.video.frameTitle}>
    {embed ? <div ref={stage} className={stageClass} tabIndex={custom ? 0 : undefined} aria-label={custom ? t.video.player : undefined}
      onKeyDown={stageKey} onPointerMove={event => {
        // 操作バーの上にマウスがある間は隠さない。
        if (event.pointerType === 'mouse') poke(!(event.target as Element).closest('.video-controls'));
      }}
      onPointerLeave={event => { if (event.pointerType === 'mouse' && playing) { clearTimeout(hideTimer.current); setActive(false); } }}>
      <div ref={container} className="video-frame"/>
      {/* 再生前は YouTube のタイトルやロゴの代わりにサムネイルを出す。クリックは下の YouTube に届き、そのまま再生が始まる。 */}
      {!started && !native && videoId && <div className="video-poster" aria-hidden="true">
        <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt=""/>
        <span className="video-poster-play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg></span>
      </div>}
      {custom && <>
        <div className="video-hit" aria-hidden="true" onPointerDown={event => { pointerType.current = event.pointerType; }}
          onClick={() => {
            if (pointerType.current !== 'mouse' && !visible) poke();
            else togglePlay();
          }}/>
        <div className="video-controls" onPointerDown={event => poke(event.pointerType !== 'mouse')} onFocus={() => poke()}>
          <input className="video-seek" type="range" min={0} max={Math.max(time.duration, 1)} step="any" value={Math.min(time.current, time.duration || time.current)}
            aria-label={t.video.seek} aria-valuetext={formatPosition(Math.floor(time.current)) + ' / ' + formatPosition(Math.floor(time.duration))}
            onPointerDown={() => { scrubbing.current = true; }} onPointerUp={() => { scrubbing.current = false; }} onPointerCancel={() => { scrubbing.current = false; }}
            onChange={event => seek(Number(event.target.value))}/>
          <div className="video-buttons">
            <button type="button" onClick={togglePlay} aria-label={playing ? t.video.pause : t.video.play} title={(playing ? t.video.pause : t.video.play) + ' (k)'}>
              {playing ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>
                : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>}
            </button>
            <div className="video-volume">
              <button type="button" onClick={toggleMute} aria-label={level === 0 ? t.video.unmute : t.video.mute} title={(level === 0 ? t.video.unmute : t.video.mute) + ' (m)'}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/>
                  {level === 0 ? <path d="M15.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                    : <path d={level < 50 ? 'M15 8.5a5 5 0 0 1 0 7' : 'M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>}
                </svg>
              </button>
              <input className="video-volume-range" type="range" min={0} max={100} step={1} value={level}
                style={{'--level': level + '%'} as CSSProperties}
                aria-label={t.video.volume} aria-valuetext={level + '%'} title={t.video.volume + ' (↑↓)'} onChange={event => changeVolume(Number(event.target.value))}/>
            </div>
            <span className="video-time">{formatPosition(Math.floor(time.current))} / {formatPosition(Math.floor(time.duration))}</span>
            <span className="video-spacer"/>
            <select value={rate} onChange={event => changeRate(Number(event.target.value))} aria-label={t.video.speed} title={t.video.speed}>
              {rates.map(value => <option key={value} value={value}>{value}x</option>)}
            </select>
            <button type="button" className={captions ? 'video-cc on' : 'video-cc'} onClick={toggleCaptions} aria-pressed={captions} aria-label={t.video.captions} title={t.video.captions + ' (c)'}>CC</button>
            <button type="button" onClick={toggleFullscreen} aria-label={fullLabel} title={fullLabel + ' (f)'}>
              {fullscreen || expanded ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" strokeWidth="2"/></svg>
                : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2"/></svg>}
            </button>
          </div>
        </div>
      </>}
      {finished && <div className="video-end" role="group" aria-label={t.video.finished}>
        <p className="video-end-label">{t.video.finished}</p>
        <p className="video-end-next">{upNext ? <>{t.video.nextVideo}<strong>{upNext.data.title}</strong></> : t.video.noUnwatched}</p>
        <div className="video-end-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => next(true)}>{upNext ? t.video.goNext : t.video.registerNext}</button>
          <button type="button" className="secondary" disabled={busy} onClick={continueNoting}>{t.video.keepNoting}</button>
          <button type="button" className="video-end-replay" onClick={replay}>{t.video.replay}</button>
        </div>
        {finishHint && <p className="video-end-hint">{finishHint}</p>}
      </div>}
    </div>
      : <div className="study-video-empty">
        <p>{link ? t.video.externalOnly : t.video.addUrlHint}</p>
        {link ? <a className="secondary" href={link} target="_blank" rel="noreferrer">{t.video.open}</a>
          : <button type="button" className="secondary" onClick={editSource}>{t.video.addUrl}</button>}
      </div>}
    {embed && <p className="activity-caption">{warning || (seconds != null ? t.video.resumeAt(formatPosition(seconds)) : t.video.autoSaved)}</p>}
    {embed && <a className="text-button study-external" href={link} target="_blank" rel="noreferrer">{t.video.openYoutube}</a>}
    {(upPrev || upNext || completed) && <nav className="study-nav" aria-label={t.video.navigation}>
      {upPrev ? <button type="button" className="text-button study-prev" disabled={busy} onClick={previous}
        title={t.video.prevTitle(upPrev.data.title ?? '')}>‹ {t.video.prev} · <span>{upPrev.data.title}</span></button> : <span/>}
      {(upNext || completed) && <button type="button" className="text-button study-next" disabled={busy} onClick={() => next(completed)}
        title={upNext ? t.video.nextTitle(upNext.data.title ?? '') : undefined}>
        {upNext ? <>{t.video.next} · <span>{upNext.data.title}</span> ›</> : t.video.registerNextShort}
      </button>}
    </nav>}
    <div className="study-resize" role="separator" aria-orientation="vertical" aria-label={t.video.resize} title={t.video.resizeHint}
      tabIndex={0} aria-valuemin={30} aria-valuemax={85} aria-valuenow={Math.round(share * 100)}
      onPointerDown={startResize} onKeyDown={resizeKey} onDoubleClick={resetSize}/>
  </section>;
}
