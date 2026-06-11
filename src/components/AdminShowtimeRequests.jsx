import React, { useEffect, useState } from "react";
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

function getMovieId(request) {
  return request?.movie?.id || request?.movieId || request?.movie_id || null;
}

async function patchRequestStatus(requestId, nextStatus) {
  const payloadCandidates = [
    { status: nextStatus },
    { decision: nextStatus },
    { action: String(nextStatus).toLowerCase() },
  ];

  let lastError;
  for (const payload of payloadCandidates) {
    try {
      return await api.patch(`/admin/showtime-requests/${requestId}`, payload);
    } catch (error) {
      lastError = error;

      const status = Number(error?.response?.status) || 0;
      if (status !== 400 && status !== 422) {
        throw error;
      }
    }
  }

  throw lastError;
}

export default function AdminShowtimeRequests() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [updatingIds, setUpdatingIds] = useState({});

  const fetchRequests = async () => {
    setLoading(true);
    setErr("");

    try {
      const res = await api.get("/admin/showtime-requests");
      const list = normalizeRequests(res?.data);
      setRequests(Array.isArray(list) ? list : []);
    } catch (error) {
      const backendMessage =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        "Unable to load showtime requests right now.";
      setErr(backendMessage);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, []);

  const handleStatusChange = async (request, nextStatus) => {
    const requestId = request?.id || request?.requestId;
    if (!requestId) {
      setActionMessage("Request id is missing for this row.");
      return;
    }

    setActionMessage("");
    setUpdatingIds((prev) => ({
      ...prev,
      [requestId]: true,
    }));

    try {
      await patchRequestStatus(requestId, nextStatus);

      setRequests((prev) =>
        prev.map((item) => {
          const itemId = item?.id || item?.requestId;
          if (String(itemId) !== String(requestId)) return item;

          return {
            ...item,
            status: nextStatus,
            updatedAt: new Date().toISOString(),
          };
        })
      );

      setActionMessage(`Request #${requestId} ${nextStatus.toLowerCase()}.`);
    } catch (error) {
      const backendMessage =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        `Failed to update request #${requestId}.`;
      setActionMessage(backendMessage);
    } finally {
      setUpdatingIds((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
    }
  };

  return (
    <div className="showtime-requests-page">
      <section className="showtime-requests-hero">
        <p className="showtime-requests-kicker">Admin Panel</p>
        <h1>Showtime Requests</h1>
        <p>Approve or reject user requests, then create showtimes for approved movies.</p>
      </section>

      <section className="showtime-requests-content">
        {loading && (
          <div className="showtime-requests-grid">
            {Array.from({ length: 3 }, (_, index) => (
              <article className="showtime-request-card showtime-request-card-skeleton" key={`admin-showtime-request-skeleton-${index}`}>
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

        {!loading && !err && actionMessage && (
          <div className="showtime-requests-feedback">
            <p>{actionMessage}</p>
          </div>
        )}

        {!loading && !err && !requests.length && (
          <div className="showtime-requests-feedback">
            <p>No showtime requests are pending.</p>
          </div>
        )}

        {!loading && !err && requests.length > 0 && (
          <div className="showtime-requests-grid">
            {requests.map((request, index) => {
              const requestId = request?.id || request?.requestId || `${index}`;
              const status = String(request?.status || "PENDING").toUpperCase();
              const movieId = getMovieId(request);
              const isUpdating = Boolean(updatingIds[requestId]);
              const isPending = status === "PENDING";

              return (
                <article className="showtime-request-card" key={`admin-showtime-request-${requestId}`}>
                  <div className="showtime-request-header">
                    <h2>{getMovieTitle(request)}</h2>
                    <span className={`showtime-request-status ${getStatusClass(status)}`}>{status}</span>
                  </div>

                  <p>
                    <span>Requested by</span>
                    <strong>{request?.user?.email || request?.userEmail || request?.requestedBy || "N/A"}</strong>
                  </p>
                  <p>
                    <span>Created on</span>
                    <strong>{formatDateTime(request?.createdAt || request?.requestedAt)}</strong>
                  </p>
                  <p>
                    <span>Preferred slot</span>
                    <strong>{request?.preferredDate || request?.requestedDate || "N/A"} {request?.preferredTime || request?.requestedTime || ""}</strong>
                  </p>

                  {request?.note ? (
                    <p className="showtime-request-note">
                      <span>Note</span>
                      <strong>{request.note}</strong>
                    </p>
                  ) : null}

                  <div className="showtime-request-actions">
                    <button
                      type="button"
                      className="showtime-request-btn approve"
                      onClick={() => handleStatusChange(request, "APPROVED")}
                      disabled={!isPending || isUpdating}
                    >
                      {isUpdating ? "Updating..." : "Approve"}
                    </button>
                    <button
                      type="button"
                      className="showtime-request-btn reject"
                      onClick={() => handleStatusChange(request, "REJECTED")}
                      disabled={!isPending || isUpdating}
                    >
                      {isUpdating ? "Updating..." : "Reject"}
                    </button>

                    {movieId ? (
                      <Link className="showtime-request-btn link" to={`/admin/showtimes?movieId=${encodeURIComponent(movieId)}`}>
                        Create Showtime
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
