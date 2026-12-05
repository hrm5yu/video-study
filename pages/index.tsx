import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { StudyVideo } from '../src/StudyVideo';
import { ActivityCalendar } from '../src/ActivityCalendar';
import { PlaylistImport } from '../src/PlaylistImport';
import { BrandIcon } from '../src/BrandIcon';
import { RelatedRecords } from '../src/RelatedRecords';
import type { ImportResult } from '../src/PlaylistImport';
import { fields, formatPosition, kinds, labels, newEntry, noteFields, reviewable, reviewMarks, statuses, videoLink, youtubeVideoId } from '../src/model';
import type { Change, Entry, Field, Kind, Link, PlaybackPosition, Playlist, Snapshot } from '../src/model';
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
  ['dashboard','ダッシュボード','▦'], ['notes','動画ノート','▤'], ['ideas','アイデア','◇'],
  ['tasks','実践課題','✓'],
  ['review','あとで見直す','☆'], ['history','変更履歴','◷'],
] as const;
type Page = typeof navigation[number][0] | 'search';
const tabs = [['dashboard','ホーム','▦'],['notes','ノート','▤'],['tasks','課題','✓']] as const;
const empty: Snapshot = {entries:[],changes:[],playlists:[],links:[]};
const unfiled = '__none';
const summaries = ['learned','obstacle','next'] as const;
const date = (value: string) => new Intl.DateTimeFormat('ja-JP', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tokyo'}).format(new Date(value));
const multi = new Set<Field>([...noteFields, 'body']);
const unwatched = new Set<string>([statuses[0], statuses[1]]);
// 最後まで見たノートは「整理中」に進め、視聴日が空なら今日（日本時間）を入れる。
function markWatched(entry: Entry): Entry {
  const data = {...entry.data};
  if (unwatched.has(data.status ?? '')) data.status = statuses[2];
  if (!data.watched) data.watched = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Tokyo'}).format(new Date());
  return {...entry, data};
}

function Filter({label, value, options, change}: {label:string;value:string;options:readonly (string | readonly [string,string])[];change:(value:string)=>void}) {
  const id = useId();
  return <div className="filter"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={event=>change(event.target.value)}>
    <option value="">すべて</option>{options.map(option=>typeof option==='string' ? <option key={option}>{option}</option> : <option key={option[0]} value={option[0]}>{option[1]}</option>)}
  </select></div>;
}
function Blank({children}: {children:React.ReactNode}) { return <p className="blank">{children}</p>; }

export default function Home() {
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
    if (!response.ok) throw new Error('記録を読み込めませんでした。ページを再読み込みしてください。');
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
  const tasks = entries.filter(entry=>entry.kind==='task' && entry.data.done!=='完了');
  // 次の動画は、未着手・視聴中のノートを登録順に並べ、今のノートより後に登録したものを優先する（なければ先頭に戻る）。
  const registeredAt = new Map(changes.filter(change=>!change.before).map(change=>[change.recordId, change.at]));
  const order = (entry:Entry) => registeredAt.get(entry.id) ?? entry.updatedAt;
  const byOrder = (a:Entry,b:Entry) => order(a).localeCompare(order(b));
  const playlistById = new Map(playlists.map(list=>[list.id, list]));
  const playlistName = (id:string) => playlistById.get(id)?.title ?? '削除された再生リスト';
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
      if (response.status===401) throw new Error('ログインの有効期限が切れました。入力内容をコピーしてから、ページを再読み込みしてください。');
      if (!response.ok) {
        const failure = await response.json().catch(()=>null) as {error?:string} | null;
        throw new Error(failure?.error ?? '保存できませんでした。入力を保持しています。');
      }
      const saved:Entry = await response.json();
      setDraft('fromNext' in body || keepOpen ? saved : null);
      setNotice('fromNext' in body ? '元の動画ノートに紐づいた課題を開きました。' : '保存しました。');
      await reload();
      return saved;
    } catch (failure) { setError((failure as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }

  // 関連付けは記録の本文とは別に保存するので、編集中の未保存の内容はそのまま残る。
  async function relate(a:string, b:string, on:boolean) {
    const response = await fetch('/api/links', {method:on?'POST':'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({a,b})});
    if (response.status===401) throw new Error('ログインの有効期限が切れました。入力内容をコピーしてから、ページを再読み込みしてください。');
    if (!response.ok) throw new Error((await response.json().catch(()=>null) as {error?:string} | null)?.error ?? '関連付けを保存できませんでした。');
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
    setNotice(`再生リスト「${title}」を保存しました。` + (created.length ? `${created.length} 本の動画を登録しました。` : '') +
      (assigned ? `登録済みの ${assigned} 本をこの再生リストに入れました。` : '') + (skipped ? `登録済みの ${skipped} 本は飛ばしました。` : ''));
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
      <div className="record-top"><span className="pill">{kinds[entry.kind]}</span>
        {(entry.data.status || entry.data.done) && <span className="pill soft">{entry.data.status || entry.data.done}</span>}
        {entry.data.playlist && <span className="pill soft">{playlistName(entry.data.playlist)}</span>}
      </div>
      <button className="record-title" onClick={()=>open(entry)}>{entry.data.title}</button>
      {(entry.data.body || entry.data.learned) && <p className="snippet">{entry.data.body || entry.data.learned}</p>}
      {note && note.id!==entry.id && <button className="text-button original" onClick={()=>open(note)}>元の動画ノート · {note.data.title}</button>}
    </article>;
  }
  function listing(kind:Kind) {
    const list = matches.filter(entry=>entry.kind===kind);
    // 再生リストで絞り込んだ動画ノートは、再生リストの並び順に並べる。
    if (kind==='note' && playlist && playlist!==unfiled) list.sort(byPlaylist);
    return <section className="panel list-panel">{list.length ? <div className="records">{list.map(row)}</div> : <Blank>{entries.some(entry=>entry.kind===kind) ? '条件に一致する記録がありません。' : `まだ${kinds[kind]}の記録がありません。`}</Blank>}</section>;
  }
  function filters() {
    return <div className="filters">
      {(page==='notes' || page==='search') && <Filter label="学習状態" value={status} options={statuses} change={setStatus}/>}
      {(page==='notes' || page==='search') && playlists.length > 0 && <Filter label="再生リスト" value={playlist}
        options={[...playlists.map(list=>[list.id, list.title] as const), [unfiled, '未分類'] as const]} change={setPlaylist}/>}
    </div>;
  }
  const pageKind: Partial<Record<Page,Kind>> = {notes:'note',ideas:'idea',tasks:'task'};
  const currentKind = pageKind[page];
  return <div className="shell">
    <a className="skip" href="#main">本文に移動</a>
    <aside className={menu?'sidebar expanded':'sidebar'}>
      <button className="brand" onClick={()=>visit('dashboard')}><BrandIcon/><span>動画学習ノート<small>学習ノート</small></span></button>
      <nav aria-label="メインメニュー">
        {navigation.map(([id,label,icon])=><button key={id} aria-current={page===id?'page':undefined}
          className={(page===id?'active ':'')+(id==='review'?'nav-break':'')} onClick={()=>visit(id)}>
          <span aria-hidden="true">{icon}</span>{label}</button>)}
      </nav>
      <div className="sidebar-footer"><span>/home/study</span>
        <button className="logout" type="button" onClick={()=>window.location.reload()}>再読み込み</button>
        <form method="post" action="/logout"><button className="logout" type="submit">ログアウト</button></form></div>
    </aside>
    {menu && <div className="scrim" aria-hidden="true" onClick={()=>setMenu(false)}/>}
    <div className="workspace">
      <header className="topbar">
        <button className="menu-toggle secondary" aria-label="メニュー" aria-expanded={menu} onClick={()=>setMenu(!menu)}>☰</button>
        <span className="crumb">{navigation.find(([id])=>id===page)?.[1] ?? '検索'}</span>
        <form className="search" role="search" onSubmit={event=>{event.preventDefault(); visit('search'); search.current?.blur();}}>
          <span aria-hidden="true">⌕</span><input ref={search} aria-keyshortcuts="/" type="search" aria-label="タイトル・本文を検索" placeholder="タイトル・本文を検索" value={query} onChange={event=>{setQuery(event.target.value); if(page!=='search') visit('search');}}/>
          <kbd className="key-hint" aria-hidden="true">/</kbd>
        </form>
        <button className="primary header-add" title="ショートカット: N" aria-keyshortcuts="n" onClick={()=>open(newEntry(currentKind ?? 'note'))}><span aria-hidden="true">＋</span> {currentKind && currentKind!=='note' ? kinds[currentKind]+'を追加' : '動画を登録'}</button>
      </header>
      <main id="main" className="main">
        {!draft && error && <p className="message error" role="alert">{error}</p>}
        {!draft && notice && <p className="message" role="status">{notice}</p>}
        {page==='dashboard' ? <>
          <div className="page-title"><h1>ダッシュボード</h1><p>動画で学び、小さく試して、次の実践へ。</p></div>
          <section className={latest ? 'hero has-note' : 'hero'} aria-labelledby="resume">
            <pre className="hero-art" aria-hidden="true">{dunes}</pre>
            <div className="hero-content">
              <span className="hero-label"><span aria-hidden="true">◷</span> 前回の続き</span>
              <h2 id="resume">{latest ? latest.data.title : '最初の動画から始めよう'}</h2>
              {latest ? <dl className="summary">
                {summaries.map(field=><div key={field}><dt>{labels[field]}</dt><dd>{latest.data[field] || '未記入'}</dd></div>)}
              </dl> : <p>学びたい動画を登録して、気づきや試したいことを記録しましょう。</p>}
              <div className="actions">
                <button className="hero-button" onClick={()=>open(latest ?? newEntry('note'))}>{latest ? '動画を見ながらメモ' : '＋ 最初の動画を登録'}</button>
                {!latest && <button className="hero-link" onClick={()=>setImporting({})}>再生リストから登録</button>}
                {latest && videoLink(latest) && <a className="hero-link" href={videoLink(latest)} target="_blank" rel="noreferrer">動画を再開{latestTime && ` · ${latestTime}`}</a>}
                {latestNext && <button className="hero-link" onClick={()=>open(latestNext, true)}>次の動画へ · {latestNext.data.title}</button>}
                {latest?.data.next?.trim() && <button className="hero-link" disabled={busy} onClick={()=>void mutate({fromNext:latest.id})}>次に試すことを課題化</button>}
              </div>
            </div>
          </section>
          <section className="progress"><div className="section-heading"><h2>学習の進捗</h2><span>登録済み {notes.length} 本</span></div>
            <div className="metrics">{statuses.map((value,index)=><button key={value} className="metric" onClick={()=>{visit('notes');setStatus(value);}}><span><i className={'status-'+index}/>{value}</span><strong>{notes.filter(note=>note.data.status===value).length}</strong></button>)}</div>
          </section>
          {loaded && <section className="playlists" aria-labelledby="playlists-title">
            <div className="section-heading"><h2 id="playlists-title">再生リストごとの進捗</h2><button className="text-button" onClick={()=>setImporting({})}>＋ 再生リストを登録</button></div>
            {playlists.length ? <div className="playlist-cards">{playlists.map(list=>{
              const videos = members(list.id);
              const watched = videos.filter(note=>!unwatched.has(note.data.status ?? '')).length;
              const next = upNext(undefined, list.id);
              return <article className="playlist-card" key={list.id}>
                <button className="playlist-card-title" onClick={()=>{visit('notes'); setPlaylist(list.id);}}>{list.title}</button>
                <div className="playlist-meter" aria-hidden="true"><i style={{width:`${videos.length ? watched / videos.length * 100 : 0}%`}}/></div>
                <span className="playlist-count">視聴済み {watched} / {videos.length} 本</span>
                {next?.data.playlist===list.id ? <button className="text-button playlist-next" onClick={()=>open(next, true)}>続きから · {next.data.title}</button>
                  : <span className="playlist-count">{videos.length ? 'すべて見終えました。' : '動画がありません。'}</span>}
                <button className="text-button playlist-reload" onClick={()=>setImporting({initial:list})}>読み込み直す</button>
              </article>;
            })}</div> : <Blank>YouTube の再生リストをカテゴリとして登録すると、ここで再生リストごとに続きから見られます。</Blank>}
          </section>}
          {loaded && <ActivityCalendar dates={watchedDates}/>}
          <div className="dashboard-grid">
            <section className="panel"><div className="section-heading"><h2><span aria-hidden="true">✓</span> 次の実践課題</h2><button className="text-button" onClick={()=>visit('tasks')}>一覧を見る</button></div>
              {tasks.length ? tasks.slice(0,4).map(row) : <Blank>未完了の実践課題はありません。</Blank>}
            </section>
            <section className="panel"><div className="section-heading"><h2><span aria-hidden="true">☆</span> あとで見直す</h2><button className="text-button" onClick={()=>visit('review')}>一覧を見る</button></div>
              <Blank>{entries.reduce((total,entry)=>total+reviewMarks(entry).length,0)} 件の項目が見直し対象です。</Blank>
            </section>
          </div>
        </> : <>
          <div className="page-title title-row"><div><h1>{navigation.find(([id])=>id===page)?.[1] ?? 'タイトル・本文の検索'}</h1></div>
            {currentKind && <div className="title-actions">
              {currentKind==='note' && <button className="secondary" onClick={()=>setImporting({})}>再生リストから登録</button>}
              <button className="primary" onClick={()=>open(newEntry(currentKind))}>＋ {currentKind==='note'?'動画を登録':kinds[currentKind]+'を追加'}</button>
            </div>}
          </div>
          {filters()}
          {currentKind && listing(currentKind)}
          {page==='search' && <section className="panel list-panel">{matches.length ? <div className="records">{matches.map(row)}</div> : <Blank>条件に一致する記録がありません。</Blank>}</section>}
          {page==='review' && <section className="panel list-panel">
            {!entries.some(entry=>reviewMarks(entry).length) && <Blank>見直す項目はありません。編集画面で項目ごとに印を付けられます。</Blank>}
            {entries.flatMap(entry=>reviewMarks(entry).map(field=><article className="record" key={entry.id+field}>
              <span className="pill">{labels[field]}</span><button className="record-title" onClick={()=>open(entry)}>{entry.data.title}</button>
              <p className="preserve">{entry.data[field] || '未記入'}</p>
              <button className="text-button" disabled={busy} onClick={()=>void mutate({entry:{...entry,review:entry.review.filter(item=>item!==field)}})}>見直しの印を外す</button>
            </article>))}
          </section>}
          {page==='history' && <section className="panel list-panel">
            {changes.length ? changes.map(change=><History key={change.id} change={change} recordName={recordName} playlistName={playlistName}/>) : <Blank>記録を保存すると、変更した項目と変更前後の内容が表示されます。</Blank>}
          </section>}
        </>}
        {!loaded && !error && <p className="loading" role="status">記録を読み込み中…</p>}
      </main>
    </div>
    <nav className="tabbar" aria-label="クイックメニュー">
      {tabs.slice(0,2).map(([id,label,icon])=><button key={id} className={page===id && !menu?'active':''} aria-current={page===id?'page':undefined} onClick={()=>visit(id)}><span aria-hidden="true">{icon}</span>{label}</button>)}
      <button className="tab-add" aria-label={currentKind && currentKind!=='note' ? kinds[currentKind]+'を追加' : '動画を登録'} onClick={()=>{setMenu(false); open(newEntry(currentKind ?? 'note'));}}><span aria-hidden="true">＋</span>{currentKind && currentKind!=='note' ? '追加' : '登録'}</button>
      {tabs.slice(2).map(([id,label,icon])=><button key={id} className={page===id && !menu?'active':''} aria-current={page===id?'page':undefined} onClick={()=>visit(id)}><span aria-hidden="true">{icon}</span>{label}</button>)}
      <button className={menu?'active':''} aria-expanded={menu} onClick={()=>setMenu(!menu)}><span aria-hidden="true">☰</span>メニュー</button>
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
    if (!edited || window.confirm('未保存の編集を破棄しますか？')) action();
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
  function input(field:Field, options?:readonly string[]) {
    const choices = (items:Entry[]) => items.map(item=>({id:item.id, title:item.data.title ?? ''}));
    const relation = field==='noteId' ? choices(noteOptions) : field==='playlist' ? playlists : undefined;
    const id = 'field-'+field;
    return <div className="field" key={field}>
      <div className="field-label"><label htmlFor={id}>{labels[field]}{field==='title' && <span className="required"> 必須</span>}</label>
        {reviewable[kind].includes(field) && <label className="review-check"><input type="checkbox" checked={review.includes(field)}
          onChange={event=>change({...entry,review:event.target.checked ? [...review,field] : review.filter(value=>value!==field)})}/> 見直す<span className="sr-only"> · {labels[field]}</span></label>}
      </div>
      {relation ? <select id={id} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}>
        <option value="">{field==='playlist' ? '未分類' : '関連付けなし'}</option>{relation.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select> : options ? <select id={id} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}>
        {options.map(value=><option key={value}>{value}</option>)}
      </select> : multi.has(field) ? <textarea id={id} rows={4} maxLength={30000} value={data[field] ?? ''} onChange={event=>set(field,event.target.value)}/>
        : <input id={id} autoFocus={field==='title' && !savedNote} type={field==='watched'?'date':field==='url'?'url':'text'} required={field==='title'}
          maxLength={field==='title'?200:field==='time'?20:undefined} placeholder={field==='time'?'例 12:34':undefined} value={field==='time' && !editingTime && playbackSeconds != null ? formatPosition(playbackSeconds) : data[field] ?? ''} onChange={event=>set(field,event.target.value)}/>}
    </div>;
  }
  const sourceNote = noteOptions.find(item=>item.id===data.noteId);
  const stored = entries.find(item=>item.id===entry.id);
  const submit = (event:FormEvent) => {event.preventDefault(); save(editingTime);};
  return <dialog ref={dialog} className={savedNote ? 'editor study-editor' : 'editor'} aria-labelledby="editor-title" onCancel={event=>{event.preventDefault();if(!busy) leave(close);}}>
    <form onSubmit={submit} onKeyDown={event=>{
      if ((event.ctrlKey || event.metaKey) && (event.key==='Enter' || event.key==='s' || event.key==='S')) { event.preventDefault(); if (!busy) event.currentTarget.requestSubmit(); }
    }}>
      <div className="editor-head"><div><span className="pill">{kinds[kind]}</span><h2 id="editor-title">{savedNote ? data.title : entry.revision ? '記録を編集' : kind==='note' ? '動画を登録' : kinds[kind]+'を追加'}</h2></div><button type="button" className="secondary close" disabled={busy} aria-label="閉じる" onClick={()=>leave(close)}>×</button></div>
      <div className="editor-body">
        {savedNote && <StudyVideo key={original.resumeGeneration ?? 0} note={original} remember={remember} editSource={()=>{
          if (sourceDetails.current) sourceDetails.current.open = true;
          dialog.current?.querySelector<HTMLInputElement>('#field-url')?.focus();
        }} upNext={upNext} upPrev={upPrev} autoplay={autoplay} busy={busy} promoted={promoted}
          finishHint={unwatched.has(data.status ?? '') ? 'ノートを保存し、学習状態を「整理中」にします。' : 'ノートを保存してから移動します。'}
          next={watched=>move(editingTime, 'next', watched)} previous={()=>move(editingTime, 'prev')} keepNoting={()=>change(markWatched(entry))}/>}
        <fieldset disabled={busy}>
          {kind!=='note' && input('title')}
          {kind==='note' && <>
            {!savedNote && <>{input('title')}{input('url')}</>}
            <section className="study-memo"><h3>視聴メモ</h3>{input('learned')}</section>
            <details ref={sourceDetails} className="note-fold">
              <summary>動画の情報・再開位置</summary>
              {savedNote && <>{input('title')}{input('url')}</>}
              {playlists.length > 0 && input('playlist')}
              <div className="field-grid">{input('status',statuses)}{input('watched')}</div>{input('time')}
            </details>
            <details className="note-fold"><summary>重要な考え方・自分の解釈</summary>{input('important')}{input('interpretation')}</details>
            <details className="note-fold"><summary>実践結果・次に試すこと</summary>{input('result')}{input('obstacle')}{input('next')}
              {stored?.data.next?.trim() && stored.data.next===data.next && <button type="button" className="secondary" onClick={()=>leave(makeTask)}>次に試すことを課題化</button>}
            </details>
            <details className="note-fold"><summary>関連するアイデア・実践課題</summary>
              {entry.revision ? (['idea','task'] as const).map(childKind=><div key={childKind} className="related">
                <strong>{kinds[childKind]}</strong>
                {linked(entry.id,childKind).map(item=><button key={item.id} type="button" className="text-button" onClick={()=>leave(()=>open(item))}>{item.data.title}</button>)}
                <button type="button" className="secondary" onClick={()=>leave(()=>open(newEntry(childKind,{noteId:entry.id})))}>＋ {kinds[childKind]}を追加</button>
              </div>) : <p className="hint">動画を保存すると、アイデアと課題を紐づけられます。</p>}
            </details>
          </>}
          {kind==='idea' && <>{input('body')}{input('noteId')}</>}
          {kind==='task' && <>{input('body')}{input('noteId')}{input('done',['未完了','完了'])}{input('result')}</>}
          {sourceNote && <button type="button" className="text-button" onClick={()=>leave(()=>open(sourceNote))}>元の動画ノートを開く · {sourceNote.data.title}</button>}
        </fieldset>
        {entry.revision > 0 && <RelatedRecords entry={original} entries={entries} links={links}
          open={item=>leave(()=>open(item))} relate={(otherId, on)=>relate(entry.id, otherId, on)}/>}
      </div>
      {error && <p className="message error editor-error" role="alert">{error}</p>}
      <div className="editor-foot">{savedNote && <span className="study-save-state" role="status">{edited ? '未保存' : notice}</span>}<span className="save-hint" aria-hidden="true"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> で保存</span><button type="button" className="secondary" onClick={()=>leave(close)} disabled={busy}>{savedNote ? '閉じる' : 'キャンセル'}</button><button className="primary" type="submit" disabled={busy}>{busy?'保存中…':kind==='note' && !entry.revision ? '登録して学習を始める' : '保存'}</button></div>
    </form>
  </dialog>;
}

function History({change, recordName, playlistName}: {change:Change;recordName:(id:string)=>string;playlistName:(id:string)=>string}) {
  const {before,after} = change;
  const rows = fields[change.kind].filter(field=>(before?.data[field] ?? '') !== (after.data[field] ?? ''));
  const flags = reviewable[change.kind].filter(field=>Boolean(before?.review.includes(field))!==after.review.includes(field));
  function display(field:Field, value:string | undefined) {
    return value ? (field==='noteId' ? `${recordName(value)}（${value}）` : field==='playlist' ? playlistName(value) : value) : '—';
  }
  return <details className="history">
    <summary><span>{after.data.title}</span><span>{before?'編集':'新規登録'} · {kinds[change.kind]} · {date(change.at)}</span></summary>
    <div className="diff">
      <div className="diff-row diff-head"><span>項目</span><span>変更前</span><span>変更後</span></div>
      {rows.map(field=><div className="diff-row" key={field}><strong>{labels[field]}</strong><span>{display(field,before?.data[field])}</span><span>{display(field,after.data[field])}</span></div>)}
      {flags.map(field=><div className="diff-row" key={field+'-review'}><strong>見直し · {labels[field]}</strong><span>{before?.review.includes(field)?'印あり':'印なし'}</span><span>{after.review.includes(field)?'印あり':'印なし'}</span></div>)}
    </div>
  </details>;
}
