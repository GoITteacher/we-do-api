import { Router } from 'express';
import { Family, ShoppingItem, Task, User } from '../database/models/index.js';
import { hash, secret } from '../services/auth.js';
import { deleteFamily, familyView, familyWrite, requireFamily, requireMember, requireOwner } from '../services/family.js';
import { ApiError, wrap } from '../utils/http.js';
import { familyName, ids, Joi, pageQuery, tokenParams, validate } from '../validations/index.js';
import type { Config } from '../config.js';

export function familiesRouter(config: Config) {
  const router = Router();
  router.get('/families', validate({ query: pageQuery }), wrap(async (req, res) => {
    const page = Number(req.query.page), limit = Number(req.query.limit);
    const filter = { members: req.userId };
    const [data, total] = await Promise.all([Family.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit), Family.countDocuments(filter)]);
    res.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  }));
  router.post('/families', validate({ body: familyName }), wrap(async (req, res) => {
    const family = await Family.create({ name: req.body.name, ownerId: req.userId, members: [req.userId] });
    res.status(201).json({ data: family });
  }));
  router.get('/families/:familyId', validate({ params: ids }), wrap(async (req, res) => {
    res.json({ data: await familyView(await requireFamily(req.params.familyId, req.userId!)) });
  }));
  router.patch('/families/:familyId', validate({ params: ids, body: familyName }), wrap(async (req, res) => {
    const family = await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
      requireOwner(family, req.userId!); family.name = req.body.name; await family.save({ session }); return family;
    });
    res.json({ data: family });
  }));
  router.delete('/families/:familyId', validate({ params: ids }), wrap(async (req, res) => {
    await deleteFamily(req.params.familyId, req.userId!); res.status(204).end();
  }));
  router.get('/families/:familyId/members', validate({ params: ids }), wrap(async (req, res) => {
    const family = await requireFamily(req.params.familyId, req.userId!);
    res.json({ data: await User.find({ _id: { $in: family.members } }).select('_id name picture createdAt updatedAt') });
  }));
  router.patch('/families/:familyId/owner', validate({ params: ids, body: { ownerId: Joi.string().hex().length(24).lowercase().required() } }), wrap(async (req, res) => {
    const family = await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
      requireOwner(family, req.userId!); requireMember(family, req.body.ownerId);
      family.set('ownerId', req.body.ownerId); await family.save({ session }); return family;
    });
    res.json({ data: family });
  }));
  router.delete('/families/:familyId/members/:userId', validate({ params: { ...ids, userId: Joi.string().hex().length(24).lowercase().required() } }), wrap(async (req, res) => {
    await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
      const target = req.params.userId;
      if (target !== req.userId) requireOwner(family, req.userId!);
      if (family.ownerId.toString() === target) throw new ApiError(409, 'OWNER_CANNOT_LEAVE', 'Transfer ownership or delete the family first');
      if (!family.members.some(id => id.toString() === target)) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Family member not found');
      family.members = family.members.filter(id => id.toString() !== target);
      await family.save({ session });
      // Keep attribution, but remove assignments to former members.
      await ShoppingItem.updateMany({ familyId: family.id, assignedTo: target }, { $set: { assignedTo: null } }).session(session);
      await Task.updateMany({ familyId: family.id, assignedTo: target }, { $set: { assignedTo: null } }).session(session);
    });
    res.status(204).end();
  }));
  router.post('/families/:familyId/invitation', validate({ params: ids, body: { expiresInDays: Joi.number().integer().min(1).max(30).default(7) } }), wrap(async (req, res) => {
    const token = secret(); const expiresAt = new Date(Date.now() + (req.body.expiresInDays ?? 7) * 86400000);
    await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
      requireOwner(family, req.userId!); family.set({ inviteHash: hash(token), inviteExpiresAt: expiresAt }); await family.save({ session });
    });
    const url = new URL('/join', config.frontendUrl); url.hash = new URLSearchParams({ token }).toString();
    res.status(201).json({ data: { token, url: url.toString(), expiresAt } });
  }));
  router.delete('/families/:familyId/invitation', validate({ params: ids }), wrap(async (req, res) => {
    await familyWrite(req.params.familyId, req.userId!, async (family, session) => {
      requireOwner(family, req.userId!); family.set('inviteHash', undefined); family.set('inviteExpiresAt', null); await family.save({ session });
    });
    res.status(204).end();
  }));
  router.get('/invitations/:token', validate({ params: tokenParams }), wrap(async (req, res) => {
    const family = await Family.findOne({ inviteHash: hash(req.params.token), inviteExpiresAt: { $gt: new Date() } });
    if (!family) throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation is invalid, revoked or expired');
    res.json({ data: { familyId: family._id, name: family.name, expiresAt: family.inviteExpiresAt } });
  }));
  router.post('/invitations/:token/accept', validate({ params: tokenParams }), wrap(async (req, res) => {
    const family = await Family.findOneAndUpdate({ inviteHash: hash(req.params.token), inviteExpiresAt: { $gt: new Date() } }, { $addToSet: { members: req.userId }, $inc: { revision: 1 } }, { new: true });
    if (!family) throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation is invalid, revoked or expired');
    res.json({ data: family });
  }));
  return router;
}
