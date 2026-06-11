import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReservationsPage from "./ReservationsPage";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

const reservationItem = {
  id: 101,
  reservationIds: [101],
  status: "CONFIRMED",
  reservedAt: "2026-04-02T12:00:00.000Z",
  cancelledAt: null,
  showtime: {
    id: 11,
    time: null,
    movie: {
      id: 7,
      title: "Test Movie",
      genre: "Drama",
      posterImageUrl: "",
    },
  },
  payment: {
    providerPaymentIntentId: "pi_test_1",
    status: "SUCCEEDED",
    currency: "INR",
    totalAmountCents: 44000,
    paymentIds: [555],
  },
  seats: [
    { id: 1, row: "A", seatNumber: "A6" },
    { id: 2, row: "B", seatNumber: "B6" },
  ],
};

describe("ReservationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders booking-level seats as chips", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        data: [reservationItem],
      },
    });

    render(
      <MemoryRouter>
        <ReservationsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Test Movie")).toBeInTheDocument();
    expect(screen.getByText("A6")).toBeInTheDocument();
    expect(screen.getByText("B6")).toBeInTheDocument();
    expect(screen.getByText("Cancel Reservation")).toBeInTheDocument();
  });

  it("shows refund status block after reservation cancellation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);

    api.get.mockResolvedValueOnce({
      data: {
        data: [reservationItem],
      },
    });

    api.delete.mockResolvedValueOnce({
      data: {
        status: "CANCELLED",
        reservationId: 101,
        seatIds: [1, 2],
        refund: {
          attempted: true,
          items: [
            {
              paymentId: 555,
              attempted: true,
              refundId: null,
              status: "PENDING",
              reason: null,
            },
          ],
        },
      },
    });

    api.get.mockResolvedValueOnce({ data: { data: [] } });

    render(
      <MemoryRouter>
        <ReservationsPage />
      </MemoryRouter>
    );

    const cancelButton = await screen.findByText("Cancel Reservation");
    fireEvent.click(cancelButton);

    await waitFor(() => {
      expect(screen.getByText("Refund Status")).toBeInTheDocument();
    });

    expect(screen.getByText("Payment #555")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
  });
});
