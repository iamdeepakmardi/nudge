import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import type { Queue } from "bullmq";
import type { initObservability } from "@motivecho/observability";
import { env } from "./env.js";
import { authMiddleware, requireAdminMiddleware } from "./middleware/auth.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { createRateLimitMiddleware } from "./middleware/rate-limit.js";
import authRoutes from "../modules/auth/auth.routes.js";
import billingRoutes from "../modules/billing/billing.routes.js";
import calendarRoutes from "../modules/calendar/calendar.routes.js";
import integrationRoutes from "../modules/integrations/integrations.routes.js";
import meetingRoutes from "../modules/meetings/index.js";
import seriesRoutes from "../modules/series/series.routes.js";
import workspaceRoutes from "../modules/workspaces/workspaces.routes.js";

type Observability = ReturnType<typeof initObservability>;

export function createApp(obs: Observability): {
  app: Express;
  mountBullBoard: (queue: Queue) => boolean;
} {
  const app = express();
  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "25mb" }));
  app.use(createRateLimitMiddleware());
  app.use(obs.expressMetricsMiddleware());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "api-gateway" });
  });

  app.get("/metrics", obs.expressMetricsHandler());

  app.use("/auth", authRoutes);
  app.use("/api/meetings", meetingRoutes);
  app.use("/api/calendar", calendarRoutes);
  app.use("/api/integrations", integrationRoutes);
  app.use("/api/billing", billingRoutes);
  app.use("/api/workspaces", workspaceRoutes);
  app.use("/api/series", seriesRoutes);

  const bullBoardRouter = express.Router();
  let bullBoardMounted = false;
  app.use("/admin/queues", authMiddleware, requireAdminMiddleware, (req, res, next) => {
    if (!bullBoardMounted) {
      res.status(503).json({ error: "Bull Board unavailable (Redis offline)" });
      return;
    }
    bullBoardRouter(req, res, next);
  });

  const mountBullBoard = (queue: Queue): boolean => {
    if (bullBoardMounted) return false;
    const serverAdapter = new ExpressAdapter();
    serverAdapter.setBasePath("/admin/queues");
    createBullBoard({
      queues: [new BullMQAdapter(queue)],
      serverAdapter,
    });
    bullBoardRouter.use(serverAdapter.getRouter());
    bullBoardMounted = true;
    return true;
  };

  // Global error handler — handles AppError and delegates unexpected errors to observability
  app.use(
    createErrorHandler(
      obs.expressErrorHandler() as (
        err: Error,
        req: Request,
        res: Response,
        next: NextFunction
      ) => void
    )
  );

  return { app, mountBullBoard };
}
