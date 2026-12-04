import { useState } from "react";
import { useCart } from "./AddToCartSystem.jsx";
import { API_BASE_URL } from "./api.js";
import "./css/Modal.css";
import "./css/CartDrawer.css";

function CartDrawer({ isOpen, onClose }) {
  const { items, subtotal, updateQuantity, removeFromCart, clearCart } = useCart();
  const [customerName, setCustomerName] = useState("");
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [feedback, setFeedback] = useState("");

  if (!isOpen) return null;

  async function handleCheckout(e) {
    e.preventDefault();
    if (items.length === 0) return;

    setIsCheckingOut(true);
    setFeedback("");

    try {
      for (const entry of items) {
        const payload = {
          itemId: entry.itemId,
          itemName: entry.itemName,
          category: entry.category,
          selections: entry.selections,
          unitPrice: entry.unitPrice,
          quantity: entry.quantity,
          totalPrice: entry.totalPrice,
          notes: entry.notes,
          ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
        };

        const response = await fetch(`${API_BASE_URL}/api/selections`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          throw new Error(`Failed to submit "${entry.itemName}"`);
        }

        // Remove each item as it succeeds so a later failure won't duplicate orders
        removeFromCart(entry.cartItemId);
      }

      clearCart();
      setCustomerName("");
      setFeedback("Order sent to the counter!");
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

            <div className="cart-footer">
              <div className="cart-subtotal-row">
                <span>Subtotal</span>
                <strong>₱{subtotal}</strong>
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