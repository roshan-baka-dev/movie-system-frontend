import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

function formatRuntime(minutes) {
  if (!minutes || Number.isNaN(minutes)) return "Runtime N/A";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}h ${mins}m`;
}

function formatCurrency(amount) {
  if (!amount || Number.isNaN(amount)) return "N/A";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

function normalizeMovie(payload) {
  if (!payload) return null;
  if (payload?.data && !Array.isArray(payload.data)) return payload.data;
  if (payload?.data?.data && !Array.isArray(payload.data.data)) return payload.data.data;
  if (!Array.isArray(payload)) return payload;
  return null;
}

function normalizeMoviesList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

function getInternalMovieId(value) {
  return value?.movieId || value?.movie_id || value?.internalId || value?.dbMovieId || null;
}

function getTmdbMovieId(value) {
  return value?.tmdbId || value?.tmdb_id || value?.tmdbMovieId || value?.externalId || null;
}

function findMovieByAnyId(moviesList, routeId) {
  const targetId = String(routeId);

  return (
    moviesList.find((item) => {
      const internalId = getInternalMovieId(item) || item?.id;
      if (internalId != null && String(internalId) === targetId) return true;

      const tmdbId = getTmdbMovieId(item);
      return tmdbId != null && String(tmdbId) === targetId;
    }) || null
  );
}


export default function MovieDescription() {
  const { id } = useParams();
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!id) return;
    let isMounted = true;
    let retryTimeout;
    const fetchMovie = async () => {
      setLoading(true);
      setErr("");

      try {
        const movieListRes = await api.get("/movies");
        const moviesList = normalizeMoviesList(movieListRes.data);
        const matchedFromList = findMovieByAnyId(moviesList, id);

        const tmdbIdCandidate = getTmdbMovieId(matchedFromList) || id;
        const movieRes = await api.get(`/movies/${tmdbIdCandidate}`);
        const normalizedMovie = normalizeMovie(movieRes.data);

        if (normalizedMovie) {
          if (isMounted) {
            setMovie(normalizedMovie);
            setLoading(false);
          }
          return;
        }

        if (matchedFromList) {
          if (isMounted) {
            setMovie(matchedFromList);
            setLoading(false);
          }
          return;
        }

        throw new Error("Movie payload is empty");
      } catch {
        try {
          const [nowPlayingRes, upcomingRes] = await Promise.all([
            api.get("/movies/now_playing"),
            api.get("/movies/upcoming"),
          ]);

          const combinedMovies = [
            ...normalizeMoviesList(nowPlayingRes.data),
            ...normalizeMoviesList(upcomingRes.data),
          ];

          const matchedMovie = combinedMovies.find((item) => String(item?.id) === String(id));
          if (matchedMovie) {
            if (isMounted) {
              setMovie(matchedMovie);
              setLoading(false);
            }
            return;
          }
        } catch {
          // Ignore fallback API errors and use safe display fallback below.
        }

        if (isMounted) {
          setMovie({
            id,
            title: `Movie #${id}`,
            overview: "Details unavailable right now.",
            poster_path: "",
            backdrop_path: "",
          });
          setLoading(false);
        }
      }
    };
    fetchMovie();
    return () => {
      isMounted = false;
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [id]);

  if (loading) {
    return (
      <div className="movie-description-page">
        <section className="movie-description-hero movie-description-hero-skeleton">
          <div className="movie-description-inner">
            <div className="movie-description-poster-frame movie-description-skeleton-block movie-description-poster-skeleton" />

            <div className="movie-description-content">
              <div className="movie-description-skeleton-line movie-description-skeleton-title" />
              <div className="movie-description-skeleton-line movie-description-skeleton-tagline" />
              <div className="movie-description-rating-gap" />

              <div className="movie-description-meta-row">
                <span className="movie-description-skeleton-pill" />
                <span className="movie-description-skeleton-pill" />
                <span className="movie-description-skeleton-pill" />
                <span className="movie-description-skeleton-pill" />
              </div>

              <div className="movie-description-meta-row muted">
                <span className="movie-description-skeleton-pill wide" />
                <span className="movie-description-skeleton-pill" />
              </div>

              <div className="movie-description-chip-row">
                <span className="movie-description-skeleton-chip" />
                <span className="movie-description-skeleton-chip" />
              </div>

              <div className="movie-description-actions">
                <div className="movie-description-skeleton-button movie-description-skeleton-block" />
              </div>
            </div>
          </div>
        </section>

        <section className="movie-description-about">
          <div className="movie-description-skeleton-line movie-description-skeleton-heading" />
          <div className="movie-description-skeleton-line movie-description-skeleton-about-line" />
          <div className="movie-description-skeleton-line movie-description-skeleton-about-line medium" />
          <div className="movie-description-skeleton-line movie-description-skeleton-about-line short" />

          <div className="movie-description-stats-grid">
            {Array.from({ length: 4 }, (_, index) => (
              <div className="movie-description-stat-item" key={`movie-description-stat-skeleton-${index}`}>
                <span className="movie-description-skeleton-line movie-description-skeleton-small" />
                <strong className="movie-description-skeleton-line movie-description-skeleton-medium" />
              </div>
            ))}
          </div>
        </section>

        {err && <p className="movie-description-retry-note">{err}</p>}
      </div>
    );
  }

  if (err) return <div className="movie-description-status error">{err}</div>;

  const movieForDisplay =
    movie || {
      id,
      title: `Movie #${id}`,
      overview: "Details unavailable right now.",
      poster_path: "",
      backdrop_path: "",
    };

  const posterUrl = movieForDisplay.poster_path ? `${TMDB_IMAGE_BASE}/w500${movieForDisplay.poster_path}` : "";
  const backdropUrl = movieForDisplay.backdrop_path ? `${TMDB_IMAGE_BASE}/original${movieForDisplay.backdrop_path}` : posterUrl;
  const releaseDate = movieForDisplay.release_date
    ? new Date(movieForDisplay.release_date).toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "TBA";
  const genres = Array.isArray(movieForDisplay.genres) && movieForDisplay.genres.length
    ? movieForDisplay.genres.map((genre) => genre.name).join(" • ")
    : "Genre unavailable";
  const languages = Array.isArray(movieForDisplay.spoken_languages) && movieForDisplay.spoken_languages.length
    ? movieForDisplay.spoken_languages.map((lang) => lang.english_name || lang.name).join(", ")
    : "Language unavailable";
  const backdropStyle = backdropUrl
    ? {
        backgroundImage: `linear-gradient(90deg, rgba(0, 0, 0, 0.9) 18%, rgba(0, 0, 0, 0.62) 55%, rgba(0, 0, 0, 0.95) 100%), url(${backdropUrl})`,
      }
    : undefined;

  return (
    <div className="movie-description-page">
      <section className="movie-description-hero" style={backdropStyle}>
        <div className="movie-description-inner">
          <div className="movie-description-poster-frame">
            {posterUrl ? (
              <img
                className="movie-description-poster"
                src={posterUrl}
                alt={movieForDisplay.title}
              />
            ) : (
              <div className="movie-description-poster-fallback">No poster available</div>
            )}
          </div>

          <div className="movie-description-content">


            <h1>{movieForDisplay.title}</h1>
            <p className="movie-description-tagline">{movieForDisplay.tagline || "New release"}</p>
            <div className="movie-description-rating-gap" />
            <div className="movie-description-meta-row">
              <span>⭐ {typeof movieForDisplay.vote_average === "number" ? movieForDisplay.vote_average.toFixed(1) : "N/A"}</span>
              <span>{movieForDisplay.vote_count || 0} votes</span>
              <span>{formatRuntime(movieForDisplay.runtime)}</span>
              <span>{movieForDisplay.status || "Unknown"}</span>
            </div>

            <div className="movie-description-meta-row muted">
              <span>{releaseDate}</span>
              <span>{genres}</span>
            </div>

            <div className="movie-description-chip-row">
              <span className="movie-description-chip">{languages}</span>
              {movieForDisplay.imdb_id && (
                <a
                  className="movie-description-chip link"
                  href={`https://www.imdb.com/title/${movieForDisplay.imdb_id}/`}
                  target="_blank"
                  rel="noreferrer"
                >
                  IMDb
                </a>
              )}
              {movieForDisplay.homepage && (
                <a
                  className="movie-description-chip link"
                  href={movieForDisplay.homepage}
                  target="_blank"
                  rel="noreferrer"
                >
                  Official Site
                </a>
              )}
            </div>

            <div className="movie-description-actions">
              <Link className="movie-description-book-btn" to={`/movie/${id}/book`}>
                Book Now
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="movie-description-about">
        <h2>About the movie</h2>
        <p>{movieForDisplay.overview || "Details unavailable right now."}</p>

        <div className="movie-description-stats-grid">
          <div className="movie-description-stat-item">
            <span>Budget</span>
            <strong>{formatCurrency(movieForDisplay.budget)}</strong>
          </div>
          <div className="movie-description-stat-item">
            <span>Revenue</span>
            <strong>{formatCurrency(movieForDisplay.revenue)}</strong>
          </div>
          <div className="movie-description-stat-item">
            <span>Popularity</span>
            <strong>{typeof movieForDisplay.popularity === "number" ? movieForDisplay.popularity.toFixed(1) : "N/A"}</strong>
          </div>
          <div className="movie-description-stat-item">
            <span>Country</span>
            <strong>
              {Array.isArray(movieForDisplay.origin_country) && movieForDisplay.origin_country.length
                ? movieForDisplay.origin_country.join(", ")
                : "N/A"}
            </strong>
          </div>
        </div>
      </section>
    </div>
  );
}
