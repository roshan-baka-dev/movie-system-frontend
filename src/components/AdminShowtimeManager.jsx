import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

function getTodayDateValue() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeMovies(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

function getMovieTitle(movie) {
  return movie?.title || movie?.name || movie?.movieTitle || "Untitled movie";
}

function getMovieReleaseDate(movie) {
  return movie?.release_date || movie?.releaseDate || movie?.releasedOn || "";
}

function getMoviePosterUrl(movie) {
  if (movie?.posterImageUrl) return movie.posterImageUrl;
  if (movie?.posterUrl) return movie.posterUrl;
  if (movie?.poster_path) return `${TMDB_IMAGE_BASE}/w500${movie.poster_path}`;
  return "";
}

export default function AdminShowtimeManager() {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [movies, setMovies] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchErr, setSearchErr] = useState("");
  const [selectedMovie, setSelectedMovie] = useState(null);
  // showtimes: [{ date: 'YYYY-MM-DD', times: [{ time: '18:00' }, ...] }]
  const [showtimes, setShowtimes] = useState([
    { date: getTodayDateValue(), times: [{ time: "18:00" }] }
  ]);
  // price per movie
  const [ticketPrice, setTicketPrice] = useState("");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [createSuccess, setCreateSuccess] = useState("");

  useEffect(() => {
    const prefilledTitle = searchParams.get("movieTitle") || "";
    const prefilledMovieId = searchParams.get("movieId") || "";
    if (!prefilledTitle && !prefilledMovieId) return;

    if (prefilledTitle && !query) {
      setQuery(prefilledTitle);
    }

    if (!prefilledMovieId) return;

    let isMounted = true;

    const preselectMovie = async () => {
      try {
        const listRes = await api.get("/movies");
        if (!isMounted) return;

        const list = normalizeMovies(listRes.data);
        const matched = list.find((movieItem) => String(movieItem?.id || movieItem?.movieId) === String(prefilledMovieId));

        if (matched) {
          setSelectedMovie(matched);
          setMovies((existing) => (existing.length ? existing : list));
          if (!prefilledTitle) {
            setQuery(getMovieTitle(matched));
          }
        }
      } catch {
        // Keep manual search as fallback.
      }
    };

    preselectMovie();

    return () => {
      isMounted = false;
    };
  }, [query, searchParams]);

  const normalizedQuery = useMemo(() => query.trim().toLowerCase(), [query]);

  async function searchMoviesByName(name) {
    const trimmedName = name.trim();

    try {
      const searchRes = await api.get("/movies/search", {
        params: {
          query: trimmedName,
          q: trimmedName,
          search: trimmedName,
          title: trimmedName,
        },
      });

      const searchResults = normalizeMovies(searchRes.data);
      if (searchResults.length) return searchResults;
    } catch (error) {
      const status = error?.response?.status;
      if (status && status !== 404) {
        throw error;
      }
    }

    const listRes = await api.get("/movies");
    const allMovies = normalizeMovies(listRes.data);

    return allMovies.filter((movie) => getMovieTitle(movie).toLowerCase().includes(trimmedName.toLowerCase()));
  }

  async function handleSearch(event) {
    event.preventDefault();
    setSearchErr("");
    setCreateSuccess("");

    if (!normalizedQuery) {
      setMovies([]);
      setSelectedMovie(null);
      setSearchErr("Enter a movie name to search.");
      return;
    }

    setSearchLoading(true);

    try {
      const results = await searchMoviesByName(query);
      setMovies(results);

      if (!results.length) {
        setSelectedMovie(null);
        setSearchErr("No movies found with that name.");
      }
    } catch (error) {
      const backendMessage = error?.response?.data?.error || error?.response?.data?.message;
      setSearchErr(backendMessage || "Failed to search movies. Please try again.");
      setMovies([]);
      setSelectedMovie(null);
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleCreateShowtime(event) {
    event.preventDefault();
    setCreateErr("");
    setCreateSuccess("");

    if (!selectedMovie) {
      setCreateErr("Select a movie before creating a showtime.");
      return;
    }

    if (!ticketPrice) {
      setCreateErr("Enter a ticket price for this movie.");
      return;
    }

    if (!showtimes.length || showtimes.some(st => !st.date || !st.times.length || st.times.some(t => !t.time))) {
      setCreateErr("Add at least one valid show date and time.");
      return;
    }

    setCreating(true);
    const movie_id = selectedMovie.id || selectedMovie.movieId;
    const created_at = new Date().toISOString();
    const showtimesArr = showtimes.flatMap(st =>
      st.times.map(({ time }) => ({ date: st.date, time }))
    );
    const payload = {
      movie_id,
      created_at,
      price: ticketPrice,
      showtimes: showtimesArr
    };
    console.log("Showtime payload:", payload);
    try {
      await api.post("/admin/showtimes/by-tmdb-movie", payload);
      setCreateSuccess(`Showtimes created for ${getMovieTitle(selectedMovie)}.`);
      setShowtimes([{ date: getTodayDateValue(), times: [{ time: "18:00" }] }]);
      setTicketPrice("");
    } catch (error) {
      const backendMessage = error?.response?.data?.error || error?.response?.data?.message;
      setCreateErr(backendMessage || "Failed to create showtimes.");
    }
    setCreating(false);
  }

  return (
    <div className="admin-showtime-page">
      <section className="admin-showtime-hero">
        <div className="admin-showtime-hero-content">
          <p className="admin-showtime-kicker">Admin Panel</p>
          <h1>Create Movie Showtimes</h1>
          <p>Search a movie by name, pick date and time, then publish the showtime for booking.</p>
          <Link className="admin-showtime-home-link" to="/">
            Back to home
          </Link>
        </div>
      </section>

      <section className="admin-showtime-layout">
        <div className="admin-showtime-card">
          <h2>Search Movie</h2>
          <form className="admin-showtime-search-form" onSubmit={handleSearch}>
            <input
              type="text"
              placeholder="Search by movie name"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button type="submit" disabled={searchLoading}>
              {searchLoading ? "Searching..." : "Search"}
            </button>
          </form>

          {searchErr && (
            <div className="admin-showtime-alert error">
              {typeof searchErr === "string" ? searchErr : (searchErr.message || "An error occurred.")}
            </div>
          )}

          <div className="admin-showtime-results">
            <ul className="admin-showtime-movie-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {movies.map((movie) => {
                const movieId = movie.id || movie.movieId;
                const movieTitle = getMovieTitle(movie);
                const releaseDate = getMovieReleaseDate(movie);
                const posterUrl = getMoviePosterUrl(movie);
                const selectedMovieId = selectedMovie?.id || selectedMovie?.movieId;
                const isChecked = selectedMovieId === movieId;
                return (
                  <li
                    key={movieId || movieTitle}
                    className="admin-showtime-movie-list-item"
                    style={{ marginBottom: '16px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '28px', width: '100%' }}>
                      {/* Image */}
                      {posterUrl ? (
                        <img
                          src={posterUrl}
                          alt={movieTitle}
                          className="admin-showtime-movie-poster small"
                          style={{ width: '40px', height: '60px', objectFit: 'cover', borderRadius: '4px', flexShrink: 0 }}
                        />
                      ) : (
                        <div className="admin-showtime-poster-fallback" style={{ width: '40px', height: '60px', background: '#eee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#aaa', fontSize: '0.9em', borderRadius: '4px', flexShrink: 0 }}>No image</div>
                      )}
                      {/* Movie Title */}
                      <span style={{ fontWeight: 600, fontSize: '1.05em', minWidth: '120px', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{movieTitle}</span>
                      {/* Rating */}
                      {(() => {
                        let ratingColor = '#1db954'; // green
                        if (typeof movie.vote_average === 'number') {
                          if (movie.vote_average < 5) ratingColor = '#d32f2f'; // red
                          else if (movie.vote_average >= 8) ratingColor = '#f5c518'; // golden
                        }
                        return (
                          <span style={{ color: ratingColor, fontWeight: 600, minWidth: '48px', textAlign: 'center' }}>
                            ★ {typeof movie.vote_average === 'number' ? movie.vote_average.toFixed(1) : 'N/A'}
                          </span>
                        );
                      })()}
                      {/* Time */}
                      <span style={{ minWidth: '70px', textAlign: 'center' }}>
                        <span style={{ fontWeight: 500 }}>⏱️</span> {movie.runtime ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m` : 'N/A'}
                      </span>
                      {/* Votes */}
                      <span style={{ minWidth: '70px', textAlign: 'center' }}>
                        <span style={{ fontWeight: 500 }}>🗳️</span> {typeof movie.vote_count === 'number' ? movie.vote_count : 'N/A'}
                      </span>
                      {/* Language */}
                      <span style={{ minWidth: '40px', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '2px' }}>
                        <span style={{ fontWeight: 500, marginRight: '2px' }}>🌐</span>
                        <span>{movie.original_language ? movie.original_language.toUpperCase() : 'N/A'}</span>
                      </span>
                      {/* Date */}
                      <span style={{ minWidth: '110px', textAlign: 'center', color: '#888', fontSize: '0.97em' }}>
                        {releaseDate ? `Release: ${releaseDate}` : "Release date unavailable"}
                      </span>
                      {/* Checkbox */}
                      <label className="admin-showtime-movie-checkbox-label" style={{ marginLeft: '16px', display: 'flex', alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {
                            setSelectedMovie(isChecked ? null : movie);
                            setCreateErr("");
                            setCreateSuccess("");
                          }}
                          disabled={creating}
                          style={{ width: '22px', height: '22px', accentColor: '#0078d4', cursor: creating ? 'not-allowed' : 'pointer' }}
                        />
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <aside className="admin-showtime-card admin-showtime-create-card">
          <h2>Create Showtime</h2>

          {selectedMovie ? (
            <div className="admin-selected-movie-pill">
              Selected: <strong>{getMovieTitle(selectedMovie)}</strong>
            </div>
          ) : (
            <div className="admin-selected-movie-pill muted">Search and select a movie first.</div>
          )}

          <form className="admin-showtime-create-form" onSubmit={handleCreateShowtime}>
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontWeight: 500, fontSize: '1em', marginRight: 8 }}>Ticket Price (for all showtimes):</label>
              <input
                type="number"
                min="0"
                step="1"
                placeholder="Enter price"
                value={ticketPrice}
                onChange={e => setTicketPrice(e.target.value)}
                required
                style={{ width: 100 }}
                disabled={creating}
              />
            </div>
            {showtimes.map((st, idx) => (
              <div key={idx} style={{ border: '1px solid #eee', borderRadius: 6, padding: 10, marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <label style={{ margin: 0 }}>
                    <span style={{ fontSize: '0.97em', marginRight: 4 }}>Show date</span>
                    <input
                      type="date"
                      min={getTodayDateValue()}
                      value={st.date}
                      onChange={e => {
                        const newShowtimes = showtimes.slice();
                        newShowtimes[idx].date = e.target.value;
                        setShowtimes(newShowtimes);
                      }}
                      required
                    />
                  </label>
                  {showtimes.length > 1 && (
                    <button
                      type="button"
                      style={{ marginLeft: 4, color: '#c00', background: 'none', border: 'none', fontSize: '1.2em', cursor: 'pointer' }}
                      onClick={() => setShowtimes(showtimes.filter((_, i) => i !== idx))}
                      aria-label="Remove date"
                    >
                      &minus;
                    </button>
                  )}
                </div>
                {/* Times for this date */}
                {st.times.map((tObj, tIdx) => (
                  <div key={tIdx} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, marginLeft: 12 }}>
                    <label style={{ margin: 0 }}>
                      <span style={{ fontSize: '0.97em', marginRight: 4 }}>Show time</span>
                      <input
                        type="time"
                        value={tObj.time}
                        onChange={e => {
                          const newShowtimes = showtimes.slice();
                          newShowtimes[idx].times[tIdx].time = e.target.value;
                          setShowtimes(newShowtimes);
                        }}
                        required
                      />
                    </label>
                    {st.times.length > 1 && (
                      <button
                        type="button"
                        style={{ color: '#c00', background: 'none', border: 'none', fontSize: '1.1em', cursor: 'pointer' }}
                        onClick={() => {
                          const newShowtimes = showtimes.slice();
                          newShowtimes[idx].times = newShowtimes[idx].times.filter((_, i) => i !== tIdx);
                          setShowtimes(newShowtimes);
                        }}
                        aria-label="Remove time"
                      >
                        &minus;
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  style={{ marginLeft: 12, marginTop: 2, background: '#fff', border: '1px solid #0078d4', borderRadius: 4, padding: '2px 10px', cursor: 'pointer', color: '#0078d4', fontWeight: 600, fontSize: '0.97em' }}
                  onClick={() => {
                    const newShowtimes = showtimes.slice();
                    newShowtimes[idx].times.push({ time: "18:00" });
                    setShowtimes(newShowtimes);
                  }}
                  disabled={creating}
                >
                  + Add another time
                </button>
              </div>
            ))}
            <button
              type="button"
              style={{
                marginBottom: 10,
                background: '#fff',
                border: '1px solid #0078d4',
                borderRadius: 4,
                padding: '4px 14px',
                cursor: 'pointer',
                color: '#0078d4',
                fontWeight: 600,
                fontSize: '1em',
                boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
              }}
              onClick={() => setShowtimes([...showtimes, { date: getTodayDateValue(), times: [{ time: "18:00" }] }])}
              disabled={creating}
            >
              + Add another date
            </button>
            <button type="submit" disabled={!selectedMovie || creating}>
              {creating ? "Creating showtime..." : "Create Showtime(s)"}
            </button>
          </form>

          {createErr && (
            <div className="admin-showtime-alert error">
              {typeof createErr === "string" ? createErr : (createErr.message || "An error occurred.")}
            </div>
          )}
          {createSuccess && <div className="admin-showtime-alert success">{createSuccess}</div>}
        </aside>
      </section>
    </div>
  );
}
