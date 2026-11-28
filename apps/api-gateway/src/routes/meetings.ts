import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();

const CreateMeetingSchema = z.object({
  title: z.string().min(1, "Title is required"),
  meetingUrl: z.url("Valid meeting URL is required"),
});

// All meeting routes require a valid JWT
router.use(authMiddleware);

// GET /api/meetings?q=...&status=...
router.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "all";

  const meetings = await prisma.meeting.findMany({
    where: {
      workspace: { ownerId: req.user!.sub },
      ...(status !== "all" ? { status: status as "scheduled" | "recording" | "processing" | "completed" | "failed" } : {}),
      ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({ meetings });
});

// GET /api/meetings/search?q=... (GIN full-text search)
router.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    res.json({ meetings: [] });
    return;
  }

  const meetings = await prisma.$queryRaw`
    SELECT m.id, m.title, m."meetingUrl", m.status, m."createdAt"
    FROM "Meeting" m
    JOIN "Workspace" w ON w.id = m."workspaceId"
    WHERE w."ownerId" = ${req.user!.sub}
      AND to_tsvector('english', m.title || ' ' || coalesce(m."aiSummary", ''))
          @@ plainto_tsquery('english', ${q})
    ORDER BY m."createdAt" DESC
    LIMIT 50
  `;

  res.json({ meetings });
});

// GET /api/meetings/:id
router.get("/:id", async (req, res) => {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: req.params.id,
      workspace: { ownerId: req.user!.sub },
    },
    include: {
      participants: true,
      actionItems: true,
    },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  res.json({ meeting });
});

// POST /api/meetings
router.post("/", validateBody(CreateMeetingSchema), async (req, res) => {
  const { title, meetingUrl } = req.body as z.infer<typeof CreateMeetingSchema>;

  const workspace = await prisma.workspace.findFirst({
    where: { ownerId: req.user!.sub },
  });

  if (!workspace) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }

  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: workspace.id,
      title,
      meetingUrl,
    },
  });

  res.status(201).json({ meeting });
});

export default router;
