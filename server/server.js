import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import prisma from "./config/prisma.js";
// Routes get imported here as we build them:
// import ingestRoutes from "./routes/ingestRoutes.js";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json());

// Mounted as we build each phase:
// app.use("/api/ingest", ingestRoutes);

app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok", db: "connected", time: new Date().toISOString() });
  } catch {
    res.status(500).json({ status: "error", db: "error" });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  process.exit(0);
});