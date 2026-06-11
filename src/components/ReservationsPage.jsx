import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { getApiErrorMeta, isFinalPaymentStatus } from "../utils/bookingApi";
import {
  buildSeatsBySlotQuery,
  normalizeReservationsResponse,
  parseReservationCancelResponse,
  toReservationViewModel,
} from "../utils/reservationsApi";

function formatMoney(value) {
  if (!Number.isFinite(value)) return "N/A";

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDateTime(value) {
  if (!value) return "N/A";

  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "N/A";

  return dt.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRefundStatus(status) {
  if (!status) return "Unknown";
  return status.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function ReservationsPage() {
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [cancellingReservationIds, setCancellingReservationIds] = useState({});
  const [refundByReservationId, setRefundByReservationId] = useState({});
  const [latestRefundResult, setLatestRefundResult] = useState(null);

  const fetchReservations = async ({ silent = false, preserveActionFeedback = false } = {}) => {
    if (!silent) setLoading(true);
    setErr("");
    if (!preserveActionFeedback) {
      setActionErr("");
      setActionSuccess("");
    }

    try {
      const res = await api.get("/me/reservations", {
        params: { includeCancelled: includeCancelled ? "true" : "false" },
      });
      const responseData = res?.data;

      const list = normalizeReservationsResponse(responseData);
      if (!Array.isArray(list)) {
        setReservations([]);
        return;
      }

      setReservations(list.map((item) => toReservationViewModel(item)));
    } catch (error) {
      if (error?.response?.status === 401) {
        localStorage.removeItem("accessToken");
        localStorage.removeItem("userRole");
        window.dispatchEvent(new Event("auth"));
        setErr("Your session has expired. Please log in again to view reservations.");
        return;
      }

      const backendMessage =
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        "Unable to load your reservations right now.";

      setErr(backendMessage);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const refreshViewsAfterCancel = async (reservation) => {
    const requests = [
      fetchReservations({ silent: true, preserveActionFeedback: true }),
    ];

    const seatQuery = buildSeatsBySlotQuery({
      showtimeId: reservation.showtimeId,
      movieId: reservation.movieId,
      showtimeTime: reservation.showtimeTime,
    });
    if (seatQuery) {
      requests.push(api.get(`/showtimes/seats/by-slot?${seatQuery}`));
    }

    await Promise.allSettled(requests);

    window.dispatchEvent(
      new CustomEvent("booking-refresh", {
        detail: {
          showtimeId: reservation.showtimeId || null,
          source: "reservation-cancel",
        },
      })
    );
  };

  const handleCancelAction = async (reservation) => {
    const reservationId = reservation?.reservationId;
    const paymentId = Array.isArray(reservation?.paymentIds) ? reservation.paymentIds[0] : null;
    const canCancelReservation = reservation?.status === "CONFIRMED" && Number.isInteger(reservationId);
    const canCancelPayment =
      !canCancelReservation &&
      Number.isInteger(paymentId) &&
      paymentId > 0 &&
      reservation?.paymentStatus === "PENDING" &&
      !isFinalPaymentStatus(reservation?.paymentStatus);

    if (!canCancelReservation && !canCancelPayment) {
      setActionSuccess("");
      setActionErr("This booking cannot be cancelled from its current state.");
      return;
    }

    const actionLabel = canCancelReservation ? "Cancel reservation" : "Cancel payment";
    const shouldCancel = window.confirm(`${actionLabel} for ${reservation.movieTitle || "this movie"}?`);
    if (!shouldCancel) return;

    setActionErr("");
    setActionSuccess("");
    setLatestRefundResult(null);
    setCancellingReservationIds((prev) => ({
      ...prev,
      [reservation.id]: true,
    }));

    try {
      if (canCancelPayment) {
        await api.post(`/payments/${paymentId}/cancel`);
        setActionSuccess("Payment cancelled successfully.");
        await refreshViewsAfterCancel(reservation);
      } else {
        const res = await api.delete(`/reservations/${reservationId}`);
        const cancelResult = parseReservationCancelResponse(res?.data);

        setActionSuccess("Reservation cancelled successfully.");
        if (cancelResult?.refund) {
          setLatestRefundResult(cancelResult.refund);
          setRefundByReservationId((prev) => ({
            ...prev,
            [reservation.id]: cancelResult.refund,
          }));
        }

        await refreshViewsAfterCancel(reservation);
      }
    } catch (error) {
      const { status, message } = getApiErrorMeta(error);
      const lowerMessage = message.toLowerCase();

      if (status === 409 && lowerMessage.includes("already succeeded")) {
        setActionErr("Payment already succeeded. Refreshing booking state.");
        await refreshViewsAfterCancel(reservation);
      } else if (status === 409 && lowerMessage.includes("finalized")) {
        setActionErr("Payment already finalized. Refreshing booking state.");
        await refreshViewsAfterCancel(reservation);
      } else if (status === 502) {
        setActionErr("Payment gateway is temporarily unavailable. Please retry shortly.");
      } else {
        setActionErr(message || "Unable to update this booking right now.");
      }
    } finally {
      setCancellingReservationIds((prev) => {
        const next = { ...prev };
        delete next[reservation.id];
        return next;
      });
    }
  };

  useEffect(() => {
    fetchReservations();
  }, [includeCancelled]);

  const summaryText = useMemo(() => {
    if (!reservations.length) return "No reservations yet";
    return `${reservations.length} reservation${reservations.length > 1 ? "s" : ""}`;
  }, [reservations]);

  return (
    <div className="reservations-page">
      <section className="reservations-hero">
        <p className="reservations-kicker">My Reservations</p>
        <h1>Booking History</h1>
        <p>{summaryText}</p>
        <div className="reservations-controls">
          <label className="reservations-checkbox">
            <input
              type="checkbox"
              checked={includeCancelled}
              onChange={(event) => setIncludeCancelled(event.target.checked)}
            />
            Include cancelled reservations
          </label>
        </div>
      </section>

      <section className="reservations-content">
        {loading && (
          <div className="reservations-grid">
            {Array.from({ length: 3 }, (_, index) => (
              <article className="reservation-card reservation-card-skeleton" key={`reservation-skeleton-${index}`}>
                <div className="reservation-line-skeleton short" />
                <div className="reservation-line-skeleton medium" />
                <div className="reservation-line-skeleton long" />
                <div className="reservation-line-skeleton medium" />
              </article>
            ))}
          </div>
        )}

        {!loading && err && (
          <div className="reservations-feedback-card">
            <p>{err}</p>
            {err.toLowerCase().includes("log in again") ? (
              <Link className="reservations-browse-btn" to="/login">
                Go to login
              </Link>
            ) : null}
            <button type="button" className="reservations-retry-btn" onClick={fetchReservations}>
              Retry
            </button>
          </div>
        )}

        {!loading && !err && actionSuccess && (
          <div className="reservations-feedback-card success">
            <p>{actionSuccess}</p>
          </div>
        )}

        {!loading && !err && actionErr && (
          <div className="reservations-feedback-card error">
            <p>{actionErr}</p>
          </div>
        )}

        {!loading && !err && latestRefundResult && (
          <article className="reservation-refund-panel">
            <h3>Refund Status</h3>
            {!latestRefundResult.attempted && (
              <p className="reservation-refund-reason">
                Refund not attempted: {latestRefundResult.reason || "NO_SUCCEEDED_PAYMENT"}
              </p>
            )}

            {latestRefundResult.attempted && Array.isArray(latestRefundResult.items) && latestRefundResult.items.length > 0 && (
              <ul className="reservation-refund-list">
                {latestRefundResult.items.map((item, index) => (
                  <li key={`latest-refund-item-${item.paymentId || index}`}>
                    <strong>Payment #{item.paymentId || "N/A"}</strong>
                    <span>{formatRefundStatus(item.status)}</span>
                    {item.reason ? <em>{item.reason}</em> : null}
                  </li>
                ))}
              </ul>
            )}
          </article>
        )}

        {!loading && !err && !reservations.length && (
          <div className="reservations-feedback-card">
            <p>You have not made any reservations yet.</p>
            <Link className="reservations-browse-btn" to="/">
              Browse movies
            </Link>
          </div>
        )}

        {!loading && !err && reservations.length > 0 && (
          <div className="reservations-grid">
            {reservations.map((reservation) => (
              <article className="reservation-card" key={reservation.id}>
                <div className="reservation-card-header">
                  <h2>{reservation.movieTitle}</h2>
                  <span className={`reservation-status-badge ${reservation.status.toLowerCase()}`}>
                    {reservation.status}
                  </span>
                </div>

                <p>
                  <span>Showtime</span>
                  <strong>{formatDateTime(reservation.showtimeTime)}</strong>
                </p>
                <p>
                  <span>Booked on</span>
                  <strong>{formatDateTime(reservation.reservedAt)}</strong>
                </p>
                <p>
                  <span>Seats</span>
                  <strong>
                    {reservation.seats.length ? (
                      <span className="reservation-seat-chip-wrap">
                        {reservation.seats.map((seatLabel) => (
                          <span className="reservation-seat-chip" key={`${reservation.id}-${seatLabel}`}>
                            {seatLabel}
                          </span>
                        ))}
                      </span>
                    ) : "N/A"}
                  </strong>
                </p>
                <p>
                  <span>Total</span>
                  <strong>{formatMoney(reservation.totalInRupees)}</strong>
                </p>
                {reservation.status === "CANCELLED" && (
                  <p>
                    <span>Cancelled at</span>
                    <strong>{formatDateTime(reservation.cancelledAt)}</strong>
                  </p>
                )}

                {refundByReservationId[reservation.id] && (
                  <div className="reservation-refund-inline">
                    <h4>Refund</h4>
                    {!refundByReservationId[reservation.id].attempted && (
                      <p>Not attempted: {refundByReservationId[reservation.id].reason || "NO_SUCCEEDED_PAYMENT"}</p>
                    )}

                    {refundByReservationId[reservation.id].attempted && (
                      <ul className="reservation-refund-list">
                        {refundByReservationId[reservation.id].items.map((item, index) => (
                          <li key={`refund-item-${reservation.id}-${item.paymentId || index}`}>
                            <strong>Payment #{item.paymentId || "N/A"}</strong>
                            <span>{formatRefundStatus(item.status)}</span>
                            {item.reason ? <em>{item.reason}</em> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="reservation-card-actions">
                  {reservation.status === "CONFIRMED" ? (
                    <button
                      type="button"
                      className="reservation-cancel-btn"
                      disabled={Boolean(cancellingReservationIds[reservation.id])}
                      onClick={() => handleCancelAction(reservation)}
                    >
                      {Boolean(cancellingReservationIds[reservation.id]) ? "Cancelling..." : "Cancel Reservation"}
                    </button>
                  ) : reservation.paymentStatus === "PENDING" && reservation.paymentIds.length ? (
                    <button
                      type="button"
                      className="reservation-cancel-btn"
                      disabled={Boolean(cancellingReservationIds[reservation.id])}
                      onClick={() => handleCancelAction(reservation)}
                    >
                      {Boolean(cancellingReservationIds[reservation.id]) ? "Cancelling..." : "Cancel Payment"}
                    </button>
                  ) : (
                    <span className="reservation-action-note">No cancellation action available</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
