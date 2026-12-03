import { Router } from "express";
import multer from "multer";
import { uploadBulk } from "../controllers/bulkController.js";
import {
  listLeads,
  getLead,
  updateLead,
  approveLead,
  rejectLead,
  retryWebhook,
  exportLeads,
} from "../controllers/leadController.js";

// CSV held in memory (no disk writes); 5 MB cap guards against huge uploads.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = Router();

// Specific paths must be declared before the "/:id" param route.
router.get("/export", exportLeads);
router.post("/bulk", upload.single("file"), uploadBulk);

router.get("/", listLeads);
router.get("/:id", getLead);
router.patch("/:id", updateLead);
router.post("/:id/approve", approveLead);
router.post("/:id/reject", rejectLead);
router.post("/:id/retry-webhook", retryWebhook);

export default router;
