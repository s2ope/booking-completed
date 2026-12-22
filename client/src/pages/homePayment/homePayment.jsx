import { useState } from "react";
import { api } from "../../api/axios.js";
import { trackClarityEvent } from "../../utils/clarity";

const formatPrice = (value) => `$${Number(value || 0).toFixed(2)}`;

export default function HomePayment({
  booking,
  embedded = false,
  compact = false,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isBookingPayment = Boolean(booking?._id);
  const hotelName = booking?.hotel?.name || "your booking";
  const amount = isBookingPayment ? booking.totalPrice : 25;

  const handleCheckout = async () => {
    try {
      setLoading(true);
      setError("");
      trackClarityEvent(
        "payment_checkout_started",
        {
          clarity_payment_context: isBookingPayment ? "booking" : "premium_plan",
          clarity_booking_id_present: isBookingPayment,
          clarity_amount: amount,
        },
        "payment intent",
      );

      const response = isBookingPayment
        ? await api.post(`/checkout/bookings/${booking._id}/session`)
        : await api.post("/checkout/create-checkout-session", {
            productName: "Premium Plan",
            amount: 25,
            quantity: 1,
          });

      const data = response.data || {};
      if (!data.url) {
        throw new Error("Checkout URL was not returned from the server.");
      }

      trackClarityEvent(
        "payment_checkout_redirect",
        {
          clarity_payment_context: isBookingPayment ? "booking" : "premium_plan",
          clarity_booking_id_present: isBookingPayment,
          clarity_amount: amount,
        },
        "payment intent",
      );
      window.location.href = data.url;
    } catch (err) {
      trackClarityEvent("payment_checkout_error", {
        clarity_payment_context: isBookingPayment ? "booking" : "premium_plan",
        clarity_error_status: err.response?.status || "unknown",
      });
      setError(
        err.response?.data?.message ||
          err.message ||
          "Payment could not be started."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section style={embedded ? styles.embeddedPage : styles.page}>
      <div
        style={
          compact
            ? styles.compactPanel
            : embedded
              ? styles.embeddedPanel
              : styles.card
        }
      >
        {!compact && (
          <>
            <h1 style={embedded ? styles.embeddedTitle : styles.title}>
              {isBookingPayment ? "Complete Payment" : "Premium Plan"}
            </h1>
            <p style={styles.description}>
              {isBookingPayment
                ? `Pay securely with Stripe to confirm ${hotelName}.`
                : "Complete your payment securely with Stripe Checkout."}
            </p>
          </>
        )}

        {!compact && (
          <div style={embedded ? styles.embeddedPrice : styles.price}>
            {formatPrice(amount)}
          </div>
        )}

        <button
          type="button"
          onClick={handleCheckout}
          disabled={loading}
          data-clarity-event="payment_checkout_click"
          data-clarity-label={
            isBookingPayment ? "Booking payment checkout" : "Premium checkout"
          }
          data-clarity-upgrade="payment intent"
          style={{
            ...(compact ? styles.compactButton : styles.button),
            opacity: loading ? 0.7 : 1,
            cursor: loading ? "not-allowed" : "pointer",
          }}
        >
          {loading
            ? "Opening checkout..."
            : compact
              ? `Pay ${formatPrice(amount)}`
              : `Pay ${formatPrice(amount)} with Stripe`}
        </button>

        {error && <p style={styles.error}>{error}</p>}
      </div>
    </section>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    background: "#f6f7f9",
    fontFamily: "Arial, sans-serif",
  },
  embeddedPage: {
    fontFamily: "Arial, sans-serif",
  },
  card: {
    width: "100%",
    maxWidth: "420px",
    padding: "32px",
    borderRadius: "8px",
    background: "#ffffff",
    boxShadow: "0 12px 30px rgba(0, 0, 0, 0.08)",
    textAlign: "center",
  },
  embeddedPanel: {
    width: "100%",
    maxWidth: "420px",
  },
  compactPanel: {
    width: "100%",
    minWidth: "140px",
  },
  title: {
    margin: "0 0 12px",
    fontSize: "28px",
    color: "#111827",
  },
  embeddedTitle: {
    margin: "0 0 8px",
    fontSize: "20px",
    fontWeight: "700",
    color: "#111827",
  },
  description: {
    margin: "0 0 24px",
    color: "#4b5563",
    lineHeight: 1.5,
  },
  price: {
    marginBottom: "24px",
    fontSize: "36px",
    fontWeight: "700",
    color: "#111827",
  },
  embeddedPrice: {
    marginBottom: "18px",
    fontSize: "28px",
    fontWeight: "700",
    color: "#111827",
  },
  button: {
    width: "100%",
    padding: "14px 18px",
    border: "none",
    borderRadius: "6px",
    background: "#635bff",
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: "600",
  },
  compactButton: {
    padding: "10px 16px",
    border: "none",
    borderRadius: "6px",
    background: "#635bff",
    color: "#ffffff",
    fontSize: "14px",
    fontWeight: "600",
  },
  error: {
    marginTop: "16px",
    color: "#dc2626",
    fontSize: "14px",
  },
};
