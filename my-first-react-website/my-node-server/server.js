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

const users = [
  {
    username: process.env.OWNER_USERNAME || "owner",
    passwordHash: bcrypt.hashSync(process.env.OWNER_PASSWORD || "owner6767", 10),
    role: "owner",
  },
  {
    username: process.env.STAFF_USERNAME || "staff",
    passwordHash: bcrypt.hashSync(process.env.STAFF_PASSWORD || "staff6767", 10),
    role: "staff",
  },
];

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

// Owner only: Update menu item & price
app.put("/api/menu/:id", requireAuth, requireRole("owner"), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, basePrice, optionGroups } = req.body || {};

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

    const updatedRes = await pool.query(
      `UPDATE menu_items
       SET name = $1,
           category = $2,
           base_price = $3,
           option_groups = $4::jsonb
       WHERE id = $5
       RETURNING *`,
      [nextName, nextCategory, nextBasePrice, JSON.stringify(nextOptionGroups), id]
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

app.use("/api", (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

async function seedDefaultUsers() {
  const defaults = [
    {
      username: process.env.OWNER_USERNAME || "owner",
      password: process.env.OWNER_PASSWORD || "owner6767",
      role: "owner",
    },
    {
      username: process.env.STAFF_USERNAME || "staff",
      password: process.env.STAFF_PASSWORD || "staff6767",
      role: "staff",
    },
  ];

  for (const account of defaults) {
    const passwordHash = await bcrypt.hash(account.password, 10);
    await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (username) DO NOTHING`,
      [account.username, passwordHash, account.role]
    );
  }
}

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
