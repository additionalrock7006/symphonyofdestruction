import { useEffect, useState } from "react";
import { useCart } from "./AddToCartSystem.jsx";
import { API_BASE_URL } from "./api.js";
import "./css/Modal.css";
import "./css/CartDrawer.css";

function CartDrawer({ isOpen, onClose }) {
  const { items, subtotal, updateQuantity, removeFromCart, clearCart } = useCart();
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoMessage, setPromoMessage] = useState("");
  const [promoError, setPromoError] = useState(false);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [feedback, setFeedback] = useState("");

  const numericSubtotal = Number(subtotal) || 0;
  const discountAmount = appliedPromo ? Number(appliedPromo.discountAmount) || 0 : 0;
  const finalTotal = Number(Math.max(numericSubtotal - discountAmount, 0).toFixed(2));

  // Clear applied promo if cart items/subtotal change so stale discounts don't linger
  useEffect(() => {
    if (appliedPromo) {
      setAppliedPromo(null);
      setPromoError(false);
      setPromoMessage("Cart updated—please re-apply your promo code.");
    }
  }, [subtotal, items.length]);

  if (!isOpen) return null;

  async function handleApplyPromo() {
    const trimmedCode = promoInput.trim().toUpperCase();
    if (!trimmedCode) {
      setPromoError(true);
      setPromoMessage("Enter a promo code first.");
      return;
    }

    setIsApplyingPromo(true);
    setPromoError(false);
    setPromoMessage("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/promo-codes/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: trimmedCode,
          subtotal: numericSubtotal,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.valid) {
        setAppliedPromo(null);
        setPromoError(true);
        setPromoMessage(data.message || "Invalid promo code.");
        return;
      }

      setPromoInput(data.code);
      setAppliedPromo({
        code: data.code,
        discountAmount: Number(data.discountAmount) || 0,
        finalTotal: Number(data.finalTotal) || numericSubtotal,
      });
      setPromoError(false);
      setPromoMessage(`Applied ${data.code} (-₱${Number(data.discountAmount).toFixed(2)})`);
    } catch (err) {
      setAppliedPromo(null);
      setPromoError(true);
      setPromoMessage("Could not validate promo code.");
    } finally {
      setIsApplyingPromo(false);
    }
  }

  function handleRemovePromo() {
    setAppliedPromo(null);
    setPromoInput("");
    setPromoError(false);
    setPromoMessage("");
  }

  async function handleCheckout(e) {
    e.preventDefault();
    if (items.length === 0) return;

    const trimmedName = customerName.trim();
    const trimmedEmail = customerEmail.trim();
    const activePromoCode = appliedPromo?.code || null;

    setIsCheckingOut(true);
    setFeedback("");

    try {
      const submittedOrders = [];

      for (let i = 0; i < items.length; i += 1) {
        const entry = items[i];
        const payload = {
          itemId: entry.itemId,
          itemName: entry.itemName,
          category: entry.category,
          selections: entry.selections,
          unitPrice: entry.unitPrice,
          quantity: entry.quantity,
          totalPrice: entry.totalPrice,
          notes: entry.notes,
          ...(i === 0 && activePromoCode ? { promoCode: activePromoCode } : {}),
          ...(trimmedName ? { customerName: trimmedName } : {}),
          ...(trimmedEmail ? { customerEmail: trimmedEmail } : {}),
        };

        const response = await fetch(`${API_BASE_URL}/api/selections`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.message || `Failed to submit "${entry.itemName}"`);
        }

        submittedOrders.push(data.order || payload);
        removeFromCart(entry.cartItemId);
      }

      // Send one combined receipt email if the customer provided an email
      if (trimmedEmail && submittedOrders.length > 0) {
        const receiptRes = await fetch(`${API_BASE_URL}/api/orders/receipt`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerName: trimmedName,
            customerEmail: trimmedEmail,
            subtotal: numericSubtotal,
            promoCode: activePromoCode,
            discountAmount,
            finalTotal,
            items: submittedOrders,
          }),
        });

        if (!receiptRes.ok) {
          clearCart();
          setCustomerName("");
          setCustomerEmail("");
          setPromoInput("");
          setAppliedPromo(null);
          setPromoMessage("");
          setFeedback("Order sent to the counter, but receipt email could not be sent.");
          return;
        }
      }

      clearCart();
      setCustomerName("");
      setCustomerEmail("");
      setPromoInput("");
      setAppliedPromo(null);
      setPromoMessage("");
      setFeedback(
        trimmedEmail
          ? `Order sent to the counter and receipt emailed to ${trimmedEmail}!`
          : "Order sent to the counter!"
      );
    } catch (err) {
      setFeedback(`Checkout failed: ${err.message}`);
    } finally {
      setIsCheckingOut(false);
    }
  }

  const isError = feedback.toLowerCase().startsWith("checkout failed");

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Your Cart">
      <div className="modal-box cart-drawer">
        <div className="modal-header">
          <h2 className="modal-title">Your Cart</h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close cart"
          >
            ✕
          </button>
        </div>

        {feedback && (
          <p className={`cart-feedback ${isError ? "is-error" : "is-success"}`}>
            {feedback}
          </p>
        )}

        {items.length === 0 ? (
          <div className="cart-empty">
            <p>Your cart is currently empty.</p>
          </div>
        ) : (
          <form className="cart-form" onSubmit={handleCheckout}>
            <ul className="cart-items-list">
              {items.map((entry) => {
                const optionEntries = Object.entries(entry.selections || {}).filter(
                  ([, val]) => val !== undefined && val !== null && val !== ""
                );

                return (
                  <li key={entry.cartItemId} className="cart-item-card">
                    <div className="cart-item-top">
                      <strong className="cart-item-name">{entry.itemName}</strong>
                      <span className="cart-item-price">₱{entry.totalPrice}</span>
                    </div>

                    {optionEntries.length > 0 && (
                      <div className="cart-item-options">
                        {optionEntries.map(([k, v]) => `${k}: ${v}`).join(" • ")}
                      </div>
                    )}

                    {entry.notes && (
                      <div className="cart-item-notes">Notes: {entry.notes}</div>
                    )}

                    <div className="cart-item-controls">
                      <div className="qty-stepper qty-stepper--compact">
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => updateQuantity(entry.cartItemId, entry.quantity - 1)}
                          aria-label={`Decrease quantity of ${entry.itemName}`}
                        >
                          −
                        </button>
                        <span className="cart-item-qty">{entry.quantity}</span>
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => updateQuantity(entry.cartItemId, entry.quantity + 1)}
                          aria-label={`Increase quantity of ${entry.itemName}`}
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        className="cart-remove-btn"
                        onClick={() => removeFromCart(entry.cartItemId)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <label className="cart-name-label">
              <span>Customer Name (optional)</span>
              <input
                type="text"
                className="modal-text-input"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Your name"
              />
            </label>

            <label className="cart-name-label">
              <span>Email for Receipt (optional)</span>
              <input
                type="email"
                className="modal-text-input"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>

            <div className="cart-promo-section">
              <label className="cart-name-label">
                <span>Promo Code (optional)</span>
                <div className="cart-promo-row">
                  <input
                    type="text"
                    className="modal-text-input"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="e.g. STUDENT10"
                    disabled={Boolean(appliedPromo) || isApplyingPromo}
                  />
                  {appliedPromo ? (
                    <button
                      type="button"
                      className="cart-remove-btn"
                      onClick={handleRemovePromo}
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={handleApplyPromo}
                      disabled={isApplyingPromo}
                    >
                      {isApplyingPromo ? "..." : "Apply"}
                    </button>
                  )}
                </div>
              </label>

              {promoMessage && (
                <p className={`cart-feedback ${promoError ? "is-error" : "is-success"}`}>
                  {promoMessage}
                </p>
              )}
            </div>

            <div className="cart-footer">
              <div className="cart-subtotal-row">
                <span>Subtotal</span>
                <strong>₱{numericSubtotal.toFixed(2)}</strong>
              </div>

              {appliedPromo && discountAmount > 0 && (
                <div className="cart-subtotal-row">
                  <span>Discount ({appliedPromo.code})</span>
                  <strong>−₱{discountAmount.toFixed(2)}</strong>
                </div>
              )}

              <div className="cart-subtotal-row">
                <span>Total</span>
                <strong>₱{finalTotal.toFixed(2)}</strong>
              </div>

              <button
                type="submit"
                className="modal-submit-btn"
                disabled={isCheckingOut}
              >
                {isCheckingOut ? "Sending Order..." : "Place Order"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default CartDrawer;
