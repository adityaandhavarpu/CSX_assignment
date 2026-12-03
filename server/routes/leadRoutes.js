import { Router } from "express";
import multer from "multer";
import { uploadBulk } from "../controllers/bulkController.js";

// CSV held in memory (no disk writes); 5 MB cap guards against huge uploads.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = Router();

router.post("/bulk", upload.single("file"), uploadBulk);

export default router;
