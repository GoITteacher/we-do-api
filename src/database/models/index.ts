import { Schema, model } from 'mongoose';

const options = { timestamps: true, versionKey: false } as const;
const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required, default: required ? undefined : null });
const userSchema = new Schema({
  googleSub: { type: String, required: true, unique: true, select: false },
  email: { type: String, required: true },
  name: { type: String, required: true },
  picture: { type: String, default: null },
}, options);
export const User = model('FamilyUser', userSchema, 'family_users');
export const Session = model('FamilySession', new Schema({
  userId: ref('FamilyUser'),
  tokenHash: { type: String, required: true, unique: true },
  csrfToken: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, options), 'family_sessions');
export const Family = model('Family', new Schema({
  name: { type: String, required: true, trim: true },
  ownerId: ref('FamilyUser'),
  members: [{ type: Schema.Types.ObjectId, ref: 'FamilyUser', required: true }],
  inviteHash: { type: String, select: false },
  inviteExpiresAt: { type: Date, default: null },
  revision: { type: Number, default: 0, select: false },
}, options), 'families');
Family.schema.index({ members: 1 });
Family.schema.index({ inviteHash: 1 }, { unique: true, sparse: true });
export const Category = model('Category', new Schema({
  familyId: ref('Family'), name: { type: String, required: true, trim: true },
}, options), 'categories');
Category.schema.index({ familyId: 1, name: 1 }, { unique: true });
export const Product = model('Product', new Schema({
  familyId: ref('Family'), name: { type: String, required: true, trim: true },
  unit: { type: String, required: true, trim: true },
  categoryId: ref('Category', false),
  isPopular: { type: Boolean, default: false },
}, options), 'products');
Product.schema.index({ familyId: 1, createdAt: -1, _id: -1 });
export const ShoppingItem = model('ShoppingItem', new Schema({
  familyId: ref('Family'), productId: ref('Product'),
  quantity: { type: Number, required: true, min: 0.001, default: 1 },
  notes: { type: String, default: '' },
  addedBy: ref('FamilyUser'), assignedTo: ref('FamilyUser', false),
  purchasedBy: ref('FamilyUser', false), purchasedAt: { type: Date, default: null },
}, options), 'shopping_items');
ShoppingItem.schema.index({ familyId: 1, purchasedBy: 1, createdAt: -1, _id: -1 });
export const Task = model('Task', new Schema({
  familyId: ref('Family'), title: { type: String, required: true, trim: true },
  notes: { type: String, default: '' }, dueAt: { type: Date, default: null },
  addedBy: ref('FamilyUser'), assignedTo: ref('FamilyUser', false),
  completedBy: ref('FamilyUser', false), completedAt: { type: Date, default: null },
}, options), 'tasks');
Task.schema.index({ familyId: 1, completedBy: 1, createdAt: -1, _id: -1 });
export const models = [User, Session, Family, Category, Product, ShoppingItem, Task];

Family.schema.set('toJSON', { transform(_doc, result) {
  const { inviteHash, revision, ...publicFamily } = result;
  return publicFamily;
} });
