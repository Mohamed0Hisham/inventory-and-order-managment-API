import { AppError, ConflictError } from "../../common/errors.js";
import { pool, withTransaction } from "../../db.js";

const ORDER_COLUMNS = `o.id, o.user_id AS "userId",
  o.created_at AS "createdAt", o.updated_at AS "updatedAt"`;
const ORDER_DETAILS = `
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object(
               'productId', product_id::text, 'quantity', quantity, 'unitPrice', unit_price::text
             )
             ORDER BY product_id
           ),
           '[]'::jsonb
         ) AS items,
         COALESCE(sum(quantity * unit_price), 0.00)::text AS total
  FROM order_items WHERE order_id = o.id`;

export async function create(userId, items) {
  const quantitiesByProduct = new Map(items.map(({ productId, quantity }) => [productId, quantity]));
  const productIds = [...quantitiesByProduct.keys()];
  const quantities = [...quantitiesByProduct.values()];

  return withTransaction(async (client) => {
    // Lock in ID order so overlapping orders acquire the same product locks in the same order.
    const { rows: products } = await client.query(
      "SELECT id, stock FROM products WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE",
      [productIds],
    );
    if (products.length !== productIds.length) {
      throw new AppError({
        status: 422,
        code: "PRODUCT_NOT_FOUND",
        message: "At least one requested product does not exist",
      });
    }
    if (products.some(({ id, stock }) => BigInt(stock) < BigInt(quantitiesByProduct.get(id)))) {
      throw new ConflictError({
        code: "INSUFFICIENT_STOCK",
        message: "At least one product has insufficient stock",
      });
    }

    const { rows: [order] } = await client.query(
      "INSERT INTO orders (user_id) VALUES ($1) RETURNING id",
      [userId],
    );
    await client.query(
      `WITH purchased AS (
         UPDATE products AS product
         SET stock = product.stock - requested.quantity
         FROM unnest($2::bigint[], $3::integer[]) AS requested(id, quantity)
         WHERE product.id = requested.id
         RETURNING product.id, product.price, requested.quantity
       )
       INSERT INTO order_items (order_id, product_id, quantity, unit_price)
       SELECT $1, id, quantity, price FROM purchased`,
      [order.id, productIds, quantities],
    );

    return findVisibleById(order.id, userId, client);
  });
}

export async function list({ page, limit }, userId = null) {
  const offset = BigInt(page - 1) * BigInt(limit);
  const { rows } = await pool.query(
    `WITH matching AS NOT MATERIALIZED (
       SELECT id, user_id, created_at, updated_at FROM orders
       WHERE $1::bigint IS NULL OR user_id = $1
     ),
     order_page AS (
       SELECT * FROM matching ORDER BY id DESC LIMIT $2 OFFSET $3
     )
     SELECT ${ORDER_COLUMNS}, details.items, details.total, totals.count AS "matchedCount"
     FROM (SELECT count(*) FROM matching) AS totals
     LEFT JOIN order_page AS o ON true
     LEFT JOIN LATERAL (${ORDER_DETAILS}) AS details ON o.id IS NOT NULL
     ORDER BY o.id DESC`,
    [userId, limit, offset.toString()],
  );

  return {
    items: rows[0].id === null ? [] : rows.map(({ matchedCount, ...order }) => order),
    pagination: { page, limit, total: Number(rows[0].matchedCount) },
  };
}

export async function findVisibleById(id, userId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ORDER_COLUMNS}, details.items, details.total
     FROM orders AS o
     CROSS JOIN LATERAL (${ORDER_DETAILS}) AS details
     WHERE o.id = $1 AND (
       o.user_id = $2 OR EXISTS (SELECT 1 FROM users WHERE id = $2 AND role = 'admin')
     )`,
    [id, userId],
  );
  return rows[0];
}
