import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

function normalizeRequests(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

function formatDateTime(value) {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";

  return date.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusClass(status) {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "APPROVED") return "approved";
  if (normalized === "REJECTED") return "rejected";
  return "pending";
}

function getMovieTitle(request) {
  return (
    request?.movie?.title ||
    request?.movieTitle ||
    request?.title ||
    (request?.movieId ? `Movie #${request.movieId}` : "Movie")
  );
}

function getPreferredSlot(request) {
  const date = request?.preferredDate || request?.requestedDate || request?.date || "";
  const time = request?.preferredTime || request?.requestedTime || request?.time || "";

  if (!date && !time) return "Not specified";
  return [date, time].filter(Boolean).join(" ");
}

export default function MyShowtimeRequests() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const fetchRequests = async () => {
    setLoading(true);
    setErr("");

    try {
      const res = await api.get("/me/showtime-requests");
      const list = normalizeRequests(res?.data);
      setRequests(Array.isArray(list) ? list : []);
    } catch (error) {
      const backendMessage =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        "Unable to load your showtime requests right now.";
      setErr(backendMessage);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, []);

  const summaryText = useMemo(() => {
    if (!requests.length) return "No showtime requests yet";
    return `${requests.length} request${requests.length > 1 ? "s" : ""}`;
  }, [requests]);

  return (
    <div className="showtime-requests-page">
      <section className="showtime-requests-hero">
        <p className="showtime-requests-kicker">Showtime Requests</p>
        <h1>My Requests</h1>
        <p>{summaryText}</p>
      </section>

      <section className="showtime-requests-content">
        {loading && (
          <div className="showtime-requests-grid">
            {Array.from({ length: 3 }, (_, index) => (
              <article className="showtime-request-card showtime-request-card-skeleton" key={`showtime-request-skeleton-${index}`}>
                <div className="showtime-request-line-skeleton short" />
                <div className="showtime-request-line-skeleton medium" />
                <div className="showtime-request-line-skeleton long" />
              </article>
            ))}
          </div>
        )}

        {!loading && err && (
          <div className="showtime-requests-feedback">
            <p>{err}</p>
            <button type="button" className="showtime-requests-retry-btn" onClick={fetchRequests}>
              Retry
            </button>
          </div>
        )}

        {!loading && !err && !requests.length && (
          <div className="showtime-requests-feedback">
            <p>You have not requested any showtimes yet.</p>
            <Link className="showtime-requests-retry-btn" to="/movies">
              Browse movies
            </Link>
          </div>
        )}

        {!loading && !err && requests.length > 0 && (
          <div className="showtime-requests-grid">
            {requests.map((request, index) => {
              const requestId = request?.id || request?.requestId || `${index}`;
              const status = String(request?.status || "PENDING").toUpperCase();

              return (
                <article className="showtime-request-card" key={`my-showtime-request-${requestId}`}>
                  <div className="showtime-request-header">
                    <h2>{getMovieTitle(request)}</h2>
                    <span className={`showtime-request-status ${getStatusClass(status)}`}>{status}</span>
                  </div>

                  <p>
                    <span>Preferred slot</span>
                    <strong>{getPreferredSlot(request)}</strong>
                  </p>
                  <p>
                    <span>Requested on</span>
                    <strong>{formatDateTime(request?.createdAt || request?.requestedAt)}</strong>
                  </p>
                  <p>
                    <span>Last update</span>
                    <strong>{formatDateTime(request?.updatedAt || request?.reviewedAt)}</strong>
                  </p>

                  {request?.note ? (
                    <p className="showtime-request-note">
                      <span>Note</span>
                      <strong>{request.note}</strong>
                    </p>
                  ) : null}

                  {request?.adminNote || request?.reason ? (
                    <p className="showtime-request-note">
                      <span>Admin note</span>
                      <strong>{request.adminNote || request.reason}</strong>
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
