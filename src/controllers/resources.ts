import { Router } from 'express';
import type { ClientSession, Model } from 'mongoose';
import { Category, Product, ShoppingItem, Task } from '../database/models/index.js';
import { familyWrite, requireFamily, requireMember } from '../services/family.js';
import { ApiError, wrap } from '../utils/http.js';
import { ids, Joi, listQuery, resourceBody, resourceIds, validate, type Resource } from '../validations/index.js';

// The four resources share family scoping, pagination and CRUD semantics.
const models: Record<Resource, Model<any>> = { categories: Category, products: Product, 'shopping-items': ShoppingItem, tasks: Task };
async function checkReferences(resource: Resource, body: Record<string, any>, family: Awaited<ReturnType<typeof requireFamily>>, session: ClientSession) {
  requireMember(family, body.assignedTo);
  if (resource === 'products' && body.categoryId && !await Category.exists({ _id: body.categoryId, familyId: family._id }).session(session)) {
    throw new ApiError(400, 'INVALID_CATEGORY', 'Category must belong to this family');
  }
  if (resource === 'shopping-items' && body.productId && !await Product.exists({ _id: body.productId, familyId: family._id }).session(session)) {
    throw new ApiError(400, 'INVALID_PRODUCT', 'Product must belong to this family');
  }
}
export function resourcesRouter() {
  const router = Router();
  for (const resource of Object.keys(models) as Resource[]) {
    const model = models[resource], path = `/families/:familyId/${resource}`;
    router.get(path, validate({ params: ids, query: listQuery(resource) }), wrap(async (req, res) => {
      await requireFamily(req.params.familyId, req.userId!);
      const { page, limit, purchased, completed, categoryId, isPopular } = req.query;
      const filter: Record<string, any> = { familyId: req.params.familyId };
      if (categoryId !== undefined) filter.categoryId = categoryId;
      if (isPopular !== undefined) filter.isPopular = isPopular;
      if (purchased !== undefined) filter.purchasedBy = purchased ? { $ne: null } : null;
      if (completed !== undefined) filter.completedBy = completed ? { $ne: null } : null;
      const [data, total] = await Promise.all([model.find(filter).sort({ createdAt: -1, _id: -1 }).skip((Number(page) - 1) * Number(limit)).limit(Number(limit)), model.countDocuments(filter)]);
      res.json({ data, pagination: { page: Number(page), limit: Number(limit), total, totalPages: Math.ceil(total / Number(limit)) } });
    }));
    router.post(path, validate({ params: ids, body: resourceBody(resource, true) }), wrap(async (req, res) => {
      const data = await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
        await checkReferences(resource, req.body, family, session);
        const [document] = await model.create([{ ...req.body, familyId: family._id, ...(['tasks', 'shopping-items'].includes(resource) ? { addedBy: req.userId } : {}) }], { session });
        return document;
      });
      res.status(201).json({ data });
    }));
    router.get(`${path}/:id`, validate({ params: resourceIds }), wrap(async (req, res) => {
      await requireFamily(req.params.familyId, req.userId!);
      const data = await model.findOne({ _id: req.params.id, familyId: req.params.familyId });
      if (!data) throw new ApiError(404, 'RECORD_NOT_FOUND', 'Record not found in this family');
      res.json({ data });
    }));
    router.patch(`${path}/:id`, validate({ params: resourceIds, body: resourceBody(resource, false) }), wrap(async (req, res) => {
      const data = await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
        await checkReferences(resource, req.body, family, session);
        const document = await model.findOneAndUpdate({ _id: req.params.id, familyId: family._id }, { $set: req.body }, { new: true, runValidators: true, session });
        if (!document) throw new ApiError(404, 'RECORD_NOT_FOUND', 'Record not found in this family');
        return document;
      });
      res.json({ data });
    }));
    router.delete(`${path}/:id`, validate({ params: resourceIds }), wrap(async (req, res) => {
      await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
        if (resource === 'categories' && await Product.exists({ familyId: family._id, categoryId: req.params.id }).session(session)) throw new ApiError(409, 'CATEGORY_IN_USE', 'Reassign products before deleting their category');
        if (resource === 'products' && await ShoppingItem.exists({ familyId: family._id, productId: req.params.id }).session(session)) throw new ApiError(409, 'PRODUCT_IN_USE', 'Remove shopping items before deleting their product');
        const result = await model.deleteOne({ _id: req.params.id, familyId: family._id }).session(session);
        if (!result.deletedCount) throw new ApiError(404, 'RECORD_NOT_FOUND', 'Record not found in this family');
      }); res.status(204).end();
    }));
    if (resource === 'shopping-items' || resource === 'tasks') {
      const shopping = resource === 'shopping-items', action = shopping ? 'purchase' : 'completion', field = shopping ? 'purchased' : 'completed';
      router.patch(`${path}/:id/${action}`, validate({ params: resourceIds, body: { [field]: Joi.boolean().strict().required() } }), wrap(async (req, res) => {
        const data = await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
          const document = await model.findOne({ _id: req.params.id, familyId: family._id }).session(session);
          if (!document) throw new ApiError(404, 'RECORD_NOT_FOUND', 'Record not found in this family');
          const by = shopping ? 'purchasedBy' : 'completedBy', at = shopping ? 'purchasedAt' : 'completedAt';
          // Repeated "done" calls preserve the original actor and completion time.
          if (req.body[field] && !document.get(by)) document.set({ [by]: req.userId, [at]: new Date() });
          if (!req.body[field]) document.set({ [by]: null, [at]: null });
          await document.save({ session }); return document;
        });
        res.json({ data });
      }));
    }
  }
  return router;
}
