const { Pool } = require("pg");

const isLocal =
  !process.env.DATABASE_URL ||
  process.env.DATABASE_URL.includes("localhost") ||
  process.env.DATABASE_URL.includes("127.0.0.1");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
});

function mapMenuRow(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    basePrice: Number(row.base_price),
    image: row.image,
    ...(row.description ? { desc: row.description } : {}),
    optionGroups: Array.isArray(row.option_groups) ? row.option_groups : [],
    soldOut: Boolean(row.is_sold_out),
  };
}

function mapOrderRow(row) {
  return {
    id: row.id,
    itemId: row.item_id,
    itemName: row.item_name,
    category: row.category,
    selections: row.selections || {},
    unitPrice: Number(row.unit_price),
    quantity: Number(row.quantity),
    totalPrice: Number(row.total_price),
    notes: row.notes || "",
    customerName: row.customer_name || "",
    completed: Boolean(row.completed),
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

module.exports = { pool, mapMenuRow, mapOrderRow };
