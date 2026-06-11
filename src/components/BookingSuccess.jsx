import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { loadStripe } from '@stripe/stripe-js';

const stripeKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const stripePromise = stripeKey ? loadStripe(stripeKey) : null;

function formatMoney(amount, currency = 'inr') {
  if (!Number.isFinite(amount)) return 'N/A';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: String(currency || 'INR').toUpperCase(),
    maximumFractionDigits: 0,
  }).format(amount / 100);
}

function getStatusMeta(status) {
  switch (status) {
    case 'succeeded':
      return {
        state: 'success',
        title: 'Payment Successful',
        description: 'Your booking is confirmed. Your seats are now reserved.',
      };
    case 'processing':
      return {
        state: 'processing',
        title: 'Payment Processing',
        description: 'Your payment is still processing. Please check back shortly.',
      };
    case 'requires_payment_method':
    case 'requires_action':
    case 'canceled':
      return {
        state: 'failed',
        title: 'Payment Not Completed',
        description: 'We could not confirm your payment. Please try again.',
      };
    default:
      return {
        state: 'processing',
        title: 'Checking Payment Status',
        description: 'We are verifying your payment details.',
      };
  }
}

export default function BookingSuccess() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [intentData, setIntentData] = useState(null);
  const [status, setStatus] = useState('processing');
  const [errorMessage, setErrorMessage] = useState('');

  const clientSecret = searchParams.get('payment_intent_client_secret') || '';
  const redirectStatus = searchParams.get('redirect_status') || '';

  useEffect(() => {
    let isMounted = true;

    const resolvePayment = async () => {
      setLoading(true);
      setErrorMessage('');

      if (!stripePromise || !clientSecret) {
        const fallback = redirectStatus || 'processing';
        if (isMounted) {
          setStatus(fallback);
          setLoading(false);
        }
        return;
      }

      try {
        const stripe = await stripePromise;
        if (!stripe) {
          throw new Error('Stripe could not be initialized.');
        }

        const { paymentIntent, error } = await stripe.retrievePaymentIntent(clientSecret);

        if (error) {
          throw new Error(error.message || 'Unable to verify payment status.');
        }

        const resolvedStatus = paymentIntent?.status || redirectStatus || 'processing';

        if (isMounted) {
          setIntentData(paymentIntent || null);
          setStatus(resolvedStatus);
        }
      } catch (err) {
        if (isMounted) {
          setStatus('failed');
          setErrorMessage(err?.message || 'Unable to verify payment status.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    resolvePayment();

    return () => {
      isMounted = false;
    };
  }, [clientSecret, redirectStatus]);

  const statusMeta = useMemo(() => getStatusMeta(status), [status]);

  return (
    <div className="booking-success-page">
      <section className="booking-success-card">
        <div className={`booking-success-badge ${statusMeta.state}`}>
          {statusMeta.state === 'success' ? 'Paid' : statusMeta.state === 'failed' ? 'Failed' : 'Pending'}
        </div>

        <h1>{loading ? 'Verifying Payment...' : statusMeta.title}</h1>
        <p className="booking-success-subtitle">
          {loading ? 'Please wait while we confirm your payment with Stripe.' : statusMeta.description}
        </p>

        {errorMessage && <p className="booking-success-error">{errorMessage}</p>}

        {intentData && !loading && (
          <div className="booking-success-details">
            <p>
              <span>Payment Intent</span>
              <strong>{intentData.id}</strong>
            </p>
            <p>
              <span>Amount</span>
              <strong>{formatMoney(intentData.amount, intentData.currency)}</strong>
            </p>
            <p>
              <span>Status</span>
              <strong>{intentData.status}</strong>
            </p>
          </div>
        )}

        <div className="booking-success-actions">
          <Link to="/" className="booking-success-btn primary">Go to Home</Link>
          <Link to="/movies" className="booking-success-btn secondary">Browse Movies</Link>
        </div>
      </section>
    </div>
  );
}
