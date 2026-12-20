import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.css';
import './styles.css';

const sampleAudio = '/sample-episode.mp3';
const demoEmail = 'demo@example.com';
const seed = {
  articles: [
    { id: 'a1', title: 'How medieval Irish elites feasted and fought at Christmas', url: 'https://www.rte.ie/brainstorm/2026/1209/1421490-christmas-medieval-ireland-christmas-day-1351/' },
    { id: 'a2', title: 'France deploys heavy security for new nationwide protests', url: 'https://www.rte.ie/news/world/2026/1219/1603476-france-protests/' },
    { id: 'a3', title: 'What Europe’s new energy targets mean for households', url: 'https://www.example.com/europe-energy-targets' },
    { id: 'a4', title: 'Scientists map a changing coastline in the North Atlantic', url: 'https://www.example.com/north-atlantic-coastline' },
  ],
  archive: [],
  episodes: [{ id: 'e1', title: 'Christmas, Power and the Streets', createdAt: '2026-12-19T19:30:00Z', duration: 486, audioUrl: sampleAudio, simulated: false, sources: [
    { title: 'How medieval Irish elites feasted and fought at Christmas', url: 'https://www.rte.ie/brainstorm/2026/1209/1421490-christmas-medieval-ireland-christmas-day-1351/' },
    { title: 'France deploys heavy security for new nationwide protests', url: 'https://www.rte.ie/news/world/2026/1219/1603476-france-protests/' },
  ] }],
};

function readAccount(email) {
  const saved = localStorage.getItem(`daily-audio:${email.toLowerCase()}`);
  if (saved) { try { return JSON.parse(saved); } catch { /* use initial account data */ } }
  return email.toLowerCase() === demoEmail ? seed : { articles: [], archive: [], episodes: [] };
}

function App() {
  const [email, setEmail] = useState(() => localStorage.getItem('daily-audio:email') || '');
  const [account, setAccount] = useState(() => email ? readAccount(email) : { articles: [], archive: [], episodes: [] });
  const [selected, setSelected] = useState([]);
  const [activeId, setActiveId] = useState(account.episodes[0]?.id ?? null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sourceEpisode, setSourceEpisode] = useState(null);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef(null);
  const currentEpisode = account.episodes.find((episode) => episode.id === activeId) || account.episodes[0] || null;

  useEffect(() => {
    if (email) localStorage.setItem(`daily-audio:${email.toLowerCase()}`, JSON.stringify(account));
  }, [account, email]);
  useEffect(() => { if (email) localStorage.setItem('daily-audio:email', email); }, [email]);
  useEffect(() => {
    if (!currentEpisode) return;
    setPosition(Number(localStorage.getItem(`daily-audio:position:${email}:${currentEpisode.id}`) || 0));
  }, [currentEpisode?.id, email]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setProgress((value) => Math.min(100, value + 10)), 450);
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (busy && progress >= 100) {
      const selectedArticles = account.articles.filter((article) => selected.includes(article.id));
      const episode = { id: crypto.randomUUID(), title: `Your daily briefing · ${new Date().toLocaleDateString()}`, createdAt: new Date().toISOString(), duration: 486, audioUrl: sampleAudio, simulated: true, sources: selectedArticles.map(({ title, url: sourceUrl }) => ({ title, url: sourceUrl })) };
      setAccount((previous) => ({ ...previous, articles: previous.articles.filter((article) => selected.includes(article.id)), archive: [...previous.archive, ...previous.articles.filter((article) => !selected.includes(article.id))], episodes: [episode, ...previous.episodes] }));
      setActiveId(episode.id); setSelected([]); setBusy(false);
    }
  }, [busy, progress]);
  const selectedArticles = useMemo(() => account.articles.filter((article) => selected.includes(article.id)), [account.articles, selected]);

  function signIn(event) {
    event.preventDefault(); const value = event.currentTarget.elements.email.value.trim().toLowerCase();
    if (!value) return;
    setEmail(value); setAccount(readAccount(value)); setSelected([]);
    const next = readAccount(value); setActiveId(next.episodes[0]?.id ?? null);
  }
  function logout() { localStorage.removeItem('daily-audio:email'); setEmail(''); setSelected([]); setAccount({ articles: [], archive: [], episodes: [] }); }
  function toggle(id) { setSelected((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : previous.length < 5 ? [...previous, id] : previous); }
  function addArticle(event) {
    event.preventDefault(); setError('');
    try {
      const parsed = new URL(url.trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      if ([...account.articles, ...account.archive].some((item) => item.url === parsed.href)) { setError('That article is already in your list.'); return; }
      setAccount((previous) => ({ ...previous, articles: [{ id: crypto.randomUUID(), title: parsed.hostname, url: parsed.href }, ...previous.articles] })); setUrl('');
    } catch { setError('Enter a valid article URL starting with http:// or https://.'); }
  }
  function generate() { if (!selected.length || busy) return; setAccount((previous) => ({ ...previous, archive: [...previous.archive, ...previous.articles.filter((item) => !selected.includes(item.id))], articles: previous.articles.filter((item) => selected.includes(item.id)) })); setBusy(true); setProgress(0); }
  function retry() { setError(''); generate(); }
  function playbackPosition(value) { setPosition(value); if (currentEpisode) localStorage.setItem(`daily-audio:position:${email}:${currentEpisode.id}`, String(value)); }
  function seek(delta) { if (audioRef.current) audioRef.current.currentTime = Math.max(0, Math.min(duration, audioRef.current.currentTime + delta)); }
  function formatTime(seconds) { if (!Number.isFinite(seconds)) return '0:00'; return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
  const host = (value) => { try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; } };

  return <>
    <header className="topbar"><div className="container app-container d-flex align-items-center justify-content-between"><a className="brand" href="#">Daily Audio<span>.</span></a>{email && <button className="btn btn-link logout" onClick={logout}>Logout</button>}</div></header>
    {!email ? <div className="modal-backdrop-custom"><form className="account-modal" onSubmit={signIn}><div className="brand mb-3">Daily Audio<span>.</span></div><h1>Welcome back</h1><p>Enter your email to open your podcast library.</p><label htmlFor="account-email" className="form-label">Email address</label><input id="account-email" className="form-control" name="email" type="email" placeholder="you@example.com" required autoFocus/><button className="btn btn-primary w-100 mt-3">Continue</button><small>Try demo@example.com to explore sample content.</small></form></div> : <main className="container app-container py-4 py-lg-5">
      <div className="welcome-row"><div><p className="eyebrow">YOUR DAILY LISTEN</p><h1>Good morning</h1></div><div className="account-chip"><i className="bi bi-person-circle"/> {email}</div></div>
      <div className="row g-4 main-grid">
        <div className="col-lg-5"><section className="player-card"><div className="player-heading"><span className="player-label"><i className="bi bi-soundwave"/> NOW PLAYING</span><button className="sources-button" disabled={!currentEpisode} onClick={() => setSourceEpisode(currentEpisode)}><i className="bi bi-link-45deg"/> Sources</button></div>
          {currentEpisode ? <><div className="player-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-core"><i className="bi bi-soundwave"/></div></div><div className="episode-meta"><div className="episode-kicker">LATEST EPISODE</div><h2>{currentEpisode.title}</h2><p>{new Date(currentEpisode.createdAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })} <span>·</span> {formatTime(currentEpisode.duration)}</p>{currentEpisode.simulated && <span className="sample-tag">Sample audio</span>}</div>
          <audio ref={audioRef} src={currentEpisode.audioUrl} onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration); if (position) event.currentTarget.currentTime = position; }} onTimeUpdate={(event) => playbackPosition(event.currentTarget.currentTime)} onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)} onEnded={() => setIsPlaying(false)}/>
          <div className="audio-controls"><button aria-label="Back 10 seconds" onClick={() => seek(-10)}><i className="bi bi-arrow-counterclockwise"/><small>10</small></button><button className="play-button" aria-label="Play or pause" onClick={() => audioRef.current?.paused ? audioRef.current.play() : audioRef.current?.pause()}><i className={`bi ${isPlaying ? 'bi-pause-fill' : 'bi-play-fill'}`}/></button><button aria-label="Forward 10 seconds" onClick={() => seek(10)}><i className="bi bi-arrow-clockwise"/><small>10</small></button></div><div className="seek-row"><span>{formatTime(position)}</span><input aria-label="Playback position" type="range" min="0" max={duration || currentEpisode.duration} value={position} onChange={(event) => { const value = Number(event.target.value); if (audioRef.current) audioRef.current.currentTime = value; playbackPosition(value); }}/><span>-{formatTime(Math.max(0, (duration || currentEpisode.duration) - position))}</span></div>
          </> : <div className="empty-player"><i className="bi bi-headphones"/><h2>Your next listen starts here</h2><p>Choose articles and generate a podcast to see it here.</p></div>}
        </section><section className="history-section"><div className="section-heading"><div><p className="eyebrow">YOUR LIBRARY</p><h2>Podcast history</h2></div><span className="count-pill">{account.episodes.length}</span></div>{account.episodes.length ? <div className="history-list">{account.episodes.map((episode) => <button key={episode.id} className={`history-item ${episode.id === currentEpisode?.id ? 'active' : ''}`} onClick={() => setActiveId(episode.id)}><span className="history-icon"><i className="bi bi-play-fill"/></span><span className="history-copy"><strong>{episode.title}</strong><small>{new Date(episode.createdAt).toLocaleDateString()} · {formatTime(episode.duration)}</small></span><i className="bi bi-chevron-right"/></button>)}</div> : <p className="empty-copy">Generated podcasts will appear here.</p>}</section></div>
        <div className="col-lg-7"><section className="articles-section"><div className="section-heading"><div><p className="eyebrow">BUILD YOUR NEXT EPISODE</p><h2>Saved articles</h2></div><span className="count-pill">{selected.length}/5 selected</span></div><form className="add-form" onSubmit={addArticle}><i className="bi bi-link-45deg"/><input aria-label="Article URL" type="url" placeholder="Paste an article link" value={url} onChange={(event) => setUrl(event.target.value)}/><button className="btn btn-primary" type="submit">Add article</button></form>{error && <div className="alert alert-danger py-2">{error}</div>}
          {account.articles.length ? <div className="article-list">{account.articles.map((article) => <label key={article.id} className={`article-row ${selected.includes(article.id) ? 'selected' : ''}`}><input className="form-check-input" type="checkbox" checked={selected.includes(article.id)} disabled={!selected.includes(article.id) && selected.length >= 5} onChange={() => toggle(article.id)}/><span className="article-copy"><strong>{article.title}</strong><small><i className="bi bi-globe2"/> {host(article.url)}</small></span><a className="article-open" href={article.url} target="_blank" rel="noreferrer" aria-label={`Open ${article.title}`} onClick={(event) => event.stopPropagation()}><i className="bi bi-box-arrow-up-right"/></a></label>)}</div> : <div className="empty-articles"><i className="bi bi-journal-plus"/><p>No saved articles yet. Add one with a link above.</p></div>}
          <button className="btn btn-generate" disabled={!selected.length || busy} onClick={generate}>{busy ? <><span className="spinner-border spinner-border-sm me-2"/>Building your podcast</> : <><i className="bi bi-stars me-2"/>Generate podcast <span className="generate-count">{selected.length}/5</span></>}</button>{busy && <div className="generation-status"><div className="d-flex justify-content-between"><span>Putting your stories together</span><span>{progress}%</span></div><div className="progress mt-2"><div className="progress-bar" style={{ width: `${progress}%` }}/></div></div>}
        </section><section className="archive-section"><div className="section-heading"><div><p className="eyebrow">OUT OF THE QUEUE</p><h2>Archive</h2></div><span className="count-pill">{account.archive.length}</span></div>{account.archive.length ? <div className="archive-list">{account.archive.map((article) => <div className="archive-row" key={article.id}><span className="archive-icon"><i className="bi bi-archive"/></span><span><strong>{article.title}</strong><small>{host(article.url)}</small></span></div>)}</div> : <p className="empty-copy">Unselected articles will appear here after you generate a podcast.</p>}</section></div>
      </div>
    </main>}
    {sourceEpisode && <div className="modal-backdrop-custom" onClick={() => setSourceEpisode(null)}><div className="sources-modal" role="dialog" aria-modal="true" aria-labelledby="sources-title" onClick={(event) => event.stopPropagation()}><div className="d-flex justify-content-between align-items-start"><div><p className="eyebrow">EPISODE LINKS</p><h2 id="sources-title">Sources</h2></div><button className="close-button" onClick={() => setSourceEpisode(null)} aria-label="Close"><i className="bi bi-x-lg"/></button></div><p className="source-episode-title">{sourceEpisode.title}</p>{sourceEpisode.sources.map((source) => <a className="source-link" key={source.url} href={source.url} target="_blank" rel="noreferrer"><span><strong>{source.title}</strong><small>{host(source.url)}</small></span><i className="bi bi-box-arrow-up-right"/></a>)}</div></div>}
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
