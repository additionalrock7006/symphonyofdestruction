require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const fs = require("fs");
const path = require("path");
const { pool } = require("./db");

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
