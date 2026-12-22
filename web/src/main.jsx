import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./styles.css";

const emptyAccount = { articles: [], archive: [], episodes: [] };

function App() {
  const [email, setEmail] = useState(() => localStorage.getItem("daily-audio:email") || "");
  const [account, setAccount] = useState(emptyAccount);
  const [selected, setSelected] = useState([]);
  const [activeId, setActiveId] = useState(account.episodes[0]?.id ?? null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sourceEpisode, setSourceEpisode] = useState(null);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const audioRef = React.useRef(null);
  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, {
      ...options,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : { error: `Request failed (${response.status})` };
    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }
    return data;
  }
  async function loadAccount() {
    const data = await api("/account");
    setAccount(data);
    if (!activeId && data.episodes[0]) {
      setActiveId(data.episodes[0].id);
    }
    if (data.job) {
      setBusy(true);
      setJob(data.job);
    }
  }
  const [job, setJob] = useState(null);
  const currentEpisode = account.episodes.find(episode => episode.id === activeId) || account.episodes[0] || null;

  useEffect(() => {
    if (email) {
      localStorage.setItem("daily-audio:email", email);
    }
  }, [email]);
  useEffect(() => {
    if (email) {
      fetch("/api/session", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      }).then(() => loadAccount()).catch(e => setError(e.message));
    }
  }, [email]);
  useEffect(() => {
    if (!email) {
      return;
    }
    const refresh = () => {
      if (document.visibilityState === "visible") {
        loadAccount().catch(e => setError(e.message));
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [email]);
  useEffect(() => {
    if (!currentEpisode) {
      return;
    }
    setPosition(Number(localStorage.getItem(`daily-audio:position:${email}:${currentEpisode.id}`) || 0));
  }, [currentEpisode?.id, email]);
  useEffect(() => {
    if (!job || ["completed", "failed"].includes(job.status)) {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const next = await api(`/jobs/${job.id}`);
        setJob(next);
        if (["completed", "failed"].includes(next.status)) {
          setBusy(false);
          if (next.status === "failed") {
            setError(next.error);
          }
          else {
            await loadAccount();
            setSelected([]);
            setActiveId(String(next.episodeId));
          }
        }
      }
      catch (e) {
        setBusy(false);
        setJob(null);
        setError(e.message);
      }
    }, 2000);

    return () => clearInterval(timer);
  }, [job?.id, job?.status]);

  function signIn(event) {
    event.preventDefault();
    const value = event.currentTarget.elements.email.value.trim().toLowerCase();
    if (!value) {
      return;
    }
    fetch("/api/session", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: value }),
    }).then(async (response) => {
      if (!response.ok) {
        throw new Error("Could not sign in");
      }
      setEmail(value);
      setAccount(emptyAccount);
      setSelected([]);
      setActiveId(null);
    }).catch(e => setError(e.message));
  }
  function logout() {
    api("/session", { method: "DELETE" }).catch(() => {});
    localStorage.removeItem("daily-audio:email");
    setEmail("");
    setSelected([]);
    setAccount(emptyAccount);
  }
  function toggle(id) {
    setSelected(previous => previous.includes(id)
      ? previous.filter(item => item !== id)
      : previous.length < 5 ? [...previous, id] : previous);
  }
  async function addArticle(event) {
    event.preventDefault();
    setError("");
    try {
      await api("/articles", { method: "POST", body: JSON.stringify({ url }) });
      setUrl("");
      await loadAccount();
    }
    catch (e) {
      setError(e.message);
    }
  }
  async function generate() {
    if (!selected.length || busy) {
      return;
    }
    setError("");
    setBusy(true);
    try {
      const next = await api("/jobs", { method: "POST", body: JSON.stringify({ articleIds: selected }) });
      setJob(next);
    }
    catch (e) {
      setBusy(false);
      setError(e.message);
    }
  }
  function playbackPosition(value) {
    setPosition(value);
    if (currentEpisode) {
      localStorage.setItem(`daily-audio:position:${email}:${currentEpisode.id}`, String(value));
    }
  }
  function seek(delta) {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
    }
  }
  function cyclePlaybackRate() {
    const rates = [1, 1.5, 2, 0.5];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  }
  async function removeSelected() {
    if (!selected.length) {
      return;
    }
    setError("");
    try {
      await Promise.all(selected.map(id => api(`/articles/${id}`, { method: "DELETE" })));
      setSelected([]);
      await loadAccount();
    }
    catch (e) {
      setError(e.message);
      await loadAccount();
    }
  }
  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) {
      return "0:00";
    }
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  }
  const host = (value) => {
    try {
      return new URL(value).hostname.replace(/^www\./, "");
    }
    catch {
      return "";
    }
  };
  return (
    <>
      <header className="topbar">
        <div className="container app-container d-flex align-items-center justify-content-between">
          <a className="brand" href="#">
            5-a-day Podcasts
            <span>.</span>
          </a>
          {email && (
            <div className="topbar-account">
              <span className="account-email">{email}</span>
              <button className="logout" onClick={logout}>Logout</button>
            </div>
          )}
        </div>
      </header>
      {!email
        ? (
            <div className="modal-backdrop-custom">
              <form className="account-modal" onSubmit={signIn}>
                <div className="brand mb-3">
                  5-a-day Podcasts
                  <span>.</span>
                </div>
                <h1>Welcome back</h1>
                <p>Enter your email to open your podcast library.</p>
                <label htmlFor="account-email" className="form-label">Email address</label>
                <input
                  id="account-email"
                  className="form-control"
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  required
                  autoFocus
                />
                <button className="btn btn-primary w-100 mt-3">Continue</button>
              </form>
            </div>
          )
        : (
            <main className="container app-container py-4 py-lg-5">
              <div className="row g-4 main-grid">
                <div className="col-lg-5">
                  <section className="player-card">
                    <div className="player-heading">
                      <span className="player-label">
                        <i className="bi bi-soundwave" />
                        {" "}
                        NOW PLAYING
                      </span>
                      <button
                        className="sources-button"
                        disabled={!currentEpisode}
                        onClick={() => setSourceEpisode(currentEpisode)}
                      >
                        <i className="bi bi-link-45deg" />
                        {" "}
                        Sources
                      </button>
                    </div>
                    {currentEpisode
                      ? (
                          <>
                            <div className="player-art">
                              <div className="art-orbit orbit-one" />
                              <div className="art-orbit orbit-two" />
                              <div className="art-core"><i className="bi bi-soundwave" /></div>
                            </div>
                            <div className="episode-meta">
                              <div className="episode-kicker">LATEST EPISODE</div>
                              <h2>{currentEpisode.title}</h2>
                              <p>
                                {new Date(currentEpisode.createdAt).toLocaleDateString(undefined, {
                                  month: "long",
                                  day: "numeric",
                                  year: "numeric",
                                })}
                                {" "}
                                <span>·</span>
                                {" "}
                                {formatTime(currentEpisode.duration)}
                              </p>
                              {currentEpisode.simulated && <span className="sample-tag">Sample audio</span>}
                            </div>
                            <audio
                              ref={audioRef}
                              src={currentEpisode.audioUrl}
                              onLoadedMetadata={(event) => {
                                setDuration(event.currentTarget.duration);
                                if (position) {
                                  event.currentTarget.currentTime = position;
                                }
                              }}
                              onTimeUpdate={event => playbackPosition(event.currentTarget.currentTime)}
                              onPlay={() => setIsPlaying(true)}
                              onPause={() => setIsPlaying(false)}
                              onEnded={() => setIsPlaying(false)}
                              onRateChange={event => setPlaybackRate(event.currentTarget.playbackRate)}
                            />
                            <div className="audio-controls">
                              <button aria-label="Back 10 seconds" onClick={() => seek(-10)}>
                                <i className="bi bi-arrow-counterclockwise" />
                                <small>10</small>
                              </button>
                              <button
                                className="play-button"
                                aria-label="Play or pause"
                                onClick={() => audioRef.current?.paused
                                  ? audioRef.current.play()
                                  : audioRef.current?.pause()}
                              >
                                <i className={`bi ${isPlaying ? "bi-pause-fill" : "bi-play-fill"}`} />
                              </button>
                              <button aria-label="Forward 10 seconds" onClick={() => seek(10)}>
                                <i className="bi bi-arrow-clockwise" />
                                <small>10</small>
                              </button>
                              <button
                                className="speed-button"
                                aria-label={`Playback speed ${playbackRate} times. Change speed`}
                                onClick={cyclePlaybackRate}
                              >
                                {playbackRate}
                                x
                              </button>
                            </div>
                            <div className="seek-row">
                              <span>{formatTime(position)}</span>
                              <input
                                aria-label="Playback position"
                                type="range"
                                min="0"
                                max={duration || currentEpisode.duration}
                                value={position}
                                onChange={(event) => {
                                  const value = Number(event.target.value);
                                  if (audioRef.current) {
                                    audioRef.current.currentTime = value;
                                  }
                                  playbackPosition(value);
                                }}
                              />
                              <span>
                                -
                                {formatTime(Math.max(0, (duration || currentEpisode.duration) - position))}
                              </span>
                            </div>
                          </>
                        )
                      : (
                          <div className="empty-player">
                            <i className="bi bi-headphones" />
                            <h2>Your next listen starts here</h2>
                            <p>Choose articles and generate a podcast to see it here.</p>
                          </div>
                        )}
                  </section>
                  <section className="history-section">
                    <div className="section-heading">
                      <div>
                        <h2>Podcast history</h2>
                      </div>
                      <span className="count-pill">{account.episodes.length}</span>
                    </div>
                    {account.episodes.length
                      ? (
                          <div className="history-list">
                            {account.episodes.map(episode => (
                              <button
                                key={episode.id}
                                className={`history-item ${episode.id === currentEpisode?.id ? "active" : ""}`}
                                onClick={() => setActiveId(episode.id)}
                              >
                                <span className="history-icon"><i className="bi bi-play-fill" /></span>
                                <span className="history-copy">
                                  <strong>{episode.title}</strong>
                                  <small>
                                    {new Date(episode.createdAt).toLocaleDateString()}
                                    {" "}
                                    ·
                                    {formatTime(episode.duration)}
                                  </small>
                                </span>
                                <i className="bi bi-chevron-right" />
                              </button>
                            ))}
                          </div>
                        )
                      : <p className="empty-copy">Generated podcasts will appear here.</p>}
                  </section>
                </div>
                <div className="col-lg-7">
                  <section className="articles-section">
                    <div className="section-heading">
                      <div>
                        <h2>Saved articles</h2>
                      </div>
                      <div className="article-selection-controls">
                        <button
                          className="delete-selected-button"
                          aria-label="Delete selected articles"
                          title="Delete selected articles"
                          disabled={!selected.length}
                          onClick={removeSelected}
                        >
                          <i className="bi bi-trash3" />
                        </button>
                        <span className="count-pill">
                          {selected.length}
                          /5 selected
                        </span>
                      </div>
                    </div>
                    <form className="add-form" onSubmit={addArticle}>
                      <i className="bi bi-link-45deg" />
                      <input
                        aria-label="Article URL"
                        type="url"
                        placeholder="Paste an article link"
                        value={url}
                        onChange={event => setUrl(event.target.value)}
                      />
                      <button className="btn btn-primary" type="submit">Add article</button>
                    </form>
                    {error && <div className="alert alert-danger py-2">{error}</div>}
                    {account.articles.length
                      ? (
                          <div className="article-list">
                            {account.articles.map(article => (
                              <label
                                key={article.id}
                                className={`article-row ${selected.includes(article.id) ? "selected" : ""}`}
                              >
                                <input
                                  className="form-check-input"
                                  type="checkbox"
                                  checked={selected.includes(article.id)}
                                  disabled={!selected.includes(article.id) && selected.length >= 5}
                                  onChange={() => toggle(article.id)}
                                />
                                <span className="article-copy">
                                  <strong>{article.title}</strong>
                                  <small>
                                    <i className="bi bi-globe2" />
                                    {" "}
                                    {article.url}
                                  </small>
                                </span>
                                <a
                                  className="article-open"
                                  href={article.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`Open ${article.title}`}
                                  onClick={event => event.stopPropagation()}
                                >
                                  <i className="bi bi-box-arrow-up-right" />
                                </a>
                              </label>
                            ))}
                          </div>
                        )
                      : (
                          <div className="empty-articles">
                            <i className="bi bi-journal-plus" />
                            <p>No saved articles yet. Add one with a link above.</p>
                          </div>
                        )}
                    <button className="btn btn-generate" disabled={!selected.length || busy} onClick={generate}>
                      {busy
                        ? (
                            <>
                              <span className="spinner-border spinner-border-sm me-2" />
                              Building your podcast
                            </>
                          )
                        : (
                            <>
                              <i className="bi bi-stars me-2" />
                              Generate podcast
                              <span className="generate-count">
                                {selected.length}
                                /5
                              </span>
                            </>
                          )}
                    </button>
                    {busy && (
                      <div className="generation-status">
                        <div className="d-flex justify-content-between">
                          <span>{job?.stage || "Putting your stories together"}</span>
                          <span>
                            {Math.round(job?.progress || 0)}
                            %
                          </span>
                        </div>
                        <div className="progress mt-2">
                          <div className="progress-bar" style={{ width: `${job?.progress || 0}%` }} />
                        </div>
                      </div>
                    )}
                  </section>
                  <section className="archive-section">
                    <div className="section-heading">
                      <div>
                        <h2>Archive</h2>
                      </div>
                      <span className="count-pill">{account.archive.length}</span>
                    </div>
                    {account.archive.length
                      ? (
                          <div className="archive-list">
                            {account.archive.map(article => (
                              <div className="archive-row" key={article.id}>
                                <span className="archive-icon"><i className="bi bi-archive" /></span>
                                <span>
                                  <strong>{article.title}</strong>
                                  <small>{article.url}</small>
                                </span>
                              </div>
                            ))}
                          </div>
                        )
                      : (
                          <p className="empty-copy">
                            Unselected articles will appear here after you generate a podcast.
                          </p>
                        )}
                  </section>
                </div>
              </div>
            </main>
          )}
      {sourceEpisode && (
        <div className="modal-backdrop-custom" onClick={() => setSourceEpisode(null)}>
          <div
            className="sources-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sources-title"
            onClick={event => event.stopPropagation()}
          >
            <div className="d-flex justify-content-between align-items-start">
              <div>
                <p className="eyebrow">EPISODE LINKS</p>
                <h2 id="sources-title">Sources</h2>
              </div>
              <button className="close-button" onClick={() => setSourceEpisode(null)} aria-label="Close">
                <i className="bi bi-x-lg" />
              </button>
            </div>
            <p className="source-episode-title">{sourceEpisode.title}</p>
            {sourceEpisode.sources.map(source => (
              <a className="source-link" key={source.url} href={source.url} target="_blank" rel="noreferrer">
                <span>
                  <strong>{source.title}</strong>
                  <small>{host(source.url)}</small>
                </span>
                <i className="bi bi-box-arrow-up-right" />
              </a>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
