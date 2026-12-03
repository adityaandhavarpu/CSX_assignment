import { Router } from "express";
import { ingestLead } from "../controllers/ingestController.js";

const router = Router();

router.post("/", ingestLead);

export default router;
