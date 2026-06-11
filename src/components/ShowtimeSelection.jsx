import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { isAdminUser } from "../utils/auth";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

// Use UTC methods so the displayed date matches what the admin entered (stored as UTC = IST-intended time)
function formatLocalDateValue(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateLabel(dateValue) {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateValue;

  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  const dayLabel = date.toLocaleDateString(undefined, { day: "2-digit", month: "short" });
  return `${weekday}, ${dayLabel}`;
}

function formatTimeLabel(timeValue) {
  const [hourRaw, minuteRaw] = timeValue.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return timeValue;

  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function normalizeShowtimes(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.showtimes)) return payload.showtimes;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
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

function buildMovieIdCandidates({ routeId, movieValue, fallbackValue, internalIdValue }) {
  const rawCandidates = [
    internalIdValue,
    getInternalMovieId(movieValue),
    getInternalMovieId(fallbackValue),
    routeId,
    movieValue?.id,
    fallbackValue?.id,
    getTmdbMovieId(movieValue),
    getTmdbMovieId(fallbackValue),
  ];

  const deduped = [];
  const seen = new Set();
  rawCandidates.forEach((value) => {
    if (value == null || value === "") return;
    const key = String(value);
    if (seen.has(key)) return;
    seen.add(key);
    deduped.push(key);
  });

  return deduped;
}

export default function ShowtimeSelection() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isAdmin = isAdminUser();

  const [movie, setMovie] = useState(null);
  const [movieListFallback, setMovieListFallback] = useState(null);
  const [showtimes, setShowtimes] = useState([]);
  const [movieLoading, setMovieLoading] = useState(true);
  const [showtimesLoading, setShowtimesLoading] = useState(true);
  const [err, setErr] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedShowtimeId, setSelectedShowtimeId] = useState(null);
  const [internalMovieId, setInternalMovieId] = useState(id || "");
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [requestNote, setRequestNote] = useState("");
  const [requestFeedback, setRequestFeedback] = useState("");
  const [requestError, setRequestError] = useState("");

  useEffect(() => {
    if (!id) return;

    let isMounted = true;
    let retryTimeout;


    const fetchMovie = async () => {
      setMovieLoading(true);
      setErr("");
      try {
        const movieListRes = await api.get("/movies");
        const moviesList = normalizeMoviesList(movieListRes.data);
        const matchedFromList = findMovieByAnyId(moviesList, id);
        if (matchedFromList && isMounted) {
          setMovieListFallback(matchedFromList);
        }

        const tmdbIdCandidate = getTmdbMovieId(matchedFromList) || id;
        const movieRes = await api.get(`/movies/${tmdbIdCandidate}`);
        const normalizedMovie = normalizeMovie(movieRes.data);

        if (normalizedMovie && isMounted) {
          setMovie(normalizedMovie);
          setMovieLoading(false);
          return;
        }

        if (matchedFromList && isMounted) {
          setMovie(matchedFromList);
          setMovieLoading(false);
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
              setMovieLoading(false);
            }
            // Fallback for missing fields
            if (!matchedMovie.title || (!matchedMovie.poster_path && !matchedMovie.posterImageUrl)) {
              try {
                const listRes = await api.get("/movies");
                if (!isMounted) return;
                const moviesList = normalizeMoviesList(listRes.data);
                const matched = moviesList.find((item) => String(item.id) === String(id));
                if (matched) setMovieListFallback(matched);
              } catch {
                // Ignore fallback list lookup errors and keep matched movie payload.
              }
            }
            return;
          }
        } catch {
          // Ignore fallback API errors and show retry state below.
        }
        if (isMounted) {
          setErr("Movie details are taking longer to load. Retrying...");
          retryTimeout = setTimeout(fetchMovie, 3000);
        }
      }
    };

    fetchMovie();

    return () => {
      isMounted = false;
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;

    let isMounted = true;

    const resolveInternalMovieId = async () => {
      const fromMovie = getInternalMovieId(movie);
      if (fromMovie) {
        if (isMounted) setInternalMovieId(String(fromMovie));
        return;
      }

      try {
        const listRes = await api.get("/movies");
        if (!isMounted) return;

        const moviesList = normalizeMoviesList(listRes.data);
        const currentTmdbCandidate = String(getTmdbMovieId(movie) || movie?.id || id);

        const matched = moviesList.find((item) => {
          const itemInternal = getInternalMovieId(item) || item?.id;
          const itemTmdb = getTmdbMovieId(item);

          if (String(itemInternal) === String(id)) return true;
          if (itemTmdb && String(itemTmdb) === currentTmdbCandidate) return true;

          return false;
        });

        if (matched) {
          const resolved = String(getInternalMovieId(matched) || matched.id || id);
          setInternalMovieId(resolved);
          return;
        }
      } catch {
        // Keep route id as fallback when lookup fails.
      }

      if (isMounted) {
        setInternalMovieId(String(id));
      }
    };

    resolveInternalMovieId();

    return () => {
      isMounted = false;
    };
  }, [id, movie, navigate]);

  useEffect(() => {
    if (!id) return;

    let isMounted = true;
    let retryTimeout;

    const fetchShowtimes = async () => {
      setShowtimesLoading(true);

      try {
        const res = await api.get(`/movies/${id}/showtimes`);
        const parsed = normalizeShowtimes(res.data);

        if (!isMounted) return;

        const normalized = parsed
          .map((item) => {
            const datetimeValue =
              item?.time || item?.startTime || item?.showTime || item?.startsAt || item?.start_at;
            const dt = new Date(datetimeValue);
            if (Number.isNaN(dt.getTime())) return null;

            return {
              id: item.id,
              movieId: item.movieId || item.movie_id || item.internalMovieId || null,
              ticketPriceCents: item.ticketPriceCents || item.priceInCents || item.price_cents || 0,
              // Use UTC methods: DB stores UTC which equals the IST time the admin entered
              dateValue: formatLocalDateValue(dt),
              timeValue: `${String(dt.getUTCHours()).padStart(2, "0")}:${String(dt.getUTCMinutes()).padStart(2, "0")}`,
            };
          })
          .filter(Boolean)
          .sort((a, b) => {
            if (a.dateValue === b.dateValue) return a.timeValue.localeCompare(b.timeValue);
            return a.dateValue.localeCompare(b.dateValue);
          });

        setShowtimes(normalized);
        setShowtimesLoading(false);

        if (!normalized.length) {
          setErr("No showtimes are available for this movie right now.");
        }
      } catch {
        if (isMounted) {
          setErr("Showtimes are taking longer to load. Retrying...");
          retryTimeout = setTimeout(fetchShowtimes, 3000);
        }
      }
    };

    fetchShowtimes();

    return () => {
      isMounted = false;
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [id]);

  const dateOptions = useMemo(() => {
    const uniqueDates = Array.from(new Set(showtimes.map((slot) => slot.dateValue)));
    return uniqueDates;
  }, [showtimes]);

  const timeOptions = useMemo(() => {
    return showtimes.filter((slot) => slot.dateValue === selectedDate);
  }, [selectedDate, showtimes]);

  const selectedShowtime = useMemo(() => {
    return timeOptions.find((slot) => String(slot.id) === String(selectedShowtimeId)) || null;
  }, [selectedShowtimeId, timeOptions]);

  useEffect(() => {
    if (!dateOptions.length) return;

    if (!selectedDate || !dateOptions.includes(selectedDate)) {
      setSelectedDate(dateOptions[0]);
    }
  }, [dateOptions, selectedDate]);

  useEffect(() => {
    if (!timeOptions.length) {
      setSelectedShowtimeId(null);
      return;
    }

    const exists = timeOptions.some((slot) => String(slot.id) === String(selectedShowtimeId));
    if (!exists) {
      setSelectedShowtimeId(timeOptions[0].id);
    }
  }, [selectedShowtimeId, timeOptions]);

  const selectedDateLabel = selectedDate ? formatDateLabel(selectedDate) : "N/A";
  const hasNoShowtimes = !showtimesLoading && showtimes.length === 0;

  const handleRequestShowtime = async (event) => {
    event.preventDefault();

    const tmdbMovieId = Number(id);
    if (!Number.isInteger(tmdbMovieId) || tmdbMovieId <= 0) {
      setRequestFeedback("");
      setRequestError("Movie is not ready for showtime request yet. Please retry shortly.");
      return;
    }

    setIsSubmittingRequest(true);
    setRequestFeedback("");
    setRequestError("");

    try {
      const payload = {
        tmdbMovieId,
      };

      if (requestNote.trim()) {
        payload.note = requestNote.trim();
      }

      try {
        await api.post("/showtime-requests", payload);
      } catch (error) {
        const status = Number(error?.response?.status) || 0;
        if (status !== 400 && status !== 422) {
          throw error;
        }

        await api.post("/showtime-requests", { tmdbMovieId });
      }

      setRequestFeedback("Showtime request sent to admin successfully.");
      setRequestNote("");
    } catch (error) {
      const backendMessage =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        "Unable to submit showtime request right now.";
      setRequestFeedback("");
      setRequestError(backendMessage);
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleContinue = () => {
  if (!selectedDate || !selectedShowtime || !internalMovieId) {
    setErr("Select a date and time to continue.");
    return;
  }

  navigate(
    `/movie/${id}/book/seats?date=${encodeURIComponent(selectedDate)}&time=${encodeURIComponent(
      selectedShowtime.timeValue
    )}&showtimeId=${encodeURIComponent(selectedShowtime.id)}`
  );
};

  const loading = movieLoading || showtimesLoading;

  if (loading) {
    return (
      <div className="seat-booking-page">
        <section className="seat-booking-hero seat-booking-hero-skeleton">
          <div className="seat-booking-hero-content">
            <div className="seat-booking-skeleton-line seat-booking-kicker-skeleton" />
            <div className="seat-booking-skeleton-line seat-booking-title-skeleton" />
            <div className="seat-booking-skeleton-line seat-booking-subtitle-skeleton" />
            <div className="seat-booking-skeleton-back" />
          </div>
        </section>

        <section className="seat-booking-layout">
          <div className="seat-booking-main-card">
            <div className="seat-booking-selection-block">
              <div className="seat-booking-skeleton-line seat-booking-heading-skeleton" />
              <div className="seat-booking-pill-row seat-booking-skeleton-row">
                {Array.from({ length: 7 }, (_, index) => (
                  <div className="seat-booking-date-pill-skeleton" key={`showtime-selection-date-skeleton-${index}`} />
                ))}
              </div>
            </div>

            <div className="seat-booking-selection-block">
              <div className="seat-booking-skeleton-line seat-booking-heading-skeleton" />
              <div className="seat-booking-pill-row seat-booking-skeleton-row">
                {Array.from({ length: 4 }, (_, index) => (
                  <div className="seat-booking-time-pill-skeleton" key={`showtime-selection-time-skeleton-${index}`} />
                ))}
              </div>
            </div>
          </div>

          <aside className="seat-booking-summary-card">
            <div className="seat-booking-skeleton-line seat-booking-summary-heading-skeleton" />
            {Array.from({ length: 5 }, (_, index) => (
              <div className="seat-booking-summary-line-skeleton" key={`showtime-selection-summary-line-${index}`} />
            ))}
            <div className="seat-booking-summary-button-skeleton" />
          </aside>
        </section>
      </div>
    );
  }

  // Prefer TMDB fields, fallback to /movies list fields and finally a safe placeholder.
  const movieForDisplay =
    (movie && (movie.title || movie.poster_path || movie.backdrop_path) ? movie : movieListFallback) ||
    {
      id: internalMovieId || id,
      title: `Movie #${internalMovieId || id}`,
      posterImageUrl: "",
    };

  const backdropUrl = movieForDisplay?.backdrop_path
    ? `${TMDB_IMAGE_BASE}/original${movieForDisplay.backdrop_path}`
    : movieForDisplay?.poster_path
      ? `${TMDB_IMAGE_BASE}/w780${movieForDisplay.poster_path}`
      : movieForDisplay?.posterImageUrl || "";

  const heroStyle = backdropUrl
    ? {
        backgroundImage: `linear-gradient(90deg, rgba(14, 25, 22, 0.88) 18%, rgba(14, 25, 22, 0.62) 55%, rgba(14, 25, 22, 0.9) 100%), url(${backdropUrl})`,
      }
    : undefined;

  return (
    <div className="seat-booking-page">
      <section className="seat-booking-hero" style={heroStyle}>
        <div className="seat-booking-hero-content">
          <p className="seat-booking-kicker">Showtime Selection</p>
          <h1>{movieForDisplay?.title || "Movie"}</h1>
          <p>Select your preferred date and showtime before seat selection.</p>
          <Link className="seat-booking-back-link" to={`/movie/${id}`}>
            Back to movie
          </Link>
        </div>
      </section>

      <section className="seat-booking-layout">
        <div className="seat-booking-main-card">
          {!hasNoShowtimes ? (
            <>
              <div className="seat-booking-selection-block">
                <h2>Select Date</h2>
                <div className="seat-booking-pill-row">
                  {dateOptions.map((dateValue) => {
                    const date = new Date(`${dateValue}T00:00:00`);
                    const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
                    const dayLabel = date.toLocaleDateString(undefined, { day: "2-digit", month: "short" });

                    return (
                      <button
                        key={dateValue}
                        type="button"
                        className={`seat-booking-pill ${selectedDate === dateValue ? "active" : ""}`}
                        onClick={() => setSelectedDate(dateValue)}
                      >
                        <span>{weekday}</span>
                        <strong>{dayLabel}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="seat-booking-selection-block">
                <h2>Select Time</h2>
                <div className="seat-booking-pill-row time-row">
                  {timeOptions.map((slot) => (
                    <button
                      key={slot.id}
                      type="button"
                      className={`seat-booking-time-pill ${String(selectedShowtimeId) === String(slot.id) ? "active" : ""}`}
                      onClick={() => setSelectedShowtimeId(slot.id)}
                    >
                      {formatTimeLabel(slot.timeValue)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <article className="showtime-empty-state-card">
              <h2>No showtimes available yet</h2>
              <p>
                {isAdmin
                  ? "Create the first showtime for this movie from admin panel."
                  : "Request admin to create a showtime for this movie."}
              </p>

              {isAdmin ? (
                <div className="showtime-empty-actions">
                  <Link
                    className="showtime-admin-create-link"
                    to={`/admin/showtimes?movieId=${encodeURIComponent(internalMovieId)}&movieTitle=${encodeURIComponent(movieForDisplay?.title || "")}`}
                  >
                    Create Showtime as Admin
                  </Link>
                </div>
              ) : (
                <form className="showtime-request-form" onSubmit={handleRequestShowtime}>
                  <label>
                    Note (optional)
                    <textarea
                      value={requestNote}
                      onChange={(event) => setRequestNote(event.target.value)}
                      rows={3}
                      placeholder="Any preferred timing or context"
                    />
                  </label>

                  <div className="showtime-empty-actions">
                    <button type="submit" className="showtime-request-submit-btn" disabled={isSubmittingRequest}>
                      {isSubmittingRequest ? "Sending request..." : "Request Showtime"}
                    </button>
                    <Link className="showtime-admin-create-link secondary" to="/me/showtime-requests">
                      View My Requests
                    </Link>
                  </div>

                  {requestFeedback ? <p className="showtime-request-feedback success">{requestFeedback}</p> : null}
                  {requestError ? <p className="showtime-request-feedback error">{requestError}</p> : null}
                </form>
              )}
            </article>
          )}

          {err && <div className="seat-booking-notice">{err}</div>}
        </div>

        <aside className="seat-booking-summary-card">
          <h3>Showtime Summary</h3>
          {!hasNoShowtimes ? (
            <>
              <p><span>Date</span><strong>{selectedDateLabel}</strong></p>
              <p><span>Time</span><strong>{selectedShowtime ? formatTimeLabel(selectedShowtime.timeValue) : "N/A"}</strong></p>
              <p><span>Price / seat</span><strong>{selectedShowtime ? formatCurrency((selectedShowtime.ticketPriceCents || 0) / 100) : "N/A"}</strong></p>
              <p><span>Showtime ID</span><strong>{selectedShowtime?.id || "N/A"}</strong></p>

              <button
                type="button"
                className="seat-booking-proceed-btn"
                onClick={handleContinue}
                disabled={!selectedShowtime}
              >
                Continue to Seat Selection
              </button>
            </>
          ) : (
            <>
              <p><span>Status</span><strong>Waiting for showtime creation</strong></p>
              <p><span>Action</span><strong>{isAdmin ? "Create a showtime" : "Submit request to admin"}</strong></p>
            </>
          )}
        </aside>
      </section>
    </div>
  );
}
