require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const fs = require("fs");
const path = require("path");
const { pool } = require("./db");
const cors = require("cors");

const allowedOrigins = [
  "https://my-first-react-website-qs0dmerov-rivera-s-creativi-tea-website.vercel.app",
  "https://my-first-react-website-glibrxs3e-rivera-s-creativi-tea-website.vercel.app",
  "https://my-first-react-website-l3l0yztv8-rivera-s-creativi-tea-website.vercel.app",
  "https://my-first-react-website-alpha.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000",
];

const vercelPattern =
  /^https:\/\/(my-first-react-website(-[a-z0-9-]+)?-rivera-s-creativi-tea-website|my-first-react-website[a-z0-9-]*)\.vercel\.app$/i;

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin) || vercelPattern.test(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));

async function seedMenu() {
  const menuPath = path.join(__dirname, "menu.json");
  const items = JSON.parse(fs.readFileSync(menuPath, "utf-8"));

  for (const item of items) {
    await pool.query(
      `INSERT INTO menu_items (id, name, category, base_price, image, description, option_groups)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         category = EXCLUDED.category,
         base_price = EXCLUDED.base_price,
         image = EXCLUDED.image,
         description = EXCLUDED.description,
         option_groups = EXCLUDED.option_groups`,
      [
        item.id,
        item.name,
        item.category,
        Number(item.basePrice) || 0,
        item.image || null,
        item.desc || item.description || null,
        JSON.stringify(item.optionGroups || []),
      ]
    );
  }

  console.log(`Seeded ${items.length} menu items into PostgreSQL.`);
  await pool.end();
}

seedMenu().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
