import { Router } from "express";
import { getBatch } from "../controllers/bulkController.js";

const router = Router();

router.get("/:id", getBatch);

export default router;
