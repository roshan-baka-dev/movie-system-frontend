import { v4 as uuidv4 } from 'uuid';

const CHECKOUT_INIT_PATH = '/checkout/init';

/**
 * @typedef {Object} CheckoutPaymentItem
 * @property {number} seatId
 * @property {"PENDING"|"SUCCEEDED"|"FAILED"|"CANCELED"|"CANCELLED"|string} status
 * @property {number} paymentId
 * @property {string} providerPaymentIntentId
 * @property {number} amountCents
 * @property {string} currency
 */

/**
 * @typedef {Object} CheckoutInitData
 * @property {string} clientSecret
 * @property {string|null} expiresAt
 * @property {number|null} paymentId
 * @property {string} providerPaymentIntentId
 * @property {number[]} lockedSeats
 * @property {CheckoutPaymentItem[]} payments
 * @property {number[]} paymentIds
 */

function getResponsePayload(responseData) {
  if (!responseData || typeof responseData !== 'object') return {};

  if (responseData.data && typeof responseData.data === 'object') {
    return responseData.data;
  }

  return responseData;
}

function toPositiveInteger(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function toIntegerArray(values) {
  if (!Array.isArray(values)) return [];
  return values
    .map((value) => toPositiveInteger(value))
    .filter((value) => value != null);
}

function normalizePaymentItems(values) {
  if (!Array.isArray(values)) return [];

  return values.map((item) => ({
    seatId: toPositiveInteger(item?.seatId) || 0,
    status: String(item?.status || '').toUpperCase(),
    paymentId: toPositiveInteger(item?.paymentId) || 0,
    providerPaymentIntentId: String(item?.providerPaymentIntentId || ''),
    amountCents: Number(item?.amountCents) || 0,
    currency: String(item?.currency || '').toUpperCase(),
  }));
}

export function createBookingSessionKey() {
  if (globalThis?.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return uuidv4();
}

export function buildBookingAttemptSignature(showtimeId, seatIds) {
  const normalizedSeatIds = toIntegerArray(seatIds).sort((a, b) => a - b);
  return `${showtimeId}|${normalizedSeatIds.join(',')}`;
}

/**
 * @param {unknown} responseData
 * @returns {CheckoutInitData}
 */
export function parseCheckoutInitResponse(responseData) {
  const root =
    responseData && typeof responseData === 'object' ? responseData : {};
  const payload = getResponsePayload(root);

  const paymentIdCandidates = [
    payload?.paymentId,
    payload?.payment_id,
    payload?.id,
    payload?.payment?.paymentId,
    payload?.payment?.id,
    root?.paymentId,
    root?.payment_id,
    root?.id,
  ];

  const paymentId =
    paymentIdCandidates
      .map((candidate) => toPositiveInteger(candidate))
      .find((candidate) => candidate != null) || null;

  const paymentIdsFromPayload = toIntegerArray(payload?.paymentIds);
  const paymentItems = normalizePaymentItems(payload?.payments);

  return {
    clientSecret: String(payload?.clientSecret || root?.clientSecret || ''),
    expiresAt: payload?.expiresAt || root?.expiresAt || null,
    paymentId,
    providerPaymentIntentId: String(
      payload?.providerPaymentIntentId ||
        payload?.paymentIntentId ||
        root?.providerPaymentIntentId ||
        root?.paymentIntentId ||
        '',
    ),
    lockedSeats: toIntegerArray(payload?.lockedSeats || root?.lockedSeats),
    payments: paymentItems,
    paymentIds:
      paymentIdsFromPayload.length > 0
        ? paymentIdsFromPayload
        : paymentItems
            .map((item) => toPositiveInteger(item.paymentId))
            .filter((item) => item != null),
  };
}

export function getApiErrorMeta(error) {
  const data = error?.response?.data || {};

  return {
    status: Number(error?.response?.status) || 0,
    code: String(data?.code || data?.errorCode || '').trim(),
    message:
      String(data?.error || data?.message || '').trim() ||
      'Something went wrong while processing your request.',
  };
}

export function isIdempotencyKeyReusedError(error) {
  const meta = getApiErrorMeta(error);
  return meta.code === 'IDEMPOTENCY_KEY_REUSED';
}

export async function initCheckoutWithRetry({
  apiClient,
  showtimeId,
  seatIds,
  idempotencyKey,
  createNewIdempotencyKey,
  onIdempotencyReused,
}) {
  let activeKey = idempotencyKey;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await apiClient.post(CHECKOUT_INIT_PATH, {
        showtimeId,
        seatIds,
        idempotencyKey: activeKey,
      });

      return {
        response,
        data: parseCheckoutInitResponse(response?.data),
        idempotencyKey: activeKey,
      };
    } catch (error) {
      if (attempt === 0 && isIdempotencyKeyReusedError(error)) {
        activeKey = createNewIdempotencyKey();
        if (typeof onIdempotencyReused === 'function') {
          onIdempotencyReused(activeKey);
        }
        continue;
      }

      throw error;
    }
  }

  throw new Error('Checkout could not be initialized.');
}

export function isFinalPaymentStatus(status) {
  const normalized = String(status || '').toUpperCase();
  return (
    normalized === 'SUCCEEDED' ||
    normalized === 'FAILED' ||
    normalized === 'CANCELED' ||
    normalized === 'CANCELLED'
  );
}
