function toPositiveInteger(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function toCurrencyAmountInRupees(amountCents) {
  const amount = Number(amountCents);
  if (!Number.isFinite(amount)) return NaN;
  return amount / 100;
}

export function normalizeReservationsResponse(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

function normalizeSeatLabel(seat) {
  if (!seat || typeof seat !== 'object') return '';

  const seatNumberRaw = seat.seatNumber;
  if (typeof seatNumberRaw === 'string') {
    const compact = seatNumberRaw.trim().toUpperCase();
    if (/^[A-Z]\d+$/.test(compact)) return compact;
  }

  const row = typeof seat.row === 'string' ? seat.row.trim().toUpperCase() : '';
  if (!row) return '';

  if (
    typeof seatNumberRaw === 'number' ||
    /^\d+$/.test(String(seatNumberRaw || ''))
  ) {
    return `${row}${Number(seatNumberRaw)}`;
  }

  return '';
}

export function toReservationViewModel(item) {
  const reservationId = toPositiveInteger(item?.id || item?.reservationId);
  const reservationIds = Array.isArray(item?.reservationIds)
    ? item.reservationIds
        .map((value) => toPositiveInteger(value))
        .filter((value) => value != null)
    : reservationId
      ? [reservationId]
      : [];

  const seats = Array.isArray(item?.seats)
    ? item.seats.map((seat) => normalizeSeatLabel(seat)).filter(Boolean)
    : [];

  const paymentIds = Array.isArray(item?.payment?.paymentIds)
    ? item.payment.paymentIds
        .map((value) => toPositiveInteger(value))
        .filter((value) => value != null)
    : [];

  const totalInRupees =
    toCurrencyAmountInRupees(item?.payment?.totalAmountCents) ||
    Number(item?.payment?.totalAmount) ||
    Number(item?.totalAmount) ||
    NaN;

  return {
    id: reservationId || Math.random().toString(36).slice(2),
    reservationId,
    reservationIds,
    status: String(item?.status || 'CONFIRMED').toUpperCase(),
    reservedAt: item?.reservedAt || item?.createdAt || null,
    cancelledAt: item?.cancelledAt || null,
    showtimeId: toPositiveInteger(item?.showtime?.id),
    showtimeTime: item?.showtime?.time || null,
    movieId: toPositiveInteger(item?.showtime?.movie?.id),
    movieTitle: String(
      item?.showtime?.movie?.title || item?.movieTitle || 'Movie',
    ),
    movieGenre: String(item?.showtime?.movie?.genre || ''),
    moviePosterImageUrl: String(item?.showtime?.movie?.posterImageUrl || ''),
    paymentStatus: String(item?.payment?.status || '').toUpperCase(),
    paymentProviderIntentId: String(
      item?.payment?.providerPaymentIntentId || '',
    ),
    paymentCurrency: String(item?.payment?.currency || 'INR').toUpperCase(),
    paymentIds,
    seats,
    totalInRupees,
  };
}

export function parseReservationCancelResponse(responseData) {
  const payload =
    responseData?.data && typeof responseData.data === 'object'
      ? responseData.data
      : responseData;
  const refundPayload =
    payload?.refund && typeof payload.refund === 'object'
      ? payload.refund
      : null;

  return {
    status: String(payload?.status || '').toUpperCase(),
    reservationId: toPositiveInteger(payload?.reservationId),
    seatIds: Array.isArray(payload?.seatIds)
      ? payload.seatIds
          .map((value) => toPositiveInteger(value))
          .filter((value) => value != null)
      : [],
    refund: refundPayload
      ? {
          attempted: Boolean(refundPayload.attempted),
          reason: refundPayload.reason ? String(refundPayload.reason) : null,
          count: Number(refundPayload.count) || 0,
          items: Array.isArray(refundPayload.items)
            ? refundPayload.items.map((item) => ({
                paymentId: toPositiveInteger(item?.paymentId),
                attempted: Boolean(item?.attempted),
                refundId: toPositiveInteger(item?.refundId),
                status: item?.status ? String(item.status).toUpperCase() : null,
                reason: item?.reason ? String(item.reason) : null,
              }))
            : [],
        }
      : null,
  };
}

export function buildSeatsBySlotQuery({ showtimeId, movieId, showtimeTime }) {
  const parsedTime = Date.parse(showtimeTime || '');
  if (!showtimeId || !movieId || Number.isNaN(parsedTime)) return '';

  const date = new Date(parsedTime);
  const dateValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
  const timeValue = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

  const params = new URLSearchParams({
    showtimeId: String(showtimeId),
    movieId: String(movieId),
    date: dateValue,
    time: timeValue,
  });

  return params.toString();
}
