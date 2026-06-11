import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { api } from '../api';
import { getApiErrorMeta, isFinalPaymentStatus } from '../utils/bookingApi';

function toExpiryTimestamp(value) {
  if (value == null) return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }

  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }

    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.getTime();
  }

  return null;
}

export default function CheckoutForm() {
  const stripe = useStripe();
  const elements = useElements();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    clientSecret,
    expiresAt,
    showtimeId,
    paymentId,
    paymentStatus,
    total,
    movieRouteId,
    selectedDate,
    selectedTime,
  } = location.state || {};
  const expiryTimestamp = toExpiryTimestamp(expiresAt);

  const seatSelectionPath = (() => {
    if (!movieRouteId) return '/';

    const params = new URLSearchParams();
    if (selectedDate) params.set('date', String(selectedDate));
    if (selectedTime) params.set('time', String(selectedTime));
    if (showtimeId) params.set('showtimeId', String(showtimeId));

    const query = params.toString();
    return `/movie/${movieRouteId}/book/seats${query ? `?${query}` : ''}`;
  })();

  const [timeLeft, setTimeLeft] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [infoMessage, setInfoMessage] = useState(null);

  const resolvedPaymentId = useMemo(() => {
    const numericId = Number(paymentId);
    if (Number.isInteger(numericId) && numericId > 0) {
      return String(numericId);
    }

    return '';
  }, [paymentId]);

  const normalizedPaymentStatus = String(paymentStatus || '').toUpperCase();
  const canCancelPayment = Boolean(resolvedPaymentId) && !isFinalPaymentStatus(normalizedPaymentStatus);

  // True once the payment has been completed or explicitly cancelled — prevents auto-cancel on unmount
  const paymentFinalizedRef = useRef(false);
  // Holds the deferred-cancel timeout so it can be cleared if the component remounts (React StrictMode)
  const cancelTimeoutRef = useRef(null);

  const refreshBookingViewsAfterCancel = async () => {
    const requests = [
      api.get('/me/reservations', { params: { includeCancelled: 'true' } }),
    ];

    if (showtimeId && movieRouteId && selectedDate && selectedTime) {
      const seatQuery = new URLSearchParams({
        showtimeId: String(showtimeId),
        movieId: String(movieRouteId),
        date: String(selectedDate),
        time: String(selectedTime),
      });
      requests.push(api.get(`/showtimes/seats/by-slot?${seatQuery.toString()}`));
    }

    await Promise.allSettled(requests);

    window.dispatchEvent(
      new CustomEvent('booking-refresh', {
        detail: {
          showtimeId: Number(showtimeId) || null,
          source: 'payment-cancel',
        },
      })
    );
  };

  useEffect(() => {
    if (!expiryTimestamp) {
      setTimeLeft(null);
      return;
    }

    const updateTimeLeft = () => {
      if (paymentFinalizedRef.current) return;

      const now = Date.now();
      const distance = expiryTimestamp - now;
      if (distance <= 0) {
        setTimeLeft(0);
        paymentFinalizedRef.current = true; // stop further triggers

        if (resolvedPaymentId) {
          api.post(`/payments/${resolvedPaymentId}/cancel`)
            .catch(() => {})
            .finally(() => {
              refreshBookingViewsAfterCancel();
              navigate(seatSelectionPath, { replace: true });
            });
        } else {
          navigate(seatSelectionPath, { replace: true });
        }
      } else {
        setTimeLeft(distance);
      }
    };

    updateTimeLeft();
    const interval = setInterval(updateTimeLeft, 1000);

    return () => clearInterval(interval);
  }, [expiryTimestamp, navigate, seatSelectionPath]);

  // Warn user before closing/refreshing the tab while seats are locked.
  // Skip the warning if payment has been finalized (submitted or explicitly cancelled).
  useEffect(() => {
    if (!canCancelPayment) return;

    const handleBeforeUnload = (e) => {
      if (paymentFinalizedRef.current) return; // payment submitted or cancelled — no warning
      e.preventDefault();
      e.returnValue = 'Your seats are still locked. Leave without cancelling?';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [canCancelPayment]);

  // Auto-cancel payment when user navigates away (back button, link click, etc.)
  // Uses a 300ms deferred cancel so React StrictMode's fast fake unmount/remount cycle
  // can clear the timeout before it fires. Real navigation never remounts the component.
  useEffect(() => {
    if (!resolvedPaymentId) return;

    // Clear any leftover cancel scheduled by a previous unmount (handles StrictMode remount)
    if (cancelTimeoutRef.current) {
      clearTimeout(cancelTimeoutRef.current);
      cancelTimeoutRef.current = null;
    }

    return () => {
      if (paymentFinalizedRef.current) return; // payment done/cancelled explicitly — skip

      const idToCancel = resolvedPaymentId;
      cancelTimeoutRef.current = setTimeout(() => {
        api.post(`/payments/${idToCancel}/cancel`).catch(() => {
          // Best-effort: seat lock expires naturally via BullMQ if this fails
        });
      }, 300); // StrictMode remounts in <10ms and will clear this; real nav won't
    };
  }, [resolvedPaymentId]); // re-run if paymentId changes (shouldn't happen, but safe)

  const formatTime = (ms) => {
    if (ms == null) return "--:--";
    if (ms <= 0) return "00:00";
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  };

  const formattedTotal = Number.isFinite(total)
    ? new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(total)
    : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setIsProcessing(true);
    setErrorMessage(null);
    setInfoMessage(null);
    // Mark finalized so the unmount cleanup doesn't auto-cancel after Stripe redirects
    paymentFinalizedRef.current = true;
    const { error } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/booking-success`,
      },
    });
    if (error) {
      // Payment failed — allow retry, unset finalized so back-nav still cancels
      paymentFinalizedRef.current = false;
      setErrorMessage(error.message);
      setIsProcessing(false);
    }
  };

  const handleCancelPayment = () => {
    if (isProcessing || isCancelling) return;

    if (!canCancelPayment) {
      setInfoMessage('Payment is already finalized. Refreshing booking state.');
      refreshBookingViewsAfterCancel();
      return;
    }

    const shouldCancel = window.confirm(
      'Cancel payment and return to seat selection?'
    );

    if (!shouldCancel) return;

    const cancelPayment = async () => {
      if (!resolvedPaymentId) {
        setErrorMessage('Unable to cancel payment because backend numeric paymentId is missing.');
        return;
      }

      try {
        setIsCancelling(true);
        setErrorMessage(null);
        setInfoMessage(null);
        // Mark finalized before API call so the unmount cleanup doesn't fire a second cancel
        paymentFinalizedRef.current = true;
        await api.post(`/payments/${resolvedPaymentId}/cancel`);
        await refreshBookingViewsAfterCancel();
        navigate(seatSelectionPath, { replace: true });
      } catch (err) {
        paymentFinalizedRef.current = false; // Cancel failed — allow retry
        const { status, message } = getApiErrorMeta(err);
        const lowerMessage = message.toLowerCase();

        if (status === 409 && lowerMessage.includes('already succeeded')) {
          paymentFinalizedRef.current = true;
          setInfoMessage('Payment already succeeded. Redirecting to booking status.');
          const params = new URLSearchParams({
            payment_intent_client_secret: String(clientSecret || ''),
            redirect_status: 'succeeded',
          });
          navigate(`/booking-success?${params.toString()}`, { replace: true });
          return;
        }

        if (status === 409 && (lowerMessage.includes('finalized') || lowerMessage.includes('already'))) {
          paymentFinalizedRef.current = true;
          setInfoMessage('Payment already finalized. Refreshing booking state.');
          await refreshBookingViewsAfterCancel();
          navigate(seatSelectionPath, { replace: true });
          return;
        }

        if (status === 502) {
          setErrorMessage('Payment gateway is temporarily unavailable. Please try again.');
          return;
        }

        setErrorMessage(message || 'Failed to cancel payment. Please try again.');
      } finally {
        setIsCancelling(false);
      }
    };

    cancelPayment();
  };

  return (
    <form onSubmit={handleSubmit} className="checkout-form">
      <div className="checkout-header">
        <h2>Complete your payment</h2>
        <div className={`timer ${timeLeft != null && timeLeft < 120000 ? 'timer-danger' : ''}`}>
          Reservation expires in <strong>{formatTime(timeLeft)}</strong>
        </div>
      </div>

      <p className="checkout-helper-text">
        Your seats are temporarily locked. Complete payment before the timer ends.
      </p>

      <div className="checkout-element-wrap">
        <PaymentElement />
      </div>

      {errorMessage && <div className="error-message">{errorMessage}</div>}
      {infoMessage && <div className="checkout-info-message">{infoMessage}</div>}

      <div className="checkout-action-row">
        <button
          disabled={isProcessing || isCancelling || !stripe || (timeLeft != null && timeLeft <= 0)}
          className="pay-button"
        >
          {isProcessing ? "Processing..." : `Pay ${formattedTotal || 'Now'}`}
        </button>
        {canCancelPayment ? (
          <button
            type="button"
            className="checkout-cancel-btn"
            onClick={handleCancelPayment}
            disabled={isProcessing || isCancelling}
          >
            {isCancelling ? 'Cancelling...' : 'Cancel Payment'}
          </button>
        ) : (
          <span className="checkout-cancel-note">Payment already finalized</span>
        )}
      </div>

      <p className="checkout-secure-note">Secured by Stripe. Test cards only in test mode.</p>
    </form>
  );
}