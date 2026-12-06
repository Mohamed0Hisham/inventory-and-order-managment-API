import { NotFoundError } from "../../common/errors.js";
import * as orderRepo from "../repositories/orders.js";

export async function create(req, res) {
  const order = await orderRepo.create(req.auth.userId, req.valid.body.items);
  return res.status(201).json(order);
}

export async function listAll(req, res) {
  return res.json(await orderRepo.list(req.valid.query));
}

export async function listMine(req, res) {
  return res.json(await orderRepo.list(req.valid.query, req.auth.userId));
}

export async function get(req, res) {
  const order = await orderRepo.findVisibleById(req.valid.params.id, req.auth.userId);
  if (!order) {
    throw new NotFoundError({
      code: "ORDER_NOT_FOUND",
      message: "The order does not exist or is not visible to the caller",
    });
  }
  return res.json(order);
}
