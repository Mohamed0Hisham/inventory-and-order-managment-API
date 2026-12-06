import { ConflictError } from "../../common/errors.js";
import { pool } from "../../db.js";

const PRODUCT_COLUMNS = `id, name, price, stock,
  created_at AS "createdAt", updated_at AS "updatedAt"`;
const PG_FOREIGN_KEY_VIOLATION = "23503";
const PG_RESTRICT_VIOLATION = "23001";
const ORDER_ITEM_PRODUCT_FK = "order_items_product_id_fkey";

function toProduct(row) {
  if (!row) return;
  const { id, name, price, stock, createdAt, updatedAt } = row;
  return { id, name, price, stock: Number(stock), createdAt, updatedAt };
}

export async function list({ page, limit, q }) {
  const offset = BigInt(page - 1) * BigInt(limit);
  // Read the count and page from the same snapshot, including when the page is empty.
  const { rows } = await pool.query(
    `WITH matching AS NOT MATERIALIZED (
       SELECT ${PRODUCT_COLUMNS} FROM products
       WHERE $1 = '' OR strpos(lower(name), lower($1)) > 0
     ),
     product_page AS (
       SELECT * FROM matching ORDER BY id LIMIT $2 OFFSET $3
     )
     SELECT product_page.*, totals.total
     FROM (SELECT count(*) AS total FROM matching) AS totals
     LEFT JOIN product_page ON true
     ORDER BY product_page.id`,
    [q, limit, offset.toString()],
  );

  return {
    items: rows[0].id === null ? [] : rows.map(toProduct),
    pagination: { page, limit, total: Number(rows[0].total) },
  };
}

export async function findById(id) {
  const { rows } = await pool.query(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1`,
    [id],
  );
  return toProduct(rows[0]);
}

export async function create({ name, price, stock }) {
  const { rows } = await pool.query(
    `INSERT INTO products (name, price, stock) VALUES ($1, $2, $3)
     RETURNING ${PRODUCT_COLUMNS}`,
    [name, price, stock],
  );
  return toProduct(rows[0]);
}

export async function update(id, { name, price, stock }) {
  const { rows } = await pool.query(
    `UPDATE products
     SET name = COALESCE($2, name), price = COALESCE($3, price), stock = COALESCE($4, stock)
     WHERE id = $1
     RETURNING ${PRODUCT_COLUMNS}`,
    [id, name ?? null, price ?? null, stock ?? null],
  );
  return toProduct(rows[0]);
}

export async function remove(id) {
  try {
    const { rowCount } = await pool.query("DELETE FROM products WHERE id = $1", [id]);
    return rowCount === 1;
  } catch (error) {
    const referenceViolation = error.code === PG_FOREIGN_KEY_VIOLATION
      || error.code === PG_RESTRICT_VIOLATION;
    if (referenceViolation && error.constraint === ORDER_ITEM_PRODUCT_FK) {
      throw new ConflictError({
        code: "PRODUCT_IN_USE",
        message: "The product is referenced by an existing order",
      });
    }
    throw error;
  }
}
