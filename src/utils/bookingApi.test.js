import { describe, expect, it, vi } from 'vitest';
import { initCheckoutWithRetry, parseCheckoutInitResponse } from './bookingApi';

describe('parseCheckoutInitResponse', () => {
  it('parses nested checkout data with new backend shape', () => {
    const response = {
      status: 'success',
      data: {
        clientSecret: 'cs_test_123',
        expiresAt: '2026-04-01T18:00:00.000Z',
        paymentId: 42,
        providerPaymentIntentId: 'pi_abc',
        lockedSeats: [11, 12],
        paymentIds: [42, 43],
        payments: [
          {
            seatId: 11,
            status: 'PENDING',
            paymentId: 42,
            providerPaymentIntentId: 'pi_abc',
            amountCents: 22000,
            currency: 'INR',
          },
        ],
      },
    };

    const parsed = parseCheckoutInitResponse(response);

    expect(parsed.clientSecret).toBe('cs_test_123');
    expect(parsed.paymentId).toBe(42);
    expect(parsed.providerPaymentIntentId).toBe('pi_abc');
    expect(parsed.lockedSeats).toEqual([11, 12]);
    expect(parsed.paymentIds).toEqual([42, 43]);
    expect(parsed.payments).toHaveLength(1);
    expect(parsed.payments[0].status).toBe('PENDING');
  });
});

describe('initCheckoutWithRetry', () => {
  it('retries once with a new key on IDEMPOTENCY_KEY_REUSED', async () => {
    const apiClient = {
      post: vi
        .fn()
        .mockRejectedValueOnce({
          response: {
            status: 409,
            data: {
              code: 'IDEMPOTENCY_KEY_REUSED',
              error: 'Idempotency key already used',
            },
          },
        })
        .mockResolvedValueOnce({
          data: {
            status: 'success',
            data: {
              clientSecret: 'cs_retry',
              paymentId: 77,
              paymentIds: [77],
            },
          },
        }),
    };

    const onIdempotencyReused = vi.fn();
    const createNewIdempotencyKey = vi.fn().mockReturnValue('new-key-2');

    const result = await initCheckoutWithRetry({
      apiClient,
      showtimeId: 5,
      seatIds: [10, 11],
      idempotencyKey: 'old-key-1',
      createNewIdempotencyKey,
      onIdempotencyReused,
    });

    expect(apiClient.post).toHaveBeenCalledTimes(2);
    expect(apiClient.post).toHaveBeenNthCalledWith(1, '/checkout/init', {
      showtimeId: 5,
      seatIds: [10, 11],
      idempotencyKey: 'old-key-1',
    });
    expect(apiClient.post).toHaveBeenNthCalledWith(2, '/checkout/init', {
      showtimeId: 5,
      seatIds: [10, 11],
      idempotencyKey: 'new-key-2',
    });
    expect(createNewIdempotencyKey).toHaveBeenCalledTimes(1);
    expect(onIdempotencyReused).toHaveBeenCalledWith('new-key-2');
    expect(result.idempotencyKey).toBe('new-key-2');
    expect(result.data.clientSecret).toBe('cs_retry');
  });
});
