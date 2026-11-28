import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import pino from "pino";
import authRoutes from "./routes/auth.js";
import meetingRoutes from "./routes/meetings.js";

const logger = pino({ name: "api-gateway" });
const app = express();
const PORT = Number(process.env.PORT ?? 4000);

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
    credentials: true,
  })
);
app.use(express.json());

// Rate limit: 100 requests per minute per IP
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Request logging
app.use((req, _res, next) => {
  logger.info({ method: req.method, path: req.path }, "incoming request");
  next();
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});

app.use("/auth", authRoutes);
app.use("/api/meetings", meetingRoutes);

app.listen(PORT, () => {
  logger.info(`API Gateway listening on http://localhost:${PORT}`);
});
