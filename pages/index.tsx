import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { StudyVideo } from '../src/StudyVideo';
import { ActivityCalendar } from '../src/ActivityCalendar';
import { PlaylistImport } from '../src/PlaylistImport';
import { BrandIcon } from '../src/BrandIcon';
import { RelatedRecords } from '../src/RelatedRecords';
import { I18nProvider, useI18n } from '../src/I18nContext';
import { intlTag, localeNames, locales } from '../src/i18n';
import type { Locale } from '../src/i18n';
import type { Props } from './index.server';
import type { ImportResult } from '../src/PlaylistImport';
import { doneStates, fields, formatPosition, newEntry, noteFields, reviewable, reviewMarks, statuses, videoLink, youtubeVideoId } from '../src/model';
import type { Change, Done, Entry, Field, Kind, Link, PlaybackPosition, Playlist, Snapshot, Status } from '../src/model';
import './style.css';

// 前回の続きの右側に置く、日の沈む砂丘のアスキーアート。
const dunes = [
  '        .                       +',
  '                .         .',
  '   +             _.-~~~~-._',
  "              .-'          '-.      .",
  '  .          /                \\     +',
  '_ _ _ _ _ _ _|________________|_ _ _ _',
  '       . . . :  :  :  :  :  : .',
  '  ..:::::..      ...::::::::...    ..',
  '.::;;;;;;;::....::;;;;;;;;;;;;::..::;;',
].join('\n');

const navigation = [
  ['dashboard','▦'], ['notes','▤'], ['ideas','◇'], ['tasks','✓'], ['review','☆'], ['history','◷'],
] as const;
type Page = typeof navigation[number][0] | 'search';
const tabs = [['dashboard','tabDashboard','▦'],['notes','tabNotes','▤'],['tasks','tabTasks','✓']] as const;
const empty: Snapshot = {entries:[],changes:[],playlists:[],links:[]};
const unfiled = '__none';
const summaries = ['learned','obstacle','next'] as const;
const date = (value: string, locale: Locale) => new Intl.DateTimeFormat(intlTag[locale], {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tokyo'}).format(new Date(value));
const multi = new Set<Field>([...noteFields, 'body']);
const unwatched = new Set<string>([statuses[0], statuses[1]]);
// 最後まで見たノートは「整理中」に進め、視聴日が空なら今日（日本時間）を入れる。
function markWatched(entry: Entry): Entry {
  const data = {...entry.data};
  if (unwatched.has(data.status ?? '')) data.status = statuses[2];
  if (!data.watched) data.watched = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Tokyo'}).format(new Date());
  return {...entry, data};
}

function Filter({label, value, options, change}: {label:string;value:string;options:readonly (readonly [string,string])[];change:(value:string)=>void}) {
  const id = useId();
  const {t} = useI18n();
  return <div className="filter"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={event=>change(event.target.value)}>
    <option value="">{t.common.all}</option>{options.map(option=><option key={option[0]} value={option[0]}>{option[1]}</option>)}
  </select></div>;
}
function LanguageSelect() {
  const id = useId();
  const {locale, t, setLocale} = useI18n();
  return <div className="language"><label htmlFor={id}>{t.common.language}</label><select id={id} value={locale} onChange={event=>setLocale(event.target.value as Locale)}>
    {locales.map(value=><option key={value} value={value} lang={value}>{localeNames[value]}</option>)}
  </select></div>;
}
function Blank({children}: {children:React.ReactNode}) { return <p className="blank">{children}</p>; }

export default function Home({locale}: Props) {
  return <I18nProvider locale={locale}><Study/></I18nProvider>;
}

function Study() {
  const {locale, t} = useI18n();
  const [snapshot, setSnapshot] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState<Page>('dashboard');
  const [draft, setDraft] = useState<Entry | null>(null);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [playlist, setPlaylist] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [autoplay, setAutoplay] = useState('');
  const [importing, setImporting] = useState<{initial?: Playlist} | null>(null);
  const pending = useRef(false);
  const search = useRef<HTMLInputElement>(null);

  const checkpoints = useRef(new Map<string, PlaybackPosition>());
  function withCheckpoint(entry: Entry) {
    const pos = checkpoints.current.get(entry.id);
    return pos && pos.resumeGeneration === (entry.resumeGeneration ?? 0) && pos.resumeAt > (entry.resumeAt ?? 0)
      ? {...entry, ...pos} : entry;
  }
  const remember = useCallback((id: string, position: PlaybackPosition) => {
    checkpoints.current.set(id, position);
    setSnapshot(current => ({...current, entries:current.entries.map(entry => entry.id === id ? withCheckpoint(entry) : entry)}));
  }, []);

  // 読み込みが重なったら最後に始めたものだけを反映する（古い応答で保存直後の内容を戻さない）。
  const loadSeq = useRef(0);
  const loadedAt = useRef(0);
  async function reload() {
    const seq = ++loadSeq.current;
    const response = await fetch('/api/records', {cache:'no-store'});
    if (response.status===401) { window.location.assign('/login'); return; }
    if (!response.ok) throw new Error(t.errors.loadRecords);
    const next: Snapshot = await response.json();
    if (seq !== loadSeq.current) return;
    setSnapshot({...next, entries:next.entries.map(withCheckpoint)});
    setLoaded(true);
    loadedAt.current = Date.now();
  }
  useEffect(()=>{
    void reload().catch((failure:Error)=>setError(failure.message));
    // ホーム画面から開いたアプリには更新ボタンがないので、画面に戻ってきたら記録を読み直す。
    function refresh() {
      if (document.visibilityState !== 'visible' || pending.current || Date.now() - loadedAt.current < 15_000) return;
      void reload().catch(()=>undefined);
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return ()=>{ document.removeEventListener('visibilitychange', refresh); window.removeEventListener('pageshow', refresh); };
  }, []);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (draft || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target?.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (event.key==='/') { event.preventDefault(); search.current?.focus(); }
      else if (event.key==='n' || event.key==='N') { event.preventDefault(); open(newEntry(currentKind ?? 'note')); }
    }
    window.addEventListener('keydown', shortcut);
    return ()=>window.removeEventListener('keydown', shortcut);
  });

  const {entries, changes, playlists, links} = snapshot;
  const notes = entries.filter(entry=>entry.kind==='note');
  // 学習の芝生は、視聴済み（「未着手」「視聴中」以外）で視聴日のあるノートを数える。
  const watchedDates = notes.flatMap(note=>!unwatched.has(note.data.status ?? '') && note.data.watched ? [note.data.watched] : []);
  const tasks = entries.filter(entry=>entry.kind==='task' && entry.data.done!==doneStates[1]);
  // 次の動画は、未着手・視聴中のノートを登録順に並べ、今のノートより後に登録したものを優先する（なければ先頭に戻る）。
  const registeredAt = new Map(changes.filter(change=>!change.before).map(change=>[change.recordId, change.at]));
  const order = (entry:Entry) => registeredAt.get(entry.id) ?? entry.updatedAt;
  const byOrder = (a:Entry,b:Entry) => order(a).localeCompare(order(b));
  const playlistById = new Map(playlists.map(list=>[list.id, list]));
  const playlistName = (id:string) => playlistById.get(id)?.title ?? t.list.deletedPlaylist;
  // 同じ再生リストの中は、最後に読み込んだ再生リストの並び順（見つからなければ登録順）。
  function position(note:Entry) {
    const index = playlistById.get(note.data.playlist ?? '')?.videoIds.indexOf(youtubeVideoId(note.data.url ?? '')) ?? -1;
    return index < 0 ? Infinity : index;
  }
  const byPlaylist = (a:Entry,b:Entry) => (position(a) - position(b)) || byOrder(a,b);
  const members = (id:string) => notes.filter(note=>note.data.playlist===id).sort(byPlaylist);
  // 再生リストに入ったノートは、同じ再生リストの未着手・視聴中を並び順に進む（見終えたら全体の登録順に戻る）。
  function upNext(current?:Entry, list = current?.data.playlist) {
    const pending = (note:Entry) => note.id!==current?.id && unwatched.has(note.data.status ?? '');
    if (list) {
      const queue = members(list).filter(pending);
      const next = current?.data.playlist===list ? queue.find(note=>byPlaylist(note,current) > 0) ?? queue[0] : queue[0];
      if (next) return next;
    }
    const queue = notes.filter(pending).sort(byOrder);
    return current ? queue.find(note=>byOrder(note,current) > 0) ?? queue[0] : queue[0];
  }
  // 前の動画は学習状態に関係なく、同じ再生リスト（なければ登録順）で1つ前のノート。
  function upPrev(current:Entry) {
    if (current.data.playlist) return members(current.data.playlist).filter(note=>byPlaylist(note,current) < 0).at(-1);
    return notes.filter(note=>note.id!==current.id && byOrder(note,current) < 0).sort(byOrder).at(-1);
  }
  // 再生リストからまとめて登録・振り分けしただけの未着手ノートではなく、実際に手を付けたノートを「前回の続き」にする。
  const touched = (note:Entry) => note.resumeSeconds != null || note.data.status !== statuses[0] || noteFields.some(field=>note.data[field]?.trim());
  const latest = notes.find(touched) ?? upNext() ?? notes[0];
  const latestTime = latest?.resumeSeconds != null ? formatPosition(latest.resumeSeconds) : latest?.data.time;
  const noteSource = (entry: Entry) => entry.kind==='note' ? entry : notes.find(note=>note.id===entry.data.noteId);
  const linked = (id:string, kind:Kind) => entries.filter(entry=>entry.kind===kind && entry.data.noteId===id);
  const recordName = (id:string) => entries.find(entry=>entry.id===id)?.data.title ?? id;
  const latestNext = latest && !unwatched.has(latest.data.status ?? '') ? upNext(latest) : undefined;

  function visit(target:Page) {
    if (target!=='search') search.current?.blur();
    setPage(target); setMenu(false); setStatus(''); setPlaylist('');
    window.scrollTo({top:0});
  }
  function open(entry:Entry, play = false) { setDraft(entry); setError(''); setNotice(''); setAutoplay(play ? entry.id : ''); }
  async function mutate(body: {entry:Entry; resetPlayback?:boolean} | {fromNext:string}, keepOpen = false): Promise<Entry | undefined> {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/records', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if (response.status===401) throw new Error(t.errors.sessionExpiredCopy);
      if (!response.ok) {
        const failure = await response.json().catch(()=>null) as {error?:string} | null;
        throw new Error(failure?.error ?? t.errors.saveFailed);
      }
      const saved:Entry = await response.json();
      setDraft('fromNext' in body || keepOpen ? saved : null);
      setNotice('fromNext' in body ? t.editor.openedTask : t.editor.saved);
      await reload();
      return saved;
    } catch (failure) { setError((failure as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }

  // 関連付けは記録の本文とは別に保存するので、編集中の未保存の内容はそのまま残る。
  async function relate(a:string, b:string, on:boolean) {
    const response = await fetch('/api/links', {method:on?'POST':'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({a,b})});
    if (response.status===401) throw new Error(t.errors.sessionExpiredCopy);
    if (!response.ok) throw new Error((await response.json().catch(()=>null) as {error?:string} | null)?.error ?? t.errors.linkFailed);
    await reload();
  }

  // 今のノートを保存してから前後の動画を開く。次がなければ新しい動画の登録に進む。
  async function move(entry:Entry, resetPlayback:boolean, direction:'next'|'prev', watched = false) {
    const target = direction==='next' ? upNext(entry) : upPrev(entry);
    if (!await mutate({entry: watched ? markWatched(entry) : entry, resetPlayback}, true)) return;
    if (target) open(target, true); else if (direction==='next') open(newEntry('note'));
  }
  // 再開位置の保存でサーバーが「未着手」を「視聴中」に進めたら、開いているノートの版と学習状態も合わせる（未保存のメモは残す）。
  async function promoted(id:string, revision:number) {
    await reload().catch(()=>undefined);
    setDraft(current=>current?.id===id && current.revision < revision ? {...current, revision,
      data:{...current.data, status: current.data.status===statuses[0] ? statuses[1] : current.data.status}} : current);
  }

  async function imported({title, created, assigned, skipped}:ImportResult) {
    await reload();
    setImporting(null);
    if (created[0]) open(created[0], true);
    setNotice(t.playlist.imported({title, created: created.length, assigned, skipped}));
  }

  const normalized = query.trim().normalize('NFKC').toLocaleLowerCase('ja');
  const matches = entries.filter(entry=>{
    const note = noteSource(entry);
    const text = fields[entry.kind].filter(field=>!['noteId','playlist'].includes(field)).map(field=>entry.data[field] ?? '').join('\n');
    if (page==='search' && normalized && !text.normalize('NFKC').toLocaleLowerCase('ja').includes(normalized)) return false;
    if (status && note?.data.status!==status) return false;
    return !playlist || (note?.data.playlist || unfiled)===playlist;
  });
  function row(entry:Entry) {
    const note = noteSource(entry);
    return <article className="record" key={entry.id}>
      <div className="record-top"><span className="pill">{t.kinds[entry.kind]}</span>
        {(entry.data.status || entry.data.done) && <span className="pill soft">{entry.data.status ? t.status[entry.data.status as Status] : t.done[entry.data.done as Done]}</span>}
        {entry.data.playlist && <span className="pill soft">{playlistName(entry.data.playlist)}</span>}
      </div>
      <button className="record-title" onClick={()=>open(entry)}>{entry.data.title}</button>
      {(entry.data.body || entry.data.learned) && <p className="snippet">{entry.data.body || entry.data.learned}</p>}
      {note && note.id!==entry.id && <button className="text-button original" onClick={()=>open(note)}>{t.list.originalNote} · {note.data.title}</button>}
    </article>;
  }
  function listing(kind:Kind) {
    const list = matches.filter(entry=>entry.kind===kind);
    // 再生リストで絞り込んだ動画ノートは、再生リストの並び順に並べる。
    if (kind==='note' && playlist && playlist!==unfiled) list.sort(byPlaylist);
    return <section className="panel list-panel">{list.length ? <div className="records">{list.map(row)}</div> : <Blank>{entries.some(entry=>entry.kind===kind) ? t.list.noMatch : t.list.empty[kind]}</Blank>}</section>;
  }
  function filters() {
    return <div className="filters">
      {(page==='notes' || page==='search') && <Filter label={t.labels.status} value={status} options={statuses.map(value=>[value,t.status[value]] as const)} change={setStatus}/>}
      {(page==='notes' || page==='search') && playlists.length > 0 && <Filter label={t.labels.playlist} value={playlist}
        options={[...playlists.map(list=>[list.id, list.title] as const), [unfiled, t.common.unfiled] as const]} change={setPlaylist}/>}
    </div>;
  }
  const pageKind: Partial<Record<Page,Kind>> = {notes:'note',ideas:'idea',tasks:'task'};
  const currentKind = pageKind[page];
  return <div className="shell">
    <a className="skip" href="#main">{t.nav.skip}</a>
    <aside className={menu?'sidebar expanded':'sidebar'}>
      <button className="brand" onClick={()=>visit('dashboard')}><BrandIcon/><span>{t.app.name}<small>{t.app.shortName}</small></span></button>
      <nav aria-label={t.nav.main}>
        {navigation.map(([id,icon])=><button key={id} aria-current={page===id?'page':undefined}
          className={(page===id?'active ':'')+(id==='review'?'nav-break':'')} onClick={()=>visit(id)}>
          <span aria-hidden="true">{icon}</span>{t.nav[id]}</button>)}
      </nav>
      <div className="sidebar-footer"><span>/home/study</span>
        <button className="logout" type="button" onClick={()=>window.location.reload()}>{t.common.reload}</button>
        <form method="post" action="/logout"><button className="logout" type="submit">{t.common.logout}</button></form>
        <LanguageSelect/></div>
    </aside>
    {menu && <div className="scrim" aria-hidden="true" onClick={()=>setMenu(false)}/>}
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle secondary" aria-label={t.nav.menu} aria-expanded={menu} onClick={()=>setMenu(!menu)}>☰</button>
        <span className="crumb">{page==='search' ? t.nav.search : t.nav[page]}</span>
        <form className="search" role="search" onSubmit={event=>{event.preventDefault(); visit('search'); search.current?.blur();}}>
          <span aria-hidden="true">⌕</span><input ref={search} aria-keyshortcuts="/" type="search" aria-label={t.nav.searchPlaceholder} placeholder={t.nav.searchPlaceholder} value={query} onChange={event=>{setQuery(event.target.value); if(page!=='search') visit('search');}}/>
          <kbd className="key-hint" aria-hidden="true">/</kbd>
        </form>
        <button className="primary header-add" title={t.nav.addShortcut} aria-keyshortcuts="n" onClick={()=>open(newEntry(currentKind ?? 'note'))}><span aria-hidden="true">+</span> {t.list.add[currentKind ?? 'note']}</button>
      </header>
      <main id="main" className="main">
        {!draft && error && <p className="message error" role="alert">{error}</p>}
        {!draft && notice && <p className="message" role="status">{notice}</p>}
        {page==='dashboard' ? <>
          <div className="page-title"><h1>{t.nav.dashboard}</h1><p>{t.app.tagline}</p></div>
          <section className={latest ? 'hero has-note' : 'hero'} aria-labelledby="resume">
            <pre className="hero-art" aria-hidden="true">{dunes}</pre>
            <div className="hero-content">
              <span className="hero-label"><span aria-hidden="true">◷</span> {t.dashboard.resumeLabel}</span>
              <h2 id="resume">{latest ? latest.data.title : t.dashboard.startFirst}</h2>
              {latest ? <dl className="summary">
                {summaries.map(field=><div key={field}><dt>{t.labels[field]}</dt><dd>{latest.data[field] || t.common.unwritten}</dd></div>)}
              </dl> : <p>{t.dashboard.startFirstHint}</p>}
              <div className="actions">
                <button className="hero-button" onClick={()=>open(latest ?? newEntry('note'))}>{latest ? t.dashboard.noteWhileWatching : '+ ' + t.dashboard.registerFirst}</button>
                {!latest && <button className="hero-link" onClick={()=>setImporting({})}>{t.list.importFromPlaylist}</button>}
                {latest && videoLink(latest) && <a className="hero-link" href={videoLink(latest)} target="_blank" rel="noreferrer">{t.dashboard.resumeVideo}{latestTime && ` · ${latestTime}`}</a>}
                {latestNext && <button className="hero-link" onClick={()=>open(latestNext, true)}>{t.dashboard.nextVideo} · {latestNext.data.title}</button>}
                {latest?.data.next?.trim() && <button className="hero-link" disabled={busy} onClick={()=>void mutate({fromNext:latest.id})}>{t.dashboard.makeTask}</button>}
              </div>
            </div>
          </section>
          <section className="progress"><div className="section-heading"><h2>{t.dashboard.progress}</h2><span>{t.dashboard.registered(notes.length)}</span></div>
            <div className="metrics">{statuses.map((value,index)=><button key={value} className="metric" onClick={()=>{visit('notes');setStatus(value);}}><span><i className={'status-'+index}/>{t.status[value]}</span><strong>{notes.filter(note=>note.data.status===value).length}</strong></button>)}</div>
          </section>
          {loaded && <section className="playlists" aria-labelledby="playlists-title">
            <div className="section-heading"><h2 id="playlists-title">{t.dashboard.playlists}</h2><button className="text-button" onClick={()=>setImporting({})}>+ {t.dashboard.addPlaylist}</button></div>
            {playlists.length ? <div className="playlist-cards">{playlists.map(list=>{
              const videos = members(list.id);
              const watched = videos.filter(note=>!unwatched.has(note.data.status ?? '')).length;
              const next = upNext(undefined, list.id);
              return <article className="playlist-card" key={list.id}>
                <button className="playlist-card-title" onClick={()=>{visit('notes'); setPlaylist(list.id);}}>{list.title}</button>
                <div className="playlist-meter" aria-hidden="true"><i style={{width:`${videos.length ? watched / videos.length * 100 : 0}%`}}/></div>
                <span className="playlist-count">{t.dashboard.watchedCount(watched, videos.length)}</span>
                {next?.data.playlist===list.id ? <button className="text-button playlist-next" onClick={()=>open(next, true)}>{t.dashboard.continueFrom} · {next.data.title}</button>
                  : <span className="playlist-count">{videos.length ? t.dashboard.allWatched : t.dashboard.noVideos}</span>}
                <button className="text-button playlist-reload" onClick={()=>setImporting({initial:list})}>{t.common.reloadList}</button>
              </article>;
            })}</div> : <Blank>{t.dashboard.playlistsEmpty}</Blank>}
          </section>}
          {loaded && <ActivityCalendar dates={watchedDates}/>}
          <div className="dashboard-grid">
            <section className="panel"><div className="section-heading"><h2><span aria-hidden="true">✓</span> {t.dashboard.nextTasks}</h2><button className="text-button" onClick={()=>visit('tasks')}>{t.common.viewAll}</button></div>
              {tasks.length ? tasks.slice(0,4).map(row) : <Blank>{t.dashboard.noOpenTasks}</Blank>}
            </section>
            <section className="panel"><div className="section-heading"><h2><span aria-hidden="true">☆</span> {t.nav.review}</h2><button className="text-button" onClick={()=>visit('review')}>{t.common.viewAll}</button></div>
              <Blank>{t.dashboard.reviewCount(entries.reduce((total,entry)=>total+reviewMarks(entry).length,0))}</Blank>
            </section>
          </div>
        </> : <>
          <div className="page-title title-row"><div><h1>{page==='search' ? t.nav.searchTitle : t.nav[page]}</h1></div>
            {currentKind && <div className="title-actions">
              {currentKind==='note' && <button className="secondary" onClick={()=>setImporting({})}>{t.list.importFromPlaylist}</button>}
              <button className="primary" onClick={()=>open(newEntry(currentKind))}>+ {t.list.add[currentKind]}</button>
            </div>}
          </div>
          {filters()}
          {currentKind && listing(currentKind)}
          {page==='search' && <section className="panel list-panel">{matches.length ? <div className="records">{matches.map(row)}</div> : <Blank>{t.list.noMatch}</Blank>}</section>}
          {page==='review' && <section className="panel list-panel">
            {!entries.some(entry=>reviewMarks(entry).length) && <Blank>{t.review.empty}</Blank>}
            {entries.flatMap(entry=>reviewMarks(entry).map(field=><article className="record" key={entry.id+field}>
              <span className="pill">{t.labels[field]}</span><button className="record-title" onClick={()=>open(entry)}>{entry.data.title}</button>
              <p className="preserve">{entry.data[field] || t.common.unwritten}</p>
              <button className="text-button" disabled={busy} onClick={()=>void mutate({entry:{...entry,review:entry.review.filter(item=>item!==field)}})}>{t.review.unmark}</button>
            </article>))}
          </section>}
          {page==='history' && <section className="panel list-panel">
            {changes.length ? changes.map(change=><History key={change.id} change={change} recordName={recordName} playlistName={playlistName}/>) : <Blank>{t.history.empty}</Blank>}
          </section>}
        </>}
        {!loaded && !error && <p className="loading" role="status">{t.common.loading}</p>}
      </main>
    </div>
    <nav className="tabbar" aria-label={t.nav.quick}>
      {tabs.slice(0,2).map(([id,key,icon])=><button key={id} className={page===id && !menu?'active':''} aria-current={page===id?'page':undefined} onClick={()=>visit(id)}><span aria-hidden="true">{icon}</span>{t.nav[key]}</button>)}
      <button className="tab-add" aria-label={t.list.add[currentKind ?? 'note']} onClick={()=>{setMenu(false); open(newEntry(currentKind ?? 'note'));}}><span aria-hidden="true">+</span>{t.list.addShort[currentKind ?? 'note']}</button>
      {tabs.slice(2).map(([id,key,icon])=><button key={id} className={page===id && !menu?'active':''} aria-current={page===id?'page':undefined} onClick={()=>visit(id)}><span aria-hidden="true">{icon}</span>{t.nav[key]}</button>)}
      <button className={menu?'active':''} aria-expanded={menu} onClick={()=>setMenu(!menu)}><span aria-hidden="true">☰</span>{t.nav.menu}</button>
    </nav>
    {importing && !draft && <PlaylistImport entries={entries} playlists={playlists} initial={importing.initial} close={()=>setImporting(null)} imported={imported}/>}
    {draft && <Editor key={draft.id} entry={draft} entries={entries} links={links} relate={relate} playlists={playlists} busy={busy} error={error} notice={notice} remember={remember}
      upNext={draft.kind==='note' ? upNext(draft) : undefined} upPrev={draft.kind==='note' ? upPrev(draft) : undefined} autoplay={autoplay===draft.id}
      move={(resetPlayback,direction,watched)=>void move(draft, resetPlayback, direction, watched)} promoted={(id,revision)=>void promoted(id,revision)}
      change={setDraft} close={()=>{setDraft(null);setError('');}} save={resetPlayback=>void mutate({entry:draft, resetPlayback}, draft.kind==='note')}
      open={open} linked={linked} makeTask={()=>void mutate({fromNext:draft.id})}/>}
  </div>;
}

function Editor({entry, entries, links, relate, playlists, busy, error, notice, remember, upNext, upPrev, autoplay, move, promoted, change, close, save, open, linked, makeTask}: {
  remember:(id:string, position:PlaybackPosition)=>void;
  upNext:Entry | undefined; upPrev:Entry | undefined; autoplay:boolean;
  move:(resetPlayback:boolean, direction:'next'|'prev', watched?:boolean)=>void; promoted:(id:string, revision:number)=>void;
  entry:Entry; entries:Entry[]; links:Link[]; relate:(a:string, b:string, on:boolean)=>Promise<void>; playlists:Playlist[]; busy:boolean; error:string; notice:string; change:(entry:Entry)=>void; close:()=>void; save:(resetPlayback:boolean)=>void;
  open:(entry:Entry)=>void; linked:(id:string,kind:Kind)=>Entry[]; makeTask:()=>void;
}) {
  const {t} = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState(entry);
  const [editingTime, setEditingTime] = useState(false);
  if (original.revision !== entry.revision) {
    // サーバー側で学習状態だけが進んだ場合は、保存済みの内容を基準にして未保存のメモを「未保存」のまま残す。
    const current = entries.find(item=>item.id===entry.id);
    setOriginal(current?.revision === entry.revision ? current : entry);
    setEditingTime(false);
  }
  const sourceDetails = useRef<HTMLDetailsElement>(null);
  const savedNote = entry.revision > 0 && entry.kind === 'note';
  const overridingTime = editingTime && savedNote;
  const edited = overridingTime || fields[entry.kind].some(field=>(original.data[field] ?? '') !== (entry.data[field] ?? '')) ||
      original.review.length !== entry.review.length || entry.review.some(field=>!original.review.includes(field));
  function leave(action:()=>void) {
    if (!edited || window.confirm(t.editor.discard)) action();
  }
  useEffect(()=>{ dialog.current?.showModal(); },[]);
  useEffect(()=>{
    if (!edited) return;
    function warn(event:BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return ()=>window.removeEventListener('beforeunload', warn);
  }, [edited]);
  const {kind, data, review} = entry;
  const set = (field:Field,value:string) => {
    if (field === 'time') setEditingTime(true);
    change({...entry,data:{...data,[field]:value}});
  };
  const noteOptions = entries.filter(item=>item.kind==='note');
  const tracked = entries.find(item=>item.id===entry.id);
  const playbackSeconds = tracked?.resumeGeneration === original.resumeGeneration ? tracked?.resumeSeconds : original.resumeSeconds;
  function input(field:Field, options?:readonly (readonly [string,string])[]) {
    const choices = (items:Entry[]) => items.map(item=>({id:item.id, title:item.data.title ?? ''}));
    const relation = field==='noteId' ? choices(noteOptions) : field==='playlist' ? playlists : undefined;
    const id = 'field-'+field;
    return <div className="field" key={field}>
      <div className="field-label"><label htmlFor={id}>{t.labels[field]}{field==='title' && <span className="required"> {t.common.required}</span>}</label>
        {reviewable[kind].includes(field) && <label className="review-check"><input type="checkbox" checked={review.includes(field)}
          onChange={event=>change({...entry,review:event.target.checked ? [...review,field] : review.filter(value=>value!==field)})}/> {t.review.mark}<span className="sr-only"> · {t.labels[field]}</span></label>}
      </div>
      {relation ? <select id={id} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}>
        <option value="">{field==='playlist' ? t.common.unfiled : t.editor.unlinked}</option>{relation.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select> : options ? <select id={id} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}>
        {options.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select> : multi.has(field) ? <textarea id={id} rows={4} maxLength={30000} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}/>
        : <input id={id} autoFocus={field==='title' && !savedNote} type={field==='watched'?'date':field==='url'?'url':'text'} required={field==='title'}
          maxLength={field==='title'?200:field==='time'?20:undefined} placeholder={field==='time'?t.editor.timePlaceholder:undefined} value={field==='time' && !editingTime && playbackSeconds != null ? formatPosition(playbackSeconds) : data[field] ?? ''} onChange={event=>set(field,event.target.value)}/>}
    </div>;
  }
  const sourceNote = noteOptions.find(item=>item.id===data.noteId);
  const stored = entries.find(item=>item.id===entry.id);
  const submit = (event:FormEvent) => {event.preventDefault(); save(editingTime);};
  return <dialog ref={dialog} className={savedNote ? 'editor study-editor' : 'editor'} aria-labelledby="editor-title" onCancel={event=>{event.preventDefault();if(!busy) leave(close);}}>
    <form onSubmit={submit} onKeyDown={event=>{
      if ((event.ctrlKey || event.metaKey) && (event.key==='Enter' || event.key==='s' || event.key==='S')) { event.preventDefault(); if (!busy) event.currentTarget.requestSubmit(); }
    }}>
      <div className="editor-head"><div><span className="pill">{t.kinds[kind]}</span><h2 id="editor-title">{savedNote ? data.title : entry.revision ? t.editor.edit : t.list.add[kind]}</h2></div><button type="button" className="secondary close" disabled={busy} aria-label={t.common.close} onClick={()=>leave(close)}>×</button></div>
      <div className="editor-body">
        {savedNote && <StudyVideo key={original.resumeGeneration ?? 0} note={original} remember={remember} editSource={()=>{
          if (sourceDetails.current) sourceDetails.current.open = true;
          dialog.current?.querySelector<HTMLInputElement>('#field-url')?.focus();
        }} upNext={upNext} upPrev={upPrev} autoplay={autoplay} busy={busy} promoted={promoted}
          finishHint={unwatched.has(data.status ?? '') ? t.editor.finishAdvance(t.status[statuses[2]]) : t.editor.finishKeep}
          next={watched=>move(editingTime, 'next', watched)} previous={()=>move(editingTime, 'prev')} keepNoting={()=>change(markWatched(entry))}/>}
        <fieldset disabled={busy}>
          {kind!=='note' && input('title')}
          {kind==='note' && <>
            {!savedNote && <>{input('title')}{input('url')}</>}
            <section className="study-memo"><h3>{t.editor.videoMemo}</h3>{input('learned')}</section>
            <details ref={sourceDetails} className="note-fold">
              <summary>{t.editor.videoInfo}</summary>
              {savedNote && <>{input('title')}{input('url')}</>}
              {playlists.length > 0 && input('playlist')}
              <div className="field-grid">{input('status',statuses.map(value=>[value,t.status[value]] as const))}{input('watched')}</div>{input('time')}
            </details>
            <details className="note-fold"><summary>{t.editor.thoughts}</summary>{input('important')}{input('interpretation')}</details>
            <details className="note-fold"><summary>{t.editor.practice}</summary>{input('result')}{input('obstacle')}{input('next')}
              {stored?.data.next?.trim() && stored.data.next===data.next && <button type="button" className="secondary" onClick={()=>leave(makeTask)}>{t.dashboard.makeTask}</button>}
            </details>
            <details className="note-fold"><summary>{t.editor.related}</summary>
              {entry.revision ? (['idea','task'] as const).map(childKind=><div key={childKind} className="related">
                <strong>{t.kinds[childKind]}</strong>
                {linked(entry.id,childKind).map(item=><button key={item.id} type="button" className="text-button" onClick={()=>leave(()=>open(item))}>{item.data.title}</button>)}
                <button type="button" className="secondary" onClick={()=>leave(()=>open(newEntry(childKind,{noteId:entry.id})))}>+ {t.list.add[childKind]}</button>
              </div>) : <p className="hint">{t.editor.saveFirst}</p>}
            </details>
          </>}
          {kind==='idea' && <>{input('body')}{input('noteId')}</>}
          {kind==='task' && <>{input('body')}{input('noteId')}{input('done',doneStates.map(value=>[value,t.done[value]] as const))}{input('result')}</>}
          {sourceNote && <button type="button" className="text-button" onClick={()=>leave(()=>open(sourceNote))}>{t.editor.openOriginal} · {sourceNote.data.title}</button>}
        </fieldset>
        {entry.revision > 0 && <RelatedRecords entry={original} entries={entries} links={links}
          open={item=>leave(()=>open(item))} relate={(otherId, on)=>relate(entry.id, otherId, on)}/>}
      </div>
      {error && <p className="message error editor-error" role="alert">{error}</p>}
      <div className="editor-foot">{savedNote && <span className="study-save-state" role="status">{edited ? t.editor.unsaved : notice}</span>}<span className="save-hint" aria-hidden="true"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> {t.editor.saveHint}</span><button type="button" className="secondary" onClick={()=>leave(close)} disabled={busy}>{savedNote ? t.common.close : t.common.cancel}</button><button className="primary" type="submit" disabled={busy}>{busy?t.common.saving:kind==='note' && !entry.revision ? t.editor.registerAndStart : t.common.save}</button></div>
    </form>
  </dialog>;
}

function History({change, recordName, playlistName}: {change:Change;recordName:(id:string)=>string;playlistName:(id:string)=>string}) {
  const {t, locale} = useI18n();
  const {before,after} = change;
  const rows = fields[change.kind].filter(field=>(before?.data[field] ?? '') !== (after.data[field] ?? ''));
  const flags = reviewable[change.kind].filter(field=>Boolean(before?.review.includes(field))!==after.review.includes(field));
  function display(field:Field, value:string | undefined) {
    return value ? (field==='noteId' ? `${recordName(value)} (${value})` : field==='playlist' ? playlistName(value) : value) : '—';
  }
  return <details className="history">
    <summary><span>{after.data.title}</span><span>{before ? t.history.edited : t.history.created} · {t.kinds[change.kind]} · {date(change.at, locale)}</span></summary>
    <div className="diff">
      <div className="diff-row diff-head"><span>{t.history.field}</span><span>{t.history.before}</span><span>{t.history.after}</span></div>
      {rows.map(field=><div className="diff-row" key={field}><strong>{t.labels[field]}</strong><span>{display(field,before?.data[field])}</span><span>{display(field,after.data[field])}</span></div>)}
      {flags.map(field=><div className="diff-row" key={field+'-review'}><strong>{t.history.review(t.labels[field])}</strong><span>{before?.review.includes(field)?t.history.marked:t.history.unmarked}</span><span>{after.review.includes(field)?t.history.marked:t.history.unmarked}</span></div>)}
    </div>
  </details>;
}
