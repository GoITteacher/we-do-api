import mongoose, { type ClientSession } from 'mongoose';
import { Category, Family, Product, ShoppingItem, Task, User } from '../database/models/index.js';
import { ApiError } from '../utils/http.js';

export async function requireFamily(familyId: string, userId: string) {
  const family = await Family.findOne({ _id: familyId, members: userId });
  if (!family) throw new ApiError(404, 'FAMILY_NOT_FOUND', 'Family not found or you are not a member');
  return family;
}
// All family mutations lock the same document inside a transaction. Removal, join,
// reference validation and deletion cannot race into cross-family or orphaned data.
export async function familyWrite<T>(familyId: string, userId: string, action: (family: NonNullable<Awaited<ReturnType<typeof requireFamily>>>, session: ClientSession) => Promise<T>) {
  return mongoose.connection.transaction(async session => {
    const family = await Family.findOneAndUpdate({ _id: familyId, members: userId }, { $inc: { revision: 1 } }, { new: true, session });
    if (!family) throw new ApiError(404, 'FAMILY_NOT_FOUND', 'Family not found or you are not a member');
    return action(family, session);
  });
}
export function requireOwner(family: { ownerId: { toString(): string } }, userId: string) {
  if (family.ownerId.toString() !== userId) throw new ApiError(403, 'OWNER_REQUIRED', 'Only the family owner can perform this action');
}
export function requireMember(family: { members: { toString(): string }[] }, memberId: string | null | undefined) {
  if (memberId && !family.members.some(id => id.toString() === memberId)) {
    throw new ApiError(400, 'INVALID_MEMBER', 'Assigned user must be a current family member');
  }
}
export async function familyView(family: Awaited<ReturnType<typeof requireFamily>>) {
  const members = await User.find({ _id: { $in: family.members } }).select('_id name picture');
  return { _id: family._id, name: family.name, ownerId: family.ownerId, members,
    inviteExpiresAt: family.inviteExpiresAt, createdAt: family.createdAt, updatedAt: family.updatedAt };
}
export async function deleteFamily(familyId: string, userId: string) {
  return familyWrite(familyId, userId, async (family, session) => {
    requireOwner(family, userId);
    await Category.deleteMany({ familyId }).session(session);
    await Product.deleteMany({ familyId }).session(session);
    await ShoppingItem.deleteMany({ familyId }).session(session);
    await Task.deleteMany({ familyId }).session(session);
    await Family.deleteOne({ _id: familyId }).session(session);
  });
}
