import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

const SKELETON_CARD_COUNT = 8;


export default function NowPlayingMovies() {
  const [movies, setMovies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let isMounted = true;
    let retryTimeout;
    const fetchMovies = () => {
      setLoading(true);
      setErr("");
      api.get("/movies/now_playing")
        .then(res => {
          if (isMounted) {
            setMovies(res.data);
            setLoading(false);
          }
        })
        .catch(() => {
          if (isMounted) {
            setErr("Failed to load now playing movies. Retrying...");
            retryTimeout = setTimeout(fetchMovies, 3000);
          }
        });
    };
    fetchMovies();
    return () => {
      isMounted = false;
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, []);

  if (loading) {
    return (
      <div className="movies-list-container">
        <h2 className="movies-list-title">Now Playing</h2>
        <div className="movies-slider movies-skeleton-slider">
          {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
            <div className="movie-card movie-card-skeleton" key={`now-playing-skeleton-${index}`}>
              <div className="movie-poster movie-poster-skeleton-block" />
              <div className="movie-title-skeleton-block" />
              <div className="movie-release-skeleton-block" />
              <div className="movie-meta-skeleton-row">
                <span className="movie-meta-skeleton-block" />
                <span className="movie-meta-skeleton-block" />
              </div>
            </div>
          ))}
        </div>
        {err && <p className="list-retry-note">{err}</p>}
      </div>
    );
  }

  return (
    <div className="movies-list-container">
      <h2 className="movies-list-title">Now Playing</h2>
      <div className="movies-slider">
        {movies.map(movie => (
          <Link className="movie-card-link" to={`/movie/${movie.id}`} key={movie.id}>
            <div className="movie-card">
              {movie.poster_path ? (
                <img className="movie-poster" src={`https://image.tmdb.org/t/p/w500${movie.poster_path}`} alt={movie.title} />
              ) : (
                <div className="movie-poster-fallback">No image</div>
              )}
              <div className="movie-title">{movie.title}</div>
              <div className="movie-release-date">Release: {movie.release_date || "TBA"}</div>
              <div className="movie-meta">
                <span className="movie-rating">★ {typeof movie.vote_average === "number" ? movie.vote_average.toFixed(1) : "N/A"}</span>
                <span className="movie-votes">{movie.vote_count || 0} votes</span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}