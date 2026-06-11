
import React, { useEffect, useState } from "react";
import { api } from "../api";
import { Link } from "react-router-dom";

function normalizeMoviesList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

export default function MoviesList() {
  const [movies, setMovies] = useState([]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let retryTimeout;
    const fetchMovies = () => {
      setLoading(true);
      setErr("");
      api.get("/movies")
        .then(res => {
          if (isMounted) {
            setMovies(normalizeMoviesList(res.data));
            setLoading(false);
          }
        })
        .catch(() => {
          if (isMounted) {
            setErr("Failed to load movies. Retrying...");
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

  if (loading) return <div>Loading movies...</div>;

  return (
    <div className="movies-list-container">
      <h2 className="movies-list-title">Now Showing</h2>
      <div className="movies-grid">
        {movies.map(movie => (
          <div className="movie-card" key={movie.id}>
            <img className="movie-poster" src={movie.posterImageUrl} alt={movie.title} />
            <div className="movie-title">{movie.title}</div>
            <div className="movie-genre">{movie.genre}</div>
            <div className="movie-description">{movie.description}</div>
            <Link className="showtimes-link" to={`/movies/${movie.id}/showtimes`}>
              View Showtimes
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}