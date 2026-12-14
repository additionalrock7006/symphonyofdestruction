require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Resend } = require("resend");
const { requireAuth, requireRole, SECRET } = require("./views/middlewares/auth.js");
const { pool, mapMenuRow, mapOrderRow } = require("./db.js");

const app = express();
const PORT = process.env.PORT || 7001;
const resend = new Resend(process.env.RESEND_API_KEY);

const allowedOrigins = [
  "http://localhost:5173",
  "https://my-first-react-website-alpha.vercel.app",
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(",").map((url) => url.trim().replace(/\/+$/, ""))
    : []),
];

const vercelPreviewRegex =
  /^https:\/\/my-first-react-website(-[a-z0-9-]+)?-rivera-s-creativi-tea-website\.vercel\.app$/i;

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      const normalizedOrigin = origin.replace(/\/+$/, "");
      if (
        allowedOrigins.includes(normalizedOrigin) ||
        vercelPreviewRegex.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }
      console.warn("CORS blocked origin:", origin);
      return callback(null, false);
    },
    credentials: true,
  })
);
app.use(express.json());

// Ensure is_sold_out column exists on startup
async function ensureSoldOutColumn() {
  try {
    await pool.query(
      "ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS is_sold_out BOOLEAN NOT NULL DEFAULT FALSE"
    );
  } catch (err) {
    console.error("Failed to ensure is_sold_out column:", err);
  }
}
ensureSoldOutColumn();

// Ensure reviews table exists on startup
async function ensureReviewsTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        rating NUMERIC(2,1) NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        owner_reply TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        replied_at TIMESTAMPTZ
      )
    `);
  } catch (err) {
    console.error("Failed to ensure reviews table:", err);
  }
}
ensureReviewsTable();

function mapReviewRow(row) {
  return {
    id: row.id,
    rating: Number(row.rating),
    comment: row.comment || "",
    ownerReply: row.owner_reply || "",
    createdAt: row.created_at,
    repliedAt: row.replied_at,
  };
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Health check + DB check
app.get("/", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "Cafe API is running", db: "connected" });
  } catch (err) {
    console.error("DB health check failed:", err);
    res.status(500).json({ status: "Cafe API error", db: "disconnected" });
  }
});

// Login (owner and staff)
app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    const result = await pool.query(
      "SELECT id, username, password_hash, role FROM users WHERE username = $1",
      [String(username).trim()]
    );
    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(String(password), user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      SECRET,
      { expiresIn: "8h" }
    );

    res.json({
      token,
      role: user.role,
      username: user.username,
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Failed to log in" });
  }
});

// Public: Get all menu items
app.get("/api/menu", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM menu_items ORDER BY id ASC");
    res.json(result.rows.map(mapMenuRow));
  } catch (err) {
    console.error("Failed to fetch menu:", err);
    res.status(500).json({ message: "Failed to load menu" });
  }
});

// Owner only: Update menu item, price, & sold-out status
app.put("/api/menu/:id", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, basePrice, optionGroups, soldOut } = req.body || {};

    if (basePrice !== undefined) {
      const parsedPrice = Number(basePrice);
      if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ message: "Invalid basePrice value" });
      }
    }

    const existingRes = await pool.query("SELECT * FROM menu_items WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ message: "Menu item not found" });
    }

    const current = existingRes.rows[0];
    const nextName = name !== undefined ? name : current.name;
    const nextCategory = category !== undefined ? category : current.category;
    const nextBasePrice =
      basePrice !== undefined ? Number(basePrice) : Number(current.base_price);
    const nextOptionGroups = Array.isArray(optionGroups)
      ? optionGroups
      : current.option_groups;
    const nextSoldOut =
      soldOut !== undefined ? Boolean(soldOut) : Boolean(current.is_sold_out);

    const updatedRes = await pool.query(
      `UPDATE menu_items
       SET name = $1,
           category = $2,
           base_price = $3,
           option_groups = $4::jsonb,
           is_sold_out = $5
       WHERE id = $6
       RETURNING *`,
      [
        nextName,
        nextCategory,
        nextBasePrice,
        JSON.stringify(nextOptionGroups),
        nextSoldOut,
        id,
      ]
    );

    res.json(mapMenuRow(updatedRes.rows[0]));
  } catch (err) {
    console.error("Failed to update menu item:", err);
    res.status(500).json({ message: "Failed to update menu item" });
  }
});

// Public: Customer submits an order
app.post("/api/selections", async (req, res) => {
  try {
    if (!req.body || typeof req.body !== "object") {
      return res.status(400).json({ message: "Invalid order payload" });
    }

    const {
      itemId,
      itemName,
      category,
      selections,
      unitPrice,
      quantity,
      totalPrice,
      notes,
      customerName,
    } = req.body;

    if (!itemName) {
      return res.status(400).json({ message: "itemName is required" });
    }

    // Prevent ordering if item was marked sold out
    if (itemId) {
      const menuCheck = await pool.query(
        "SELECT is_sold_out FROM menu_items WHERE id = $1",
        [itemId]
      );
      if (menuCheck.rows[0]?.is_sold_out) {
        return res
          .status(409)
          .json({ message: `"${itemName}" is currently sold out.` });
      }
    }

    const id = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = new Date().toISOString();

    const insertRes = await pool.query(
      `INSERT INTO orders
        (id, item_id, item_name, category, selections, unit_price, quantity, total_price, notes, customer_name, completed, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, FALSE, $11)
       RETURNING *`,
      [
        id,
        itemId ? String(itemId) : null,
        String(itemName),
        category || null,
        JSON.stringify(selections || {}),
        Number(unitPrice) || 0,
        Number(quantity) || 1,
        Number(totalPrice) || 0,
        notes || "",
        customerName || "",
        createdAt,
      ]
    );

    const order = mapOrderRow(insertRes.rows[0]);
    res.status(201).json({ message: "Order received", order });
  } catch (err) {
    console.error("Failed to save order:", err);
    res.status(500).json({ message: "Failed to save order" });
  }
});

const { promoCode } = req.body;
const rawTotal = Number(totalPrice) || 0;
let appliedPromo = null;
let discountAmount = 0;

const client = await pool.connect();
try {
  await client.query("BEGIN");

  if (promoCode) {
    const normalizedCode = String(promoCode).trim().toUpperCase();
    const promoRes = await client.query(
      "SELECT * FROM promo_codes WHERE code = $1 FOR UPDATE",
      [normalizedCode]
    );
    const check = evaluatePromo(promoRes.rows[0], rawTotal);
    if (!check.valid) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: check.message });
    }

    appliedPromo = check.code;
    discountAmount = check.discountAmount;

    await client.query(
      "UPDATE promo_codes SET times_used = times_used + 1 WHERE id = $1",
      [promoRes.rows[0].id]
    );
  }

  const finalTotal = Number(Math.max(rawTotal - discountAmount, 0).toFixed(2));
  const id = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();

  const insertRes = await client.query(
    `INSERT INTO orders
      (id, item_id, item_name, category, selections, unit_price, quantity, total_price, promo_code, discount_amount, notes, customer_name, completed, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, FALSE, $13)
     RETURNING *`,
    [
      id,
      itemId ? String(itemId) : null,
      String(itemName),
      category || null,
      JSON.stringify(selections || {}),
      Number(unitPrice) || 0,
      Number(quantity) || 1,
      finalTotal,
      appliedPromo,
      discountAmount,
      notes || "",
      customerName || "",
      createdAt,
    ]
  );

  await client.query("COMMIT");
  const order = mapOrderRow(insertRes.rows[0]);
  return res.status(201).json({ message: "Order received", order });
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Failed to save order:", err);
  return res.status(500).json({ message: "Failed to save order" });
} finally {
  client.release();
}

// Public: Send email receipt via Resend
app.post("/api/orders/receipt", async (req, res) => {
  try {
    if (!process.env.RESEND_API_KEY) {
      console.error("RESEND_API_KEY is not configured");
      return res.status(500).json({ message: "Email service is not configured" });
    }

    const { customerName, customerEmail, subtotal, items } = req.body || {};
    const email = typeof customerEmail === "string" ? customerEmail.trim() : "";

    if (!email || !email.includes("@")) {
      return res.status(400).json({ message: "Valid customerEmail is required" });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Order items are required" });
    }

    const computedTotal =
      subtotal !== undefined
        ? Number(subtotal)
        : items.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);

    const rowsHtml = items
      .map((item) => {
        const qty = Number(item.quantity || 1);
        const lineTotal = Number(item.totalPrice || 0);
        const optionsText =
          item.selections && typeof item.selections === "object"
            ? Object.entries(item.selections)
                .filter(([, v]) => v !== undefined && v !== null && v !== "")
                .map(([k, v]) => `${k}: ${v}`)
                .join(" • ")
            : "";

        return `
          <tr>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;">
              <strong>${escapeHtml(item.itemName || "Item")}</strong> × ${qty}
              ${optionsText ? `<div style="font-size:12px;color:#6b7280;">${escapeHtml(optionsText)}</div>` : ""}
              ${item.notes ? `<div style="font-size:12px;color:#6b7280;">Notes: ${escapeHtml(item.notes)}</div>` : ""}
            </td>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">
              ₱${lineTotal.toFixed(2)}
            </td>
          </tr>
        `;
      })
      .join("");

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#111827;">
        <h2>Order Receipt</h2>
        <p>Hi ${escapeHtml(customerName || "there")}, thanks for your order!</p>
        <table style="width:100%;border-collapse:collapse;margin:16px 0;">
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="font-size:16px;text-align:right;">
          <strong>Total: ₱${Number(computedTotal).toFixed(2)}</strong>
        </p>
      </div>
    `;

    const { data, error } = await resend.emails.send({
      from: process.env.RECEIPT_FROM || "onboarding@resend.dev",
      to: email,
      subject: "Your Order Receipt",
      html,
    });

    if (error) {
      console.error("Failed to send receipt email via Resend:", error);
      return res.status(500).json({ message: "Failed to send receipt email" });
    }

    res.json({ message: "Receipt sent", id: data?.id });
  } catch (err) {
    console.error("Failed to send receipt email:", err);
    res.status(500).json({ message: "Failed to send receipt email" });
  }
});

// Staff & Owner: View incoming orders / transactions
app.get("/api/selections", requireAuth, requireRole("owner", "staff"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM orders ORDER BY created_at DESC");
    res.json(result.rows.map(mapOrderRow));
  } catch (err) {
    console.error("Failed to read orders:", err);
    res.status(500).json({ message: "Failed to load orders" });
  }
});

// Staff & Owner: Toggle or update order completion status
app.patch("/api/selections/:id", requireAuth, requireRole("owner", "staff"), async (req, res) => {
  try {
    const { id } = req.params;
    const { completed } = req.body || {};

    const existingRes = await pool.query("SELECT * FROM orders WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const current = existingRes.rows[0];
    const nextCompleted =
      completed !== undefined ? Boolean(completed) : !Boolean(current.completed);
    const completedAt = nextCompleted ? new Date().toISOString() : null;

    const updatedRes = await pool.query(
      `UPDATE orders
       SET completed = $1, completed_at = $2
       WHERE id = $3
       RETURNING *`,
      [nextCompleted, completedAt, id]
    );

    res.json(mapOrderRow(updatedRes.rows[0]));
  } catch (err) {
    console.error("Failed to update order:", err);
    res.status(500).json({ message: "Failed to update order" });
  }
});

// Staff & Owner: Delete a single order by ID
app.delete("/api/selections/:id", requireAuth, requireRole("owner", "staff"), async (req, res) => {
  try {
    const { id } = req.params;
    const deletedRes = await pool.query("DELETE FROM orders WHERE id = $1 RETURNING id", [id]);

    if (deletedRes.rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.json({ message: "Order deleted", id });
  } catch (err) {
    console.error("Failed to delete order:", err);
    res.status(500).json({ message: "Failed to delete order" });
  }
});

// Owner only: Clear all orders/selections
app.delete("/api/selections", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    await pool.query("DELETE FROM orders");
    res.json({ message: "All selections cleared", orders: [] });
  } catch (err) {
    console.error("Failed to clear orders:", err);
    res.status(500).json({ message: "Failed to clear selections" });
  }
});

// Public: Get all reviews (including owner replies)
app.get("/api/reviews", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM reviews ORDER BY created_at DESC"
    );
    res.json(result.rows.map(mapReviewRow));
  } catch (err) {
    console.error("Failed to fetch reviews:", err);
    res.status(500).json({ message: "Failed to load reviews" });
  }
});

// Public: Customer submits a review
app.post("/api/reviews", async (req, res) => {
  try {
    const { rating, comment } = req.body || {};
    const parsedRating = Number(rating);

    if (Number.isNaN(parsedRating) || parsedRating < 0.5 || parsedRating > 5) {
      return res
        .status(400)
        .json({ message: "Rating must be between 0.5 and 5" });
    }

    const id = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = new Date().toISOString();
    const cleanComment = typeof comment === "string" ? comment.trim() : "";

    const insertRes = await pool.query(
      `INSERT INTO reviews (id, rating, comment, owner_reply, created_at)
       VALUES ($1, $2, $3, '', $4)
       RETURNING *`,
      [id, parsedRating, cleanComment, createdAt]
    );

    const review = mapReviewRow(insertRes.rows[0]);
    res.status(201).json({ message: "Review submitted", review });
  } catch (err) {
    console.error("Failed to save review:", err);
    res.status(500).json({ message: "Failed to submit review" });
  }
});

// Owner only: Respond to or update a review reply
app.put(
  "/api/reviews/:id/reply",
  requireAuth,
  requireRole("owner"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { ownerReply } = req.body || {};
      const trimmedReply =
        typeof ownerReply === "string" ? ownerReply.trim() : "";

      if (!trimmedReply) {
        return res.status(400).json({ message: "Reply cannot be empty" });
      }

      const existingRes = await pool.query(
        "SELECT * FROM reviews WHERE id = $1",
        [id]
      );
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ message: "Review not found" });
      }

      const repliedAt = new Date().toISOString();
      const updatedRes = await pool.query(
        `UPDATE reviews
         SET owner_reply = $1, replied_at = $2
         WHERE id = $3
         RETURNING *`,
        [trimmedReply, repliedAt, id]
      );

      res.json(mapReviewRow(updatedRes.rows[0]));
    } catch (err) {
      console.error("Failed to save review reply:", err);
      res.status(500).json({ message: "Failed to save reply" });
    }
  }
);

function mapPromoRow(row) {
  return {
    id: row.id,
    code: row.code,
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    minOrderAmount: Number(row.min_order_amount),
    maxUses: row.max_uses === null ? null : Number(row.max_uses),
    timesUsed: Number(row.times_used),
    expiresAt: row.expires_at,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function evaluatePromo(promo, subtotal) {
  const numericSubtotal = Number(subtotal);
  if (Number.isNaN(numericSubtotal) || numericSubtotal <= 0) {
    return { valid: false, message: "Subtotal must be greater than 0" };
  }
  if (!promo || !promo.is_active) {
    return { valid: false, message: "Promo code is invalid or inactive" };
  }
  if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
    return { valid: false, message: "Promo code has expired" };
  }
  if (promo.max_uses !== null && Number(promo.times_used) >= Number(promo.max_uses)) {
    return { valid: false, message: "Promo code usage limit reached" };
  }
  if (numericSubtotal < Number(promo.min_order_amount)) {
    return {
      valid: false,
      message: `Minimum order of ₱${Number(promo.min_order_amount).toFixed(2)} required`,
    };
  }

  const rawDiscount =
    promo.discount_type === "percentage"
      ? (numericSubtotal * Number(promo.discount_value)) / 100
      : Number(promo.discount_value);

  const discountAmount = Number(Math.min(rawDiscount, numericSubtotal).toFixed(2));
  const finalTotal = Number(Math.max(numericSubtotal - discountAmount, 0).toFixed(2));

  return {
    valid: true,
    code: promo.code,
    discountAmount,
    finalTotal,
  };
}

// Public: Validate promo code before submitting order
app.post("/api/promo-codes/validate", async (req, res) => {
  try {
    const { code, subtotal } = req.body || {};
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";

    if (!normalized) {
      return res.status(400).json({ valid: false, message: "Enter a promo code" });
    }

    const result = await pool.query(
      "SELECT * FROM promo_codes WHERE code = $1",
      [normalized]
    );

    const check = evaluatePromo(result.rows[0], subtotal);
    if (!check.valid) {
      return res.status(400).json(check);
    }

    res.json(check);
  } catch (err) {
    console.error("Failed to validate promo code:", err);
    res.status(500).json({ valid: false, message: "Failed to validate promo code" });
  }
});

// Owner only: List promo codes
app.get("/api/promo-codes", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM promo_codes ORDER BY id DESC");
    res.json(result.rows.map(mapPromoRow));
  } catch (err) {
    console.error("Failed to load promo codes:", err);
    res.status(500).json({ message: "Failed to load promo codes" });
  }
});

// Owner only: Create a promo code
app.post("/api/promo-codes", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { code, discountType, discountValue, minOrderAmount, maxUses, expiresAt } =
      req.body || {};
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
    const parsedValue = Number(discountValue);

    if (!normalized) {
      return res.status(400).json({ message: "Promo code is required" });
    }
    if (!["percentage", "fixed"].includes(discountType)) {
      return res.status(400).json({ message: "discountType must be percentage or fixed" });
    }
    if (Number.isNaN(parsedValue) || parsedValue <= 0) {
      return res.status(400).json({ message: "discountValue must be greater than 0" });
    }
    if (discountType === "percentage" && parsedValue > 100) {
      return res.status(400).json({ message: "Percentage discount cannot exceed 100" });
    }

    const insertRes = await pool.query(
      `INSERT INTO promo_codes
        (code, discount_type, discount_value, min_order_amount, max_uses, expires_at, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING *`,
      [
        normalized,
        discountType,
        parsedValue,
        minOrderAmount ? Number(minOrderAmount) : 0,
        maxUses ? Number(maxUses) : null,
        expiresAt || null,
      ]
    );

    res.status(201).json(mapPromoRow(insertRes.rows[0]));
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ message: "Promo code already exists" });
    }
    console.error("Failed to create promo code:", err);
    res.status(500).json({ message: "Failed to create promo code" });
  }
});

// Owner only: Toggle active status
app.patch("/api/promo-codes/:id/toggle", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { id } = req.params;
    const updatedRes = await pool.query(
      `UPDATE promo_codes
       SET is_active = NOT is_active
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    if (updatedRes.rows.length === 0) {
      return res.status(404).json({ message: "Promo code not found" });
    }

    res.json(mapPromoRow(updatedRes.rows[0]));
  } catch (err) {
    console.error("Failed to toggle promo code:", err);
    res.status(500).json({ message: "Failed to update promo code" });
  }
});

function mapPromoRow(row) {
  return {
    id: row.id,
    code: row.code,
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    minOrderAmount: Number(row.min_order_amount),
    maxUses: row.max_uses === null ? null : Number(row.max_uses),
    timesUsed: Number(row.times_used),
    expiresAt: row.expires_at,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function evaluatePromo(promo, subtotal) {
  const numericSubtotal = Number(subtotal);
  if (Number.isNaN(numericSubtotal) || numericSubtotal <= 0) {
    return { valid: false, message: "Subtotal must be greater than 0" };
  }
  if (!promo || !promo.is_active) {
    return { valid: false, message: "Promo code is invalid or inactive" };
  }
  if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
    return { valid: false, message: "Promo code has expired" };
  }
  if (promo.max_uses !== null && Number(promo.times_used) >= Number(promo.max_uses)) {
    return { valid: false, message: "Promo code usage limit reached" };
  }
  if (numericSubtotal < Number(promo.min_order_amount)) {
    return {
      valid: false,
      message: `Minimum order of ₱${Number(promo.min_order_amount).toFixed(2)} required`,
    };
  }

  const rawDiscount =
    promo.discount_type === "percentage"
      ? (numericSubtotal * Number(promo.discount_value)) / 100
      : Number(promo.discount_value);

  const discountAmount = Number(Math.min(rawDiscount, numericSubtotal).toFixed(2));
  const finalTotal = Number(Math.max(numericSubtotal - discountAmount, 0).toFixed(2));

  return {
    valid: true,
    code: promo.code,
    discountAmount,
    finalTotal,
  };
}

// Public: Validate promo code before submitting order
app.post("/api/promo-codes/validate", async (req, res) => {
  try {
    const { code, subtotal } = req.body || {};
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";

    if (!normalized) {
      return res.status(400).json({ valid: false, message: "Enter a promo code" });
    }

    const result = await pool.query(
      "SELECT * FROM promo_codes WHERE code = $1",
      [normalized]
    );

    const check = evaluatePromo(result.rows[0], subtotal);
    if (!check.valid) {
      return res.status(400).json(check);
    }

    res.json(check);
  } catch (err) {
    console.error("Failed to validate promo code:", err);
    res.status(500).json({ valid: false, message: "Failed to validate promo code" });
  }
});

// Owner only: List promo codes
app.get("/api/promo-codes", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM promo_codes ORDER BY id DESC");
    res.json(result.rows.map(mapPromoRow));
  } catch (err) {
    console.error("Failed to load promo codes:", err);
    res.status(500).json({ message: "Failed to load promo codes" });
  }
});

// Owner only: Create a promo code
app.post("/api/promo-codes", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { code, discountType, discountValue, minOrderAmount, maxUses, expiresAt } =
      req.body || {};
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
    const parsedValue = Number(discountValue);

    if (!normalized) {
      return res.status(400).json({ message: "Promo code is required" });
    }
    if (!["percentage", "fixed"].includes(discountType)) {
      return res.status(400).json({ message: "discountType must be percentage or fixed" });
    }
    if (Number.isNaN(parsedValue) || parsedValue <= 0) {
      return res.status(400).json({ message: "discountValue must be greater than 0" });
    }
    if (discountType === "percentage" && parsedValue > 100) {
      return res.status(400).json({ message: "Percentage discount cannot exceed 100" });
    }

    const insertRes = await pool.query(
      `INSERT INTO promo_codes
        (code, discount_type, discount_value, min_order_amount, max_uses, expires_at, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING *`,
      [
        normalized,
        discountType,
        parsedValue,
        minOrderAmount ? Number(minOrderAmount) : 0,
        maxUses ? Number(maxUses) : null,
        expiresAt || null,
      ]
    );

    res.status(201).json(mapPromoRow(insertRes.rows[0]));
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ message: "Promo code already exists" });
    }
    console.error("Failed to create promo code:", err);
    res.status(500).json({ message: "Failed to create promo code" });
  }
});

// Owner only: Toggle active status
app.patch("/api/promo-codes/:id/toggle", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { id } = req.params;
    const updatedRes = await pool.query(
      `UPDATE promo_codes
       SET is_active = NOT is_active
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    if (updatedRes.rows.length === 0) {
      return res.status(404).json({ message: "Promo code not found" });
    }

    res.json(mapPromoRow(updatedRes.rows[0]));
  } catch (err) {
    console.error("Failed to toggle promo code:", err);
    res.status(500).json({ message: "Failed to update promo code" });
  }
});

// Catch-all 404 for unknown /api routes (must stay after all valid /api routes)
app.use("/api", (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
