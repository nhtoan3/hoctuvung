import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  addFolderItems,
  addFolderPassageItem,
  deleteFolder,
  listFolders,
  removeFolderItem,
  removeFolderPassageItem,
  reorderFolderItems,
  saveFolder,
} from '../services/folderService.js';

export const folderRouter = Router();

folderRouter.get(
  '/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folders: await listFolders(req.authUser!.id) });
  })
);

folderRouter.post(
  '/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const folder = await saveFolder(req.authUser!.id, req.body);
    res.json({ folder });
  })
);

folderRouter.delete(
  '/folders/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await deleteFolder(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

folderRouter.post(
  '/folders/:id/items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folders: await addFolderItems(req.authUser!.id, req.params.id, req.body) });
  })
);

folderRouter.delete(
  '/folders/:id/items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folders: await removeFolderItem(req.authUser!.id, req.params.id, req.body) });
  })
);

// Đoạn văn luyện đọc trong folder (gắn/bỏ đoạn đã có; tạo mới qua /quiz/reading-passage + folderId).
folderRouter.post(
  '/folders/:id/passage-items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      folders: await addFolderPassageItem(req.authUser!.id, req.params.id, req.body),
    });
  })
);

folderRouter.delete(
  '/folders/:id/passage-items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      folders: await removeFolderPassageItem(req.authUser!.id, req.params.id, req.body),
    });
  })
);

// Lưu thứ tự kéo thả / sắp xếp theo ngày tạo cho widget trong folder.
folderRouter.put(
  '/folders/:id/order',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      folders: await reorderFolderItems(req.authUser!.id, req.params.id, req.body),
    });
  })
);
