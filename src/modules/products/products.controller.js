import { NotFoundError } from "../../common/errors.js";
import * as productRepo from "../repositories/products.js";

function productNotFound() {
  return new NotFoundError({
    code: "PRODUCT_NOT_FOUND",
    message: "The product does not exist",
  });
}

export async function list(req, res) {
  return res.json(await productRepo.list(req.valid.query));
}

export async function create(req, res) {
  const product = await productRepo.create(req.valid.body);
  return res.status(201).json(product);
}

export async function get(req, res) {
  const product = await productRepo.findById(req.valid.params.id);
  if (!product) throw productNotFound();
  return res.json(product);
}

export async function update(req, res) {
  const product = await productRepo.update(req.valid.params.id, req.valid.body);
  if (!product) throw productNotFound();
  return res.json(product);
}

export async function remove(req, res) {
  const deleted = await productRepo.remove(req.valid.params.id);
  if (!deleted) throw productNotFound();
  return res.status(204).end();
}
