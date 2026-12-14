import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import Rating from "@mui/material/Rating";
import "./css/OwnerPage.css";
import { API_BASE_URL } from "./api.js";

function OwnerPage() {
  const [menuItems, setMenuItems] = useState([]);
  const [selections, setSelections] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [replyDrafts, setReplyDrafts] = useState({});
  const [replyingId, setReplyingId] = useState(null);
  const [status, setStatus] = useState({ message: "", type: "" });
  const [savingId, setSavingId] = useState(null);
  const navigate = useNavigate();

  const handleAuthFailure = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    navigate("/login", { replace: true });
  }, [navigate]);

  const loadSelections = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      handleAuthFailure();
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/selections`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401 || res.status === 403) {
        handleAuthFailure();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || "Failed to load orders");
      }
      setSelections(Array.isArray(data) ? data : []);
    } catch (err) {
      setStatus({ message: `Selections error: ${err.message}`, type: "error" });
    }
  }, [handleAuthFailure]);

  const loadReviews = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      handleAuthFailure();
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/reviews`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401 || res.status === 403) {
        handleAuthFailure();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || "Failed to load reviews");
      }

      const list = Array.isArray(data) ? data : [];
      setReviews(list);

      // Pre-fill drafts if editing an existing owner reply
      setReplyDrafts((prev) => {
        const next = { ...prev };
        for (const rev of list) {
          if (next[rev.id] === undefined) {
            next[rev.id] = rev.ownerReply || "";
          }
        }
        return next;
      });
    } catch (err) {
      setStatus({ message: `Reviews error: ${err.message}`, type: "error" });
    }
  }, [handleAuthFailure]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/menu`)
      .then((res) => res.json())
      .then((data) =>
        setMenuItems(
          Array.isArray(data)
            ? data.map((item) => ({ ...item, soldOut: Boolean(item.soldOut) }))
            : []
        )
      )
      .catch((err) =>
        setStatus({ message: `Menu error: ${err.message}`, type: "error" })
      );

    loadSelections();
    loadReviews();
  }, [loadSelections, loadReviews]);

  function handleReplyDraftChange(reviewId, text) {
    setReplyDrafts((prev) => ({
      ...prev,
      [reviewId]: text,
    }));
  }

  async function handleReplySubmit(e, reviewId) {
    e.preventDefault();
    const token = localStorage.getItem("token");
    if (!token) {
      handleAuthFailure();
      return;
    }

    const trimmedReply = (replyDrafts[reviewId] || "").trim();
    if (!trimmedReply) {
      setStatus({
        message: "Please write a reply before posting.",
        type: "error",
      });
      return;
    }

    setReplyingId(reviewId);
    setStatus({ message: "", type: "" });

    try {
      const res = await fetch(`${API_BASE_URL}/api/reviews/${reviewId}/reply`, {
        method: "PUT", // or "POST" / "PATCH" depending on your backend
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ownerReply: trimmedReply }),
      });

      if (res.status === 401 || res.status === 403) {
        handleAuthFailure();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || "Failed to save reply");
      }

      setReviews((prev) =>
        prev.map((rev) =>
          rev.id === reviewId
            ? {
                ...rev,
                ownerReply: data.ownerReply ?? trimmedReply,
                repliedAt: data.repliedAt ?? new Date().toLocaleString(),
              }
            : rev
        )
      );

      setStatus({ message: "Owner reply saved.", type: "success" });
    } catch (err) {
      setStatus({ message: `Reply error: ${err.message}`, type: "error" });
    } finally {
      setReplyingId(null);
    }
  }

  function handlePriceChange(id, newPrice) {
    setMenuItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, basePrice: newPrice } : item
      )
    );
  }

  function handleSoldOutToggle(id) {
    setMenuItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, soldOut: !item.soldOut } : item
      )
    );
  }

  async function handleSave(item) {
    const token = localStorage.getItem("token");
    if (!token) {
      handleAuthFailure();
      return;
    }

    const parsedPrice = Number(item.basePrice);
    if (item.basePrice === "" || Number.isNaN(parsedPrice) || parsedPrice < 0) {
      setStatus({
        message: "Please enter a valid price of ₱0.00 or higher.",
        type: "error",
      });
      return;
    }

    setSavingId(item.id);
    setStatus({ message: "", type: "" });

    try {
      const response = await fetch(`${API_BASE_URL}/api/menu/${item.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: item.name,
          category: item.category,
          basePrice: parsedPrice,
          soldOut: Boolean(item.soldOut),
        }),
      });

      if (response.status === 401 || response.status === 403) {
        handleAuthFailure();
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to update");
      }

      const normalized = { ...data, soldOut: Boolean(data.soldOut) };
      setMenuItems((prev) =>
        prev.map((entry) => (entry.id === item.id ? normalized : entry))
      );
      setStatus({
        message: `Updated "${normalized.name}" — ₱${Number(
          normalized.basePrice
        ).toFixed(2)} (${normalized.soldOut ? "Sold Out" : "Available"})`,
        type: "success",
      });
    } catch (err) {
      setStatus({ message: `Error: ${err.message}`, type: "error" });
    } finally {
      setSavingId(null);
    }
  }

  async function handleClearSelections() {
    const token = localStorage.getItem("token");
    if (!token) {
      handleAuthFailure();
      return;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/selections`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.status === 401 || response.status === 403) {
        handleAuthFailure();
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Failed to clear selections"
        );
      }
      setSelections([]);
      setStatus({ message: "All order transactions cleared.", type: "success" });
    } catch (err) {
      setStatus({ message: `Error: ${err.message}`, type: "error" });
    }
  }

  const completedOrders = selections.filter((s) => s.completed).length;
  const soldOutCount = menuItems.filter((item) => item.soldOut).length;

  return (
    <div className="owner-dashboard">
      <header className="owner-header">
        <div>
          <h2>Owner & Manager Portal</h2>
          <p className="owner-subtitle">
            Manage menu pricing, availability, and live store transactions
          </p>
        </div>

        <Link to="/staff" className="btn-staff-link">
          Open Staff Kitchen View →
        </Link>
      </header>

      {status.message && (
        <div
          className={`owner-toast ${
            status.type === "error" ? "toast-error" : "toast-success"
          }`}
          role="status"
        >
          <span>{status.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setStatus({ message: "", type: "" })}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      )}

      <section className="metrics-grid">
        <div className="metric-card">
          <span className="metric-label">Menu Items</span>
          <span className="metric-value">{menuItems.length}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Sold Out</span>
          <span className="metric-value">{soldOutCount}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Total Orders</span>
          <span className="metric-value">{selections.length}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Completed Orders</span>
          <span className="metric-value">{completedOrders}</span>
        </div>
      </section>

      <section className="owner-card">
        <div className="card-header">
          <div>
            <h3>Menu Pricing & Availability</h3>
            <p className="card-desc">
              Adjust base prices or mark items sold out, then save changes.
            </p>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="menu-table">
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Category</th>
                <th>Base Price</th>
                <th>Availability</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {menuItems.length === 0 ? (
                <tr>
                  <td colSpan="5" className="empty-table-cell">
                    No menu items found.
                  </td>
                </tr>
              ) : (
                menuItems.map((item) => (
                  <tr
                    key={item.id}
                    className={item.soldOut ? "row-sold-out" : ""}
                  >
                    <td className="item-name-cell">{item.name}</td>
                    <td>
                      <span className="category-pill">
                        {item.category || "Uncategorized"}
                      </span>
                    </td>
                    <td>
                      <div className="price-input-group">
                        <span className="currency-prefix">₱</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="price-input"
                          value={item.basePrice}
                          onChange={(e) =>
                            handlePriceChange(item.id, e.target.value)
                          }
                        />
                      </div>
                    </td>
                    <td>
                      <label className="sold-out-toggle">
                        <input
                          type="checkbox"
                          checked={Boolean(item.soldOut)}
                          onChange={() => handleSoldOutToggle(item.id)}
                        />
                        <span>{item.soldOut ? "Sold Out" : "Available"}</span>
                      </label>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn-save"
                        disabled={savingId === item.id}
                        onClick={() => handleSave(item)}
                      >
                        {savingId === item.id ? "Saving..." : "Save Changes"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="owner-card">
        <div className="card-header card-header-flex">
          <div>
            <h3>Orders & Transactions</h3>
            <p className="card-desc">
              Currently tracking {selections.length} order record(s) in the
              system.
            </p>
          </div>

          <div className="transaction-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={loadSelections}
            >
              ↻ Refresh Orders
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={handleClearSelections}
              disabled={selections.length === 0}
            >
              Clear All Orders
            </button>
          </div>
        </div>
      </section>

      <section className="owner-card">
        <div className="card-header card-header-flex">
          <div>
            <h3>Customer Reviews</h3>
            <p className="card-desc">
              View customer ratings and post official responses.
            </p>
          </div>

          <button
            type="button"
            className="btn-secondary"
            onClick={loadReviews}
          >
            ↻ Refresh Reviews
          </button>
        </div>

        {reviews.length === 0 ? (
          <p className="empty-table-cell">No reviews submitted yet.</p>
        ) : (
          <div className="reviews-list">
            {reviews.map((review) => (
              <div key={review.id} className="review-item">
                <div className="review-meta">
                  <Rating
                    value={Number(review.rating) || 0}
                    precision={0.5}
                    readOnly
                    size="small"
                  />
                  <span>{review.createdAt || ""}</span>
                </div>

                {review.comment && (
                  <p className="review-comment">{review.comment}</p>
                )}

                {review.ownerReply && (
                  <p className="owner-reply-display">
                    <strong>Owner Response:</strong> {review.ownerReply}
                  </p>
                )}

                <form
                  className="reply-form"
                  onSubmit={(e) => handleReplySubmit(e, review.id)}
                >
                  <input
                    type="text"
                    className="reply-input"
                    placeholder="Write a response to this review..."
                    value={replyDrafts[review.id] ?? ""}
                    onChange={(e) =>
                      handleReplyDraftChange(review.id, e.target.value)
                    }
                  />
                  <button
                    type="submit"
                    className="btn-save"
                    disabled={replyingId === review.id}
                  >
                    {replyingId === review.id
                      ? "Posting..."
                      : review.ownerReply
                      ? "Update Reply"
                      : "Post Reply"}
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default OwnerPage;
