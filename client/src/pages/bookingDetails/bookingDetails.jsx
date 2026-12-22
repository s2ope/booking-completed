import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/axios.js";
import Navbar from "../../components/navbar/Navbar";
import Header from "../../components/header/Header";
import { AuthContext } from "../../context/AuthContext";
import { showToast } from "../../helpers/ToastHelper";
import HomePayment from "../homePayment/homePayment";
import { trackClarityEvent } from "../../utils/clarity";

const BookingDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useContext(AuthContext);
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [canceling, setCanceling] = useState(false);
  const [paymentConfirming, setPaymentConfirming] = useState(false);
  const handledPaymentSessionRef = useRef("");
  const reportedBookingViewRef = useRef("");
  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );
  const isPaymentSuccess = location.pathname.endsWith("/payment-success");
  const stripeSessionId = searchParams.get("session_id");

  useEffect(() => {
    if (!user) {
      navigate("/login", { state: { from: `/my-bookings/${id}` } });
      return;
    }

    if (isPaymentSuccess && stripeSessionId) return;

    const fetchBookingDetails = async () => {
      try {
        const response = await api.get(`/bookings/${id}`);
        setBooking(response.data);
      } catch (err) {
        setError(err.response?.data?.message || "Failed to fetch booking");
      } finally {
        setLoading(false);
      }
    };

    fetchBookingDetails();
  }, [id, isPaymentSuccess, navigate, stripeSessionId, user]);

  useEffect(() => {
    if (!user || searchParams.get("payment") !== "cancelled") return;

    trackClarityEvent("payment_cancelled", {
      clarity_payment_context: "booking",
      clarity_booking_id_present: Boolean(id),
    });
    showToast("Payment was cancelled. Your booking is still pending.", "warning");
    navigate(`/my-bookings/${id}`, { replace: true });
  }, [id, navigate, searchParams, user]);

  useEffect(() => {
    if (!user || !isPaymentSuccess) return;

    if (!stripeSessionId) {
      trackClarityEvent("payment_confirm_error", {
        clarity_payment_context: "booking",
        clarity_error_status: "missing_session_id",
      });
      setError("Stripe checkout session was not provided.");
      setLoading(false);
      return;
    }

    if (handledPaymentSessionRef.current === stripeSessionId) return;
    handledPaymentSessionRef.current = stripeSessionId;

    const confirmPayment = async () => {
      setPaymentConfirming(true);
      trackClarityEvent("payment_confirm_started", {
        clarity_payment_context: "booking",
        clarity_booking_id_present: Boolean(id),
      });
      try {
        const response = await api.post(`/checkout/bookings/${id}/confirm`, {
          sessionId: stripeSessionId,
        });

        setBooking(response.data);
        setError(null);
        trackClarityEvent(
          "payment_confirm_success",
          {
            clarity_payment_context: "booking",
            clarity_booking_status: response.data?.status || "unknown",
            clarity_payment_status: response.data?.paymentStatus || "unknown",
            clarity_email_sent: response.data?.emailSent !== false,
          },
          "payment success",
        );
        if (response.data?.emailSent === false) {
          const emailError = response.data?.emailError
            ? ` ${response.data.emailError}`
            : "";
          showToast(
            `Payment successful and booking confirmed, but the email could not be sent.${emailError}`,
            "warning"
          );
        } else {
          showToast(
            response.data?.emailAlreadySent
              ? "Payment successful. Confirmation email was already sent."
              : "Payment successful. Booking confirmed and email sent.",
            "success"
          );
        }
        navigate(`/my-bookings/${id}`, { replace: true });
      } catch (err) {
        trackClarityEvent("payment_confirm_error", {
          clarity_payment_context: "booking",
          clarity_error_status: err.response?.status || err.code || "unknown",
        });
        const message =
          err.response?.data?.message ||
          (err.code === "ECONNABORTED"
            ? "Payment confirmation is taking too long. Please refresh this booking in a moment."
            : "") ||
          "Payment could not be confirmed. Please contact support.";

        if (err.response?.status === 502) {
          try {
            const bookingResponse = await api.get(`/bookings/${id}`);
            setBooking(bookingResponse.data);
            setError(null);
            trackClarityEvent("payment_confirm_fallback_loaded", {
              clarity_payment_context: "booking",
              clarity_booking_status: bookingResponse.data?.status || "unknown",
              clarity_payment_status:
                bookingResponse.data?.paymentStatus || "unknown",
            });
            showToast(message, "warning");
            navigate(`/my-bookings/${id}`, { replace: true });
          } catch {
            setError(message);
            showToast(message, "error");
          }
        } else {
          setError(message);
          showToast(message, "error");
        }
      } finally {
        setPaymentConfirming(false);
        setLoading(false);
      }
    };

    confirmPayment();
  }, [id, isPaymentSuccess, navigate, stripeSessionId, user]);

  useEffect(() => {
    if (!booking?._id || reportedBookingViewRef.current === booking._id) return;

    reportedBookingViewRef.current = booking._id;
    trackClarityEvent("booking_details_viewed", {
      clarity_booking_id_present: true,
      clarity_booking_status: booking.status || "unknown",
      clarity_payment_status: booking.paymentStatus || "unknown",
      clarity_room_count: booking.rooms?.length || 0,
      clarity_total_price: booking.totalPrice || "unknown",
    });
  }, [booking]);

  const handleCancel = async () => {
    setCanceling(true);
    trackClarityEvent("booking_cancel_submitted", {
      clarity_cancel_source: "booking_details",
      clarity_booking_id_present: Boolean(id),
      clarity_booking_status: booking?.status || "unknown",
    });
    try {
      const response = await api.patch(`/bookings/${id}/cancel`);
      setBooking(response.data);
      trackClarityEvent(
        "booking_cancel_success",
        {
          clarity_cancel_source: "booking_details",
          clarity_booking_status: response.data?.status || "unknown",
        },
        "booking cancellation",
      );
      showToast("Booking canceled successfully!", "success");
    } catch (err) {
      trackClarityEvent("booking_cancel_error", {
        clarity_cancel_source: "booking_details",
        clarity_error_status: err.response?.status || "unknown",
      });
      showToast(
        err.response?.data?.message || "Failed to cancel booking",
        "error"
      );
    } finally {
      setCanceling(false);
    }
  };

  const statusClass = (status) => {
    switch (status) {
      case "confirmed":
        return "bg-green-50 text-green-700";
      case "pending":
        return "bg-yellow-50 text-yellow-700";
      case "canceled":
        return "bg-red-50 text-red-700";
      case "completed":
        return "bg-blue-50 text-blue-700";
      default:
        return "bg-gray-50 text-gray-700";
    }
  };

  if (loading) {
    return (
      <div>
        <Navbar />
        <Header type="list" />
        <div className="flex justify-center items-center h-64">
          <div className="text-gray-600">
            {paymentConfirming ? "Confirming payment..." : "Loading booking..."}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <Navbar />
        <Header type="list" />
        <div className="max-w-3xl mx-auto mt-8 bg-red-50 text-red-600 p-4 rounded-md text-center">
          {error}
        </div>
      </div>
    );
  }

  if (!booking) return null;

  return (
    <div>
      <Navbar />
      <Header type="list" />
      <div className="max-w-4xl mx-auto p-4">
        <button
          onClick={() => navigate("/my-bookings")}
          data-clarity-event="back_to_bookings_click"
          data-clarity-label="Back to my bookings"
          className="mb-4 text-blue-600 hover:underline"
        >
          Back to My Bookings
        </button>

        <div className="bg-white rounded-lg shadow p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl font-semibold text-gray-800">
                {booking.hotel?.name || "Booking Details"}
              </h2>
              <p className="text-gray-500 mt-1">
                Booking #{booking._id?.slice(-8)}
              </p>
            </div>
            <span
              className={`inline-flex w-fit rounded px-3 py-1 text-sm font-semibold capitalize ${statusClass(
                booking.status
              )}`}
            >
              {booking.status}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Check-in
              </label>
              <span className="text-gray-800">
                {format(new Date(booking.startDate), "PP")}
              </span>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Check-out
              </label>
              <span className="text-gray-800">
                {format(new Date(booking.endDate), "PP")}
              </span>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Hotel
              </label>
              <span className="text-gray-800">
                {booking.hotel?.name || "N/A"}
              </span>
              {(booking.hotel?.address || booking.hotel?.city) && (
                <p className="mt-1 text-sm text-gray-500">
                  {[booking.hotel?.address, booking.hotel?.city]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Total Price
              </label>
              <span className="text-gray-800">${booking.totalPrice}</span>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Email
              </label>
              <span className="text-gray-800">
                {booking.user?.email || user?.email || "N/A"}
              </span>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1">
                Payment
              </label>
              <span
                className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold capitalize ${
                  booking.paymentStatus === "paid"
                    ? "bg-green-50 text-green-700"
                    : "bg-yellow-50 text-yellow-700"
                }`}
              >
                {booking.paymentStatus || "unpaid"}
              </span>
            </div>
          </div>

          <div className="border-t border-gray-200 pt-6">
            <h3 className="text-lg font-semibold mb-4">Rooms</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {booking.rooms?.length ? (
                booking.rooms.map((room) => (
                  <div key={room._id || room.roomId} className="rounded-md border p-4">
                    <div className="font-medium">
                      {room.title || "Room details unavailable"}
                    </div>
                    <div className="text-sm text-gray-600 mt-1">
                      Room {room.number || "N/A"}
                    </div>
                    {room.maxPeople && (
                      <div className="text-sm text-gray-600">
                        Max people: {room.maxPeople}
                      </div>
                    )}
                    {room.price && (
                      <div className="text-sm text-gray-800 mt-2">
                        ${room.price} per night
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="rounded-md border p-4 text-gray-600">
                  Room details unavailable for this booking.
                </div>
              )}
            </div>
          </div>

          {booking.specialRequests && (
            <div
              className="border-t border-gray-200 pt-6 mt-6"
              data-clarity-mask="true"
            >
              <h3 className="text-lg font-semibold mb-2">Special Requests</h3>
              <p className="text-gray-700">{booking.specialRequests}</p>
            </div>
          )}

          {["pending", "confirmed"].includes(booking.status) &&
            (booking.paymentStatus || "unpaid") === "unpaid" && (
              <div className="border-t border-gray-200 pt-6 mt-6">
                <HomePayment booking={booking} embedded />
              </div>
            )}

          {["pending", "confirmed"].includes(booking.status) && (
            <div className="border-t border-gray-200 pt-6 mt-6">
              <button
                onClick={handleCancel}
                disabled={canceling}
                data-clarity-event="booking_cancel_click"
                data-clarity-label="Cancel booking"
                data-clarity-upgrade="booking cancellation"
                className="bg-red-500 disabled:bg-gray-400 disabled:cursor-not-allowed hover:bg-red-600 text-white px-4 py-2 rounded"
              >
                {canceling ? "Canceling..." : "Cancel Booking"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default BookingDetails;
