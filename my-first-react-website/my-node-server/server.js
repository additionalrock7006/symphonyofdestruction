require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { requireAuth, requireRole, SECRET } = require("./views/middlewares/auth.js");
const { pool, mapMenuRow, mapOrderRow } = require("./db.js");

const app = express();
const PORT = process.env.PORT || 7001;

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
        "SELECT is_sold_out FROM menu
