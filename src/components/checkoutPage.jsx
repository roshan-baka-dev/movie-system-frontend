import React, { useEffect, useState } from 'react';
import { useLocation, Navigate, useNavigate } from 'react-router-dom';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import CheckoutForm from './CheckoutForm';

const stripeKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const stripePromise = stripeKey ? loadStripe(stripeKey) : null;

export default function CheckoutPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { clientSecret, movie, selectedSeats, selectedDate, selectedTime, total } = location.state || {};
  const [isCheckingIntentStatus, setIsCheckingIntentStatus] = useState(true);
  const [statusCheckMessage, setStatusCheckMessage] = useState('');

  if (!clientSecret) return <Navigate to="/" />;

  useEffect(() => {
    let isMounted = true;

    const checkExistingPayment = async () => {
      if (!stripePromise || !clientSecret) {
        if (isMounted) setIsCheckingIntentStatus(false);
        return;
      }

      try {
        const stripe = await stripePromise;
        if (!stripe) {
          if (isMounted) setIsCheckingIntentStatus(false);
          return;
        }

        const { paymentIntent, error } = await stripe.retrievePaymentIntent(clientSecret);

        if (!isMounted) return;

        if (error) {
          setStatusCheckMessage(error.message || 'Unable to verify payment status.');
          setIsCheckingIntentStatus(false);
          return;
        }

        if (paymentIntent?.status === 'succeeded') {
          const params = new URLSearchParams({
            payment_intent_client_secret: clientSecret,
            redirect_status: 'succeeded',
          });
          navigate(`/booking-success?${params.toString()}`, { replace: true });
          return;
        }

        setIsCheckingIntentStatus(false);
      } catch {
        if (isMounted) {
          setIsCheckingIntentStatus(false);
        }
      }
    };

    checkExistingPayment();

    return () => {
      isMounted = false;
    };
  }, [clientSecret, navigate]);

  if (!stripePromise) {
    return (
      <div className="checkout-page-container">
        <div className="checkout-config-warning">
          Stripe publishable key is missing. Add VITE_STRIPE_PUBLISHABLE_KEY in your .env file.
        </div>
      </div>
    );
  }

  if (isCheckingIntentStatus) {
    return (
      <div className="checkout-page-container">
        <div className="checkout-config-warning">
          Checking your payment status...
          {statusCheckMessage ? ` ${statusCheckMessage}` : ''}
        </div>
      </div>
    );
  }

  const selectedDateLabel = selectedDate
    ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
      })
    : 'N/A';

  const formattedTotal = Number.isFinite(total)
    ? new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(total)
    : 'N/A';

  const options = {
    clientSecret,
    appearance: {
      theme: 'night',
      variables: {
        colorPrimary: '#6366f1',
        colorBackground: '#151535',
        colorText: '#f5f7ff',
        borderRadius: '12px',
      },
    },
  };

  return (
    <div className="checkout-page-container">
      <div className="checkout-shell">
        <aside className="checkout-overview-card">
          <p className="checkout-overview-kicker">Booking Summary</p>
          <h1>{movie?.title || 'Your Booking'}</h1>
          <p className="checkout-overview-subtitle">Review your show details and complete payment securely.</p>

          <div className="checkout-overview-grid">
            <p><span>Date</span><strong>{selectedDateLabel}</strong></p>
            <p><span>Time</span><strong>{selectedTime || 'N/A'}</strong></p>
            <p><span>Seats</span><strong>{Array.isArray(selectedSeats) && selectedSeats.length ? selectedSeats.join(', ') : 'N/A'}</strong></p>
            <p><span>Total</span><strong>{formattedTotal}</strong></p>
          </div>
        </aside>

        <section className="checkout-payment-card">
          <Elements stripe={stripePromise} options={options}>
            <CheckoutForm />
          </Elements>
        </section>
      </div>
    </div>
  );
}