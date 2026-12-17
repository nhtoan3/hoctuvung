import { Router } from 'express';
import { AuthedRequest, requireAdmin } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  deleteManagedUserByAdmin,
  getAdminOverview,
  getAdminReport,
  getAdminStats,
  listManagedUsers,
  saveManagedUserFromBody,
} from '../services/adminService.js';

export const adminRouter = Router();

adminRouter.get(
  '/admin/users',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ users: await listManagedUsers(req.authUser!.id) });
  })
);

adminRouter.post(
  '/admin/users',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const user = await saveManagedUserFromBody(req.authUser!.id, req.body);
    res.json({ user });
  })
);

adminRouter.delete(
  '/admin/users/:id',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    await deleteManagedUserByAdmin(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

adminRouter.get(
  '/admin/overview',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getAdminOverview(req.authUser!.id));
  })
);

adminRouter.get(
  '/admin/stats',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getAdminStats(req.authUser!.id, req.query as Record<string, unknown>));
  })
);

adminRouter.get(
  '/admin/report',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getAdminReport(req.authUser!.id, req.query as Record<string, unknown>));
  })
);
