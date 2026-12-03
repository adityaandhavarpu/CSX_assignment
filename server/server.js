import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import prisma from "./config/prisma.js";
import ingestRoutes from "./routes/ingestRoutes.js";
import leadRoutes from "./routes/leadRoutes.js";
import batchRoutes from "./routes/batchRoutes.js";
import settingsRoutes from "./routes/settingsRoutes.js";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok", db: "connected", time: new Date().toISOString() });
  } catch {
    res.status(500).json({ status: "error", db: "error" });
  }
});

app.use("/api/ingest", ingestRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/batches", batchRoutes);
app.use("/api/settings", settingsRoutes);

// 404 + central error handler (Express 5 forwards async errors here)
app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, _req, res, _next) => {
  console.error("[error]", err);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  process.exit(0);
});