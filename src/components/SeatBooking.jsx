import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import {
  buildBookingAttemptSignature,
  createBookingSessionKey,
  getApiErrorMeta,
  initCheckoutWithRetry,
} from "../utils/bookingApi";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const FALLBACK_SHOW_TIMES = ["10:00", "13:15", "16:30", "19:45", "22:30"];
const PRICE_PER_SEAT = 220;
const BOOKED_SEAT_STATUSES = new Set([
  "BOOKED",
  "LOCKED",
  "RESERVED",
  "UNAVAILABLE",
  "OCCUPIED",
]);

// Use UTC methods so the displayed date matches what the admin entered (stored as UTC = IST-intended time)
function formatLocalDateValue(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatUtcDateValue(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function formatTimeLabel(timeValue) {
  const [hourRaw, minuteRaw] = timeValue.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return timeValue;

  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

function normalizeSeatStatus(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase();
}

function toUtcDateTimeValue(dateValue, timeValue) {
  const [hourRaw, minuteRaw] = String(timeValue || "").split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;

  const localDate = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(localDate.getTime())) return null;

  localDate.setHours(hour, minute, 0, 0);
  return {
    dateValue: formatUtcDateValue(localDate),
    timeValue: `${String(localDate.getUTCHours()).padStart(2, "0")}:${String(localDate.getUTCMinutes()).padStart(2, "0")}`,
  };
}

function deriveSeatCode(seat, index, rowLabels, seatsPerRow) {
  const explicitCode =
    seat?.seatCode || seat?.code || seat?.label || seat?.seatLabel || seat?.position;

  if (typeof explicitCode === "string") {
    const compactCode = explicitCode.replace(/\s+/g, "").toUpperCase();
    const matched = compactCode.match(/^([A-Z])[-_]?(\d{1,2})$/);
    if (matched) {
      return `${matched[1]}${Number(matched[2])}`;
    }
  }

  const rawRow =
    seat?.row ?? seat?.rowLabel ?? seat?.rowName ?? seat?.seatRow ?? seat?.rowNumber;
  let rowLetter = "";
  if (typeof rawRow === "string" && rawRow.trim()) {
    rowLetter = rawRow.trim().charAt(0).toUpperCase();
  } else if (typeof rawRow === "number" && Number.isFinite(rawRow)) {
    rowLetter = rowLabels[rawRow - 1] || rowLabels[rawRow] || "";
  }

  const rawSeatNumber =
    seat?.seatNumber ?? seat?.number ?? seat?.seatNo ?? seat?.column ?? seat?.col;
  const numericSeat = Number(rawSeatNumber);

  if (rowLetter && Number.isInteger(numericSeat) && numericSeat > 0) {
    const normalizedSeatNumber =
      numericSeat > seatsPerRow ? ((numericSeat - 1) % seatsPerRow) + 1 : numericSeat;
    return `${rowLetter}${normalizedSeatNumber}`;
  }

  if (Number.isInteger(numericSeat) && numericSeat > seatsPerRow) {
    const zeroBased = numericSeat - 1;
    const rowIndex = Math.floor(zeroBased / seatsPerRow);
    const row = rowLabels[rowIndex];
    const seatNumber = (zeroBased % seatsPerRow) + 1;
    if (row) return `${row}${seatNumber}`;
  }

  const fallbackRow = rowLabels[Math.floor(index / seatsPerRow)];
  if (!fallbackRow) return "";

  const fallbackSeatNumber =
    Number.isInteger(numericSeat) && numericSeat > 0 && numericSeat <= seatsPerRow
      ? numericSeat
      : (index % seatsPerRow) + 1;

  return `${fallbackRow}${fallbackSeatNumber}`;
}

export default function SeatBooking() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const [movie, setMovie] = useState(null);
  const [movieListFallback, setMovieListFallback] = useState(null);
  const [internalMovieId, setInternalMovieId] = useState(id || "");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [showtimeErr, setShowtimeErr] = useState("");
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [notice, setNotice] = useState("");
  const [isProceeding, setIsProceeding] = useState(false);
  const [showtimeSlots, setShowtimeSlots] = useState([]);
  const [seatStatus, setSeatStatus] = useState({}); // { "A1": "booked", ... }
  const [seatRefreshNonce, setSeatRefreshNonce] = useState(0);
  const bookingSessionRef = useRef({ signature: "", key: "" });
  const preselectedDate = searchParams.get("date") || "";
  const preselectedTime = searchParams.get("time") || "";
  const preselectedShowtimeId = searchParams.get("showtimeId") || "";
  const hasPreselectedSlot = Boolean(preselectedShowtimeId || (preselectedDate && preselectedTime));

  const dateOptions = useMemo(() => {
    if (showtimeSlots.length) {
      const uniqueDates = Array.from(new Set(showtimeSlots.map((slot) => slot.dateValue)));
      return uniqueDates.map((dateValue) => {
        const date = new Date(`${dateValue}T00:00:00`);
        return {
          value: dateValue,
          weekday: date.toLocaleDateString(undefined, { weekday: "short" }),
          dayLabel: date.toLocaleDateString(undefined, { day: "2-digit", month: "short" }),
        };
      });
    }

    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() + index);
      return {
        value: formatLocalDateValue(date),
        weekday: date.toLocaleDateString(undefined, { weekday: "short" }),
        dayLabel: date.toLocaleDateString(undefined, { day: "2-digit", month: "short" }),
      };
    });
  }, [showtimeSlots]);

  const [selectedDate, setSelectedDate] = useState(() => dateOptions[0]?.value || "");
  const [selectedTime, setSelectedTime] = useState("");

  const timeOptions = useMemo(() => {
    if (showtimeSlots.length) {
      const slotsForDate = showtimeSlots
        .filter((slot) => slot.dateValue === selectedDate)
        .sort((a, b) => a.timeValue.localeCompare(b.timeValue));

      const uniqueTimes = Array.from(new Set(slotsForDate.map((slot) => slot.timeValue)));
      return uniqueTimes.map((timeValue) => ({
        value: timeValue,
        label: formatTimeLabel(timeValue),
      }));
    }

    return FALLBACK_SHOW_TIMES.map((timeValue) => ({
      value: timeValue,
      label: formatTimeLabel(timeValue),
    }));
  }, [selectedDate, showtimeSlots]);

  const selectedTimeLabel = useMemo(() => {
    const match = timeOptions.find((option) => option.value === selectedTime);
    return match ? match.label : selectedTime;
  }, [selectedTime, timeOptions]);

  const activeShowtimeSlot = useMemo(() => {
    if (!showtimeSlots.length) return null;

    if (preselectedShowtimeId) {
      return (
        showtimeSlots.find((slot) => String(slot.id) === String(preselectedShowtimeId)) || null
      );
    }

    return (
      showtimeSlots.find(
        (slot) => slot.dateValue === selectedDate && slot.timeValue === selectedTime
      ) || null
    );
  }, [preselectedShowtimeId, selectedDate, selectedTime, showtimeSlots]);

  useEffect(() => {
    const handleBookingRefresh = (event) => {
      const refreshedShowtimeId = Number(event?.detail?.showtimeId);
      const currentShowtimeId = Number(activeShowtimeSlot?.id || preselectedShowtimeId);

      if (
        Number.isInteger(refreshedShowtimeId) &&
        refreshedShowtimeId > 0 &&
        Number.isInteger(currentShowtimeId) &&
        currentShowtimeId > 0 &&
        refreshedShowtimeId !== currentShowtimeId
      ) {
        return;
      }

      setSeatRefreshNonce((value) => value + 1);
    };

    window.addEventListener("booking-refresh", handleBookingRefresh);
    return () => window.removeEventListener("booking-refresh", handleBookingRefresh);
  }, [activeShowtimeSlot?.id, preselectedShowtimeId]);

  useEffect(() => {
    if (!hasPreselectedSlot) return;

    setSelectedDate(preselectedDate);
    setSelectedTime(preselectedTime);
    setSelectedSeats([]);
    setNotice("");
  }, [hasPreselectedSlot, preselectedDate, preselectedTime]);

  useEffect(() => {
    if (!preselectedShowtimeId || !showtimeSlots.length) return;

    const slotById = showtimeSlots.find(
      (slot) => String(slot.id) === String(preselectedShowtimeId)
    );

    if (!slotById) return;

    const shouldReset =
      selectedDate !== slotById.dateValue || selectedTime !== slotById.timeValue;

    if (selectedDate !== slotById.dateValue) {
      setSelectedDate(slotById.dateValue);
    }
    if (selectedTime !== slotById.timeValue) {
      setSelectedTime(slotById.timeValue);
    }
    if (shouldReset) {
      setSelectedSeats([]);
      setNotice("");
    }
  }, [preselectedShowtimeId, selectedDate, selectedTime, showtimeSlots]);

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
        if (matchedFromList && isMounted) {
          setMovieListFallback(matchedFromList);
        }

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
          // Ignore fallback fetch errors and use retry UX below.
        }

        if (isMounted) {
          setMovie({
            id,
            title: `Movie #${id}`,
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
  }, [id, movie]);

  useEffect(() => {
    if (!id) return;

    let isMounted = true;
    let retryTimeout;

    const fetchShowtimes = async () => {
      setShowtimeErr("");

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
              // Use UTC methods: DB stores UTC which equals the IST time the admin entered
              dateValue: formatLocalDateValue(dt),
              timeValue: `${String(dt.getUTCHours()).padStart(2, "0")}:${String(dt.getUTCMinutes()).padStart(2, "0")}`,
              utcDateValue: formatLocalDateValue(dt),
              utcTimeValue: `${String(dt.getUTCHours()).padStart(2, "0")}:${String(dt.getUTCMinutes()).padStart(2, "0")}`,
            };
          })
          .filter(Boolean)
          .sort((a, b) => {
            if (a.dateValue === b.dateValue) return a.timeValue.localeCompare(b.timeValue);
            return a.dateValue.localeCompare(b.dateValue);
          });

        setShowtimeSlots(normalized);
      } catch {
        if (isMounted) {
          setShowtimeErr("Showtimes are taking longer to load. Retrying...");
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

  // Fetch seat status from backend for selected slot
  // Fetch seat status from backend for selected slot
  useEffect(() => {
    const showtimeId = activeShowtimeSlot?.id || preselectedShowtimeId;
    if (!showtimeId) return;

    let isMounted = true;
    let retryTimeout;

    const fetchSeats = async () => {
      setSeatStatus({});
      try {
        const response = await api.get(`/showtimes/${showtimeId}/seats`);
        const candidateArray =
          response?.data?.data ?? response?.data ?? [];

        if (!isMounted) return;

        // Safely extract the array
        const normalizedSeatArray = Array.isArray(candidateArray) ? candidateArray : [];

        // Transform the flat array into a dictionary map { "A1": { id: 457, status: "AVAILABLE" } }
        const seatsMap = {};
        const rowLabels = ["A", "B", "C", "D", "E", "F"];
        const seatsPerRow = 8;

        normalizedSeatArray.forEach((seat, index) => {
          const seatCode = deriveSeatCode(seat, index, rowLabels, seatsPerRow);
          if (!seatCode) return;

          const resolvedStatus = normalizeSeatStatus(
            seat?.status ?? seat?.seatStatus ?? seat?.availability
          );

          seatsMap[seatCode] = {
            ...seat,
            status: resolvedStatus,
          };
        });

        setSeatStatus(seatsMap);
        setSelectedSeats((prev) =>
          prev.filter(
            (seatCode) =>
              seatsMap[seatCode] && !BOOKED_SEAT_STATUSES.has(seatsMap[seatCode]?.status)
          )
        );

      } catch {
        if (isMounted) {
          retryTimeout = setTimeout(fetchSeats, 3000);
        }
      }
    };

    fetchSeats();

    return () => {
      isMounted = false;
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [activeShowtimeSlot?.id, preselectedShowtimeId, seatRefreshNonce]);

  useEffect(() => {
    if (!dateOptions.length) {
      setSelectedDate("");
      return;
    }

    if (hasPreselectedSlot) {
      if (preselectedShowtimeId) return;
      if (selectedDate !== preselectedDate) {
        setSelectedDate(preselectedDate);
      }
      return;
    }

    const selectedDateExists = dateOptions.some((option) => option.value === selectedDate);
    if (!selectedDateExists) {
      setSelectedDate(dateOptions[0].value);
      setSelectedSeats([]);
      setNotice("");
    }
  }, [dateOptions, hasPreselectedSlot, preselectedDate, preselectedShowtimeId, selectedDate]);

  useEffect(() => {
    if (!timeOptions.length) {
      setSelectedTime("");
      return;
    }

    if (hasPreselectedSlot) {
      if (preselectedShowtimeId) return;
      if (selectedTime !== preselectedTime) {
        setSelectedTime(preselectedTime);
      }
      return;
    }

    const selectedTimeExists = timeOptions.some((option) => option.value === selectedTime);
    if (!selectedTimeExists) {
      setSelectedTime(timeOptions[0].value);
    }
  }, [hasPreselectedSlot, preselectedShowtimeId, preselectedTime, selectedTime, timeOptions]);

  const rows = ["A", "B", "C", "D", "E", "F"];
  const seatsPerRow = 8;

  // Use seatStatus from backend
  // Use seatStatus from backend
  const bookedSeats = useMemo(() => {
    const booked = new Set();
    Object.entries(seatStatus).forEach(([seatCode, seatData]) => {
      // Check the status property of the seat object
      if (BOOKED_SEAT_STATUSES.has(normalizeSeatStatus(seatData?.status))) {
        booked.add(seatCode);
      }
    });
    return booked;
  }, [seatStatus]);

  const selectedDateLabel = useMemo(() => {
    const match = dateOptions.find((item) => item.value === selectedDate);
    return match ? `${match.weekday}, ${match.dayLabel}` : selectedDate;
  }, [dateOptions, selectedDate]);

  const total = selectedSeats.length * PRICE_PER_SEAT;

  const toggleSeat = (seatCode, seatIndex) => {
    if (bookedSeats.has(seatCode)) return;

    setSelectedSeats((prev) => {
      if (prev.includes(seatCode)) {
        return prev.filter((seat) => seat !== seatCode);
      }
      return [...prev, seatCode];
    });

    setNotice("");
  };

  const handleProceed = async () => {
    if (isProceeding) return;

    if (!selectedSeats.length) {
      setNotice("Select at least one seat to continue.");
      return;
    }

    // Map the selected "A1", "A2" strings back to their numeric database IDs
    const selectedSeatIds = selectedSeats
      .map((seatCode) => seatStatus[seatCode]?.id)
      .map((seatId) => Number(seatId))
      .filter((seatId) => Number.isInteger(seatId) && seatId > 0);

    if (selectedSeatIds.length !== selectedSeats.length) {
      setNotice("Seat data is out of sync. Please reselect your seats.");
      return;
    }


    // Prefer the showtime id from the query params, fallback to date/time lookup.
    const parsedShowtimeId = Number(preselectedShowtimeId);
    const showtimeObj = showtimeSlots.find(
      (slot) => slot.dateValue === selectedDate && slot.timeValue === selectedTime
    );
    const showtimeId = Number.isFinite(parsedShowtimeId) && parsedShowtimeId > 0
      ? parsedShowtimeId
      : showtimeObj?.id;
    if (!showtimeId) {
      setNotice("Could not resolve showtime ID. Please try again.");
      return;
    }

    const bookingSignature = buildBookingAttemptSignature(showtimeId, selectedSeatIds);
    if (!bookingSignature) {
      setNotice("Unable to start checkout. Please reselect seats and try again.");
      return;
    }

    const hasMatchingBookingSession =
      bookingSessionRef.current.signature === bookingSignature && bookingSessionRef.current.key;
    const idempotencyKey = hasMatchingBookingSession
      ? bookingSessionRef.current.key
      : createBookingSessionKey();

    bookingSessionRef.current = {
      signature: bookingSignature,
      key: idempotencyKey,
    };

    try {
      setIsProceeding(true);
      setNotice("");

      const checkoutResult = await initCheckoutWithRetry({
        apiClient: api,
        showtimeId,
        seatIds: selectedSeatIds,
        idempotencyKey,
        createNewIdempotencyKey: createBookingSessionKey,
        onIdempotencyReused: (newKey) => {
          bookingSessionRef.current = {
            signature: bookingSignature,
            key: newKey,
          };
          setNotice("Session expired, retrying with a new booking session.");
        },
      });

      const {
        clientSecret,
        expiresAt,
        paymentId,
        providerPaymentIntentId,
        lockedSeats,
        payments,
        paymentIds,
      } = checkoutResult.data;

      const pendingPayment = payments.find((item) => String(item?.status || "").toUpperCase() === "PENDING");
      const paymentStatus = String(pendingPayment?.status || payments[0]?.status || "PENDING").toUpperCase();

      if (!clientSecret) {
        setNotice("Checkout session is missing client secret. Please try again.");
        return;
      }

      navigate("/checkout", {
        state: {
          clientSecret,
          expiresAt,
          showtimeId,
          paymentId,
          paymentIds,
          paymentStatus,
          providerPaymentIntentId,
          bookingSessionKey: checkoutResult.idempotencyKey,
          movieRouteId: id,
          movie,
          selectedSeats,
          selectedDate,
          selectedTime,
          total,
          lockedSeats,
        },
      });
    } catch (err) {
      const { status, code, message } = getApiErrorMeta(err);

      let msg = "Failed to initiate payment. Please try again.";
      if (code === "IDEMPOTENCY_KEY_REUSED") {
        msg = "Session expired, retrying with a new booking session.";
      } else if (status === 409) {
        msg = "Selected seats are no longer available or your lock expired. Please refresh seat selection.";
      } else if (status === 502) {
        msg = "Payment gateway is temporarily unavailable. Please retry in a moment.";
      } else if (status === 401 || status === 403) {
        msg = "Please log in again to continue checkout.";
      } else if (message) {
        msg = message;
      }

      setNotice(msg);
    } finally {
      setIsProceeding(false);
    }
  };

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
                  <div className="seat-booking-date-pill-skeleton" key={`seat-booking-date-skeleton-${index}`} />
                ))}
              </div>
            </div>

            <div className="seat-booking-selection-block">
              <div className="seat-booking-skeleton-line seat-booking-heading-skeleton" />
              <div className="seat-booking-pill-row seat-booking-skeleton-row">
                {Array.from({ length: 5 }, (_, index) => (
                  <div className="seat-booking-time-pill-skeleton" key={`seat-booking-time-skeleton-${index}`} />
                ))}
              </div>
            </div>

            <div className="seat-booking-seat-map-wrap">
              <div className="seat-booking-screen seat-booking-screen-skeleton" />

              <div className="seat-booking-seat-grid">
                {Array.from({ length: 6 }, (_, rowIndex) => (
                  <div className="seat-booking-seat-row" key={`seat-booking-row-skeleton-${rowIndex}`}>
                    <span className="seat-booking-row-label seat-booking-row-label-skeleton" />
                    <div className="seat-booking-row-seats">
                      {Array.from({ length: 8 }, (_, seatIndex) => (
                        <div className="seat-booking-seat-skeleton" key={`seat-booking-seat-skeleton-${rowIndex}-${seatIndex}`} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="seat-booking-legend">
                <span className="seat-booking-legend-skeleton" />
                <span className="seat-booking-legend-skeleton" />
                <span className="seat-booking-legend-skeleton" />
              </div>
            </div>
          </div>

          <aside className="seat-booking-summary-card">
            <div className="seat-booking-skeleton-line seat-booking-summary-heading-skeleton" />
            {Array.from({ length: 5 }, (_, index) => (
              <div className="seat-booking-summary-line-skeleton" key={`seat-booking-summary-line-${index}`} />
            ))}
            <div className="seat-booking-summary-button-skeleton" />
          </aside>
        </section>

        {(err || showtimeErr) && <p className="seat-booking-retry-note">{err || showtimeErr}</p>}
      </div>
    );
  }

  const movieForDisplay =
    movie || {
      id,
      title: `Movie #${id}`,
      poster_path: "",
      backdrop_path: "",
    };

  const backdropUrl = movieForDisplay.backdrop_path
    ? `${TMDB_IMAGE_BASE}/original${movieForDisplay.backdrop_path}`
    : movieForDisplay.poster_path
      ? `${TMDB_IMAGE_BASE}/w780${movieForDisplay.poster_path}`
      : "";

  const heroStyle = backdropUrl
    ? {
        backgroundImage: `linear-gradient(90deg, rgba(14, 25, 22, 0.88) 18%, rgba(14, 25, 22, 0.62) 55%, rgba(14, 25, 22, 0.9) 100%), url(${backdropUrl})`,
      }
    : undefined;

  return (
    <div className="seat-booking-page">
      <section className="seat-booking-hero" style={heroStyle}>
        <div className="seat-booking-hero-content">
          <p className="seat-booking-kicker">Seat Booking</p>
          <h1>{movieForDisplay.title}</h1>
          <p>{hasPreselectedSlot ? "Choose your preferred seats for this showtime." : "Pick your show date, show time, and preferred seats."}</p>
          <Link className="seat-booking-back-link" to={hasPreselectedSlot ? `/movie/${id}/book` : `/movie/${id}`}>
            {hasPreselectedSlot ? "Change showtime" : "Back to movie"}
          </Link>
        </div>
      </section>

      <section className="seat-booking-layout">
        <div className="seat-booking-main-card">
          {!hasPreselectedSlot && (
            <>
              <div className="seat-booking-selection-block">
                <h2>Select Date</h2>
                <div className="seat-booking-pill-row">
                  {dateOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`seat-booking-pill ${selectedDate === option.value ? "active" : ""}`}
                      onClick={() => {
                        setSelectedDate(option.value);
                        setNotice("");
                      }}
                    >
                      <span>{option.weekday}</span>
                      <strong>{option.dayLabel}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <div className="seat-booking-selection-block">
                <h2>Select Time</h2>
                <div className="seat-booking-pill-row time-row">
                  {timeOptions.map((timeOption) => (
                    <button
                      key={timeOption.value}
                      type="button"
                      className={`seat-booking-time-pill ${selectedTime === timeOption.value ? "active" : ""}`}
                      onClick={() => {
                        setSelectedTime(timeOption.value);
                        setSelectedSeats([]);
                        setNotice("");
                      }}
                    >
                      {timeOption.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {hasPreselectedSlot && (
            <div className="seat-booking-notice">
              Showtime locked: {selectedDateLabel} at {selectedTimeLabel || "N/A"}. Use Change showtime to pick another slot.
            </div>
          )}

          <div className="seat-booking-seat-map-wrap">
            <div className="seat-booking-screen">Screen</div>

            <div className="seat-booking-seat-grid">
              {rows.map((row, rowIndex) => (
                <div className="seat-booking-seat-row" key={row}>
                  <span className="seat-booking-row-label">{row}</span>
                  <div className="seat-booking-row-seats">
                    {Array.from({ length: seatsPerRow }, (_, seatOffset) => {
                      const seatNumber = seatOffset + 1;
                      const seatCode = `${row}${seatNumber}`;
                      // const seatIndex = rowIndex * seatsPerRow + seatOffset;
                      const isBooked = bookedSeats.has(seatCode);
                      const isSelected = selectedSeats.includes(seatCode);

                      return (
                        <button
                          key={seatCode}
                          type="button"
                          className={`seat-booking-seat ${isBooked ? "booked" : ""} ${isSelected ? "selected" : ""}`}
                          disabled={isBooked}
                          onClick={() => toggleSeat(seatCode)}
                        >
                          {seatNumber}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="seat-booking-legend">
              <span><i className="legend-dot available" /> Available</span>
              <span><i className="legend-dot selected" /> Selected</span>
              <span><i className="legend-dot booked" /> Booked</span>
            </div>
          </div>
        </div>

        <aside className="seat-booking-summary-card">
          <h3>Booking Summary</h3>
          <p><span>Date</span><strong>{selectedDateLabel}</strong></p>
          <p><span>Time</span><strong>{selectedTimeLabel || "N/A"}</strong></p>
          <p><span>Seats</span><strong>{selectedSeats.length ? selectedSeats.join(", ") : "None selected"}</strong></p>
          <p><span>Price / seat</span><strong>{formatCurrency(PRICE_PER_SEAT)}</strong></p>
          <p className="total-row"><span>Total</span><strong>{formatCurrency(total)}</strong></p>

          <button
            type="button"
            className="seat-booking-proceed-btn"
            onClick={handleProceed}
            disabled={isProceeding}
          >
            {isProceeding ? (
              <>
                <span className="seat-booking-btn-spinner" aria-hidden="true" />
                Processing...
              </>
            ) : (
              "Continue"
            )}
          </button>

          {notice && <div className="seat-booking-notice">{notice}</div>}
          {showtimeErr && <div className="seat-booking-notice">{showtimeErr}</div>}
        </aside>
      </section>
    </div>
  );
}
