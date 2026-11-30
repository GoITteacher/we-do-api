import { celebrate, Joi, Segments } from 'celebrate';

const id = () => Joi.string().hex().length(24).lowercase();
const text = (max = 120) => Joi.string().trim().min(1).max(max);
const optionalId = () => id().allow(null);
export const fields = {
  categories: { name: text() },
  products: { name: text(), unit: text(30), categoryId: optionalId(), isPopular: Joi.boolean().strict() },
  'shopping-items': { productId: id(), quantity: Joi.number().min(0.001).max(1000000).precision(3).strict(), notes: Joi.string().trim().max(2000).allow(''), assignedTo: optionalId() },
  tasks: { title: text(200), notes: Joi.string().trim().max(2000).allow(''), assignedTo: optionalId(), dueAt: Joi.string().isoDate().allow(null) },
};
export type Resource = keyof typeof fields;
export function validate({ body, params = {}, query = {} }: { body?: Record<string, any>; params?: Record<string, any>; query?: Record<string, any> } = {}) {
  return celebrate({
    [Segments.PARAMS]: Joi.object(params).unknown(false),
    [Segments.QUERY]: Joi.object(query).unknown(false),
    [Segments.BODY]: body ? Joi.object(body).min(1).required().unknown(false) : Joi.object({}).unknown(false),
  }, { abortEarly: false });
}
export const ids = { familyId: id().required() };
export const resourceIds = { ...ids, id: id().required() };
export const familyName = { name: text().required() };
export const tokenParams = { token: Joi.string().hex().length(64).required() };
export const pageQuery = { page: Joi.number().integer().min(1).max(100000).default(1), limit: Joi.number().integer().min(1).max(100).default(50) };
export function resourceBody(resource: Resource, create: boolean) {
  const shape: Record<string, any> = { ...fields[resource] };
  if (create) {
    const required = resource === 'categories' ? ['name'] : resource === 'products' ? ['name', 'unit'] : resource === 'shopping-items' ? ['productId'] : ['title'];
    for (const key of required) shape[key] = shape[key].required();
  }
  return shape;
}
export function listQuery(resource: Resource) {
  return { ...pageQuery, ...(resource === 'products' ? { categoryId: id(), isPopular: Joi.boolean() } : {}),
    ...(resource === 'shopping-items' ? { purchased: Joi.boolean() } : {}), ...(resource === 'tasks' ? { completed: Joi.boolean() } : {}) };
}
export { Joi };
