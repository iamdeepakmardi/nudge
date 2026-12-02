import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import client from "prom-client";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";
import {
  markMeetingFailed,
  runAiAnalysisAndPersist,
  type AnalyzeJobPayload,
} from "../services/ai-analysis.service.js";
import { checkUserQuota } from "../services/billing.service.js";
import { botServiceClient } from "../services/bot.service.js";
import {
  extractMeetingUrl,
  fetchUpcomingGoogleCalendarEvents,
  getValidGoogleAccessToken,
  isExternalCalendarEvent,
} from "../routes/calendar/oauth.js";

const QUEUE_NAME = "meeting-analysis";
const SCHEDULER_QUEUE_NAME = "series-scheduler";

let connection: Redis | null = null;
let analysisQueue: Queue<AnalyzeJobPayload> | null = null;
let analysisWorker: Worker<AnalyzeJobPayload> | null = null;
let seriesSchedulerQueue: Queue | null = null;
let seriesSchedulerWorker: Worker | null = null;
let queueReady = false;
let queueMetricsInitialized = false;

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedDateParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    dayOfWeek: parts.weekday ? (WEEKDAY_MAP[parts.weekday] ?? -1) : -1,
    timeOfDay: `${parts.hour}:${parts.minute}`,
  };
}

export async function runScheduledSeriesAutoJoin(logger: Logger): Promise<void> {
  const now = new Date();
  const activeSeries = await prisma.meetingSeries.findMany({
    where: { active: true, autoJoin: true },
    include: {
      workspace: { select: { botName: true, botConsentMessage: true } },
    },
  });

  for (const series of activeSeries) {
    try {
      const nowParts = getZonedDateParts(now, series.timezone);
      if (!series.daysOfWeek.includes(nowParts.dayOfWeek)) continue;
      if (series.timeOfDay !== nowParts.timeOfDay) continue;

      if (series.lastTriggeredAt) {
        const lastParts = getZonedDateParts(series.lastTriggeredAt, series.timezone);
        if (lastParts.dateKey === nowParts.dateKey) continue;
      }

      const claimed = await prisma.meetingSeries.updateMany({
        where: { id: series.id, lastTriggeredAt: series.lastTriggeredAt },
        data: { lastTriggeredAt: now },
      });
      if (claimed.count === 0) continue;

      const quota = await checkUserQuota(series.createdById, { requireMeetingSlot: true });
      if (!quota.allowed) {
        logger.warn(
          { seriesId: series.id, userId: series.createdById, reason: quota.reason },
          "Skipping scheduled auto-join due to user quota"
        );
        continue;
      }

      const meeting = await prisma.meeting.create({
        data: {
          workspaceId: series.workspaceId,
          seriesId: series.id,
          occurrenceDate: now,
          title: series.title,
          meetingUrl: series.meetingUrl,
        },
      });

      await botServiceClient.joinMeeting({
        meetingId: meeting.id,
        meetingUrl: meeting.meetingUrl,
        workspaceId: meeting.workspaceId,
        ...(series.workspace.botName ? { botName: series.workspace.botName } : {}),
        ...(series.workspace.botConsentMessage
          ? { consentMessage: series.workspace.botConsentMessage }
          : {}),
        autoRecord: true,
      });

      logger.info(
        { seriesId: series.id, meetingId: meeting.id },
        "Scheduled auto-join dispatched bot for recurring series"
      );
    } catch (err) {
      logger.error({ err, seriesId: series.id }, "Scheduled auto-join failed for series");
    }
  }
}

export async function runCalendarAutoJoin(logger: Logger): Promise<void> {
  const connections = await prisma.calendarConnection.findMany({
    include: {
      user: {
        select: {
          id: true,
          email: true,
          workspaces: {
            where: { autoJoinRule: { not: "manual" } },
            select: {
              id: true,
              autoJoinRule: true,
              botName: true,
              botConsentMessage: true,
            },
          },
        },
      },
    },
  });

  for (const conn of connections) {
    if (conn.user.workspaces.length === 0) continue;

    try {
      const token = await getValidGoogleAccessToken(conn.userId);
      if (!token) continue;

      const events = await fetchUpcomingGoogleCalendarEvents(token, 5);
      for (const ev of events) {
        const meetingUrl = extractMeetingUrl(ev);
        const startStr = ev.start?.dateTime;
        if (!meetingUrl || !startStr) continue;

        for (const ws of conn.user.workspaces) {
          if (ws.autoJoinRule === "external_only" && !isExternalCalendarEvent(ev, conn.user.email)) {
            continue;
          }

          const existing = await prisma.meeting.findUnique({
            where: {
              workspaceId_calendarEventId: {
                workspaceId: ws.id,
                calendarEventId: ev.id,
              },
            },
            select: { id: true },
          });
          if (existing) continue;

          const quota = await checkUserQuota(conn.userId, { requireMeetingSlot: true });
          if (!quota.allowed) {
            logger.warn(
              { userId: conn.userId, workspaceId: ws.id, eventId: ev.id, reason: quota.reason },
              "Skipping calendar auto-join due to user quota"
            );
            continue;
          }

          let meetingId: string;
          try {
            const meeting = await prisma.meeting.create({
              data: {
                workspaceId: ws.id,
                calendarEventId: ev.id,
                occurrenceDate: new Date(startStr),
                title: ev.summary?.trim() || "Calendar Meeting",
                meetingUrl,
              },
            });
            meetingId = meeting.id;
          } catch (createErr: unknown) {
            if (
              typeof createErr === "object" &&
              createErr !== null &&
              "code" in createErr &&
              (createErr as { code?: string }).code === "P2002"
            ) {
              continue;
            }
            throw createErr;
          }

          await botServiceClient.joinMeeting({
            meetingId,
            meetingUrl,
            workspaceId: ws.id,
            ...(ws.botName ? { botName: ws.botName } : {}),
            ...(ws.botConsentMessage ? { consentMessage: ws.botConsentMessage } : {}),
            autoRecord: true,
          });

          logger.info(
            { workspaceId: ws.id, meetingId, calendarEventId: ev.id },
            "Calendar auto-join dispatched bot for upcoming event"
          );
        }
      }
    } catch (err) {
      logger.error({ err, userId: conn.userId }, "Calendar auto-join check failed for user");
    }
  }
}

export function isMeetingQueueReady(): boolean {
  return queueReady && analysisQueue !== null;
}

export function getRedisClient(): Redis | null {
  return queueReady && connection ? connection : null;
}

export function getAnalysisQueue(): Queue<AnalyzeJobPayload> | null {
  return queueReady && analysisQueue ? analysisQueue : null;
}

export function initQueueMetrics(registry: client.Registry): void {
  if (queueMetricsInitialized) return;
  queueMetricsInitialized = true;

  new client.Gauge({
    name: "bull_queue_depth",
    help: "Number of jobs in BullMQ meeting-analysis queue by state",
    labelNames: ["state"] as const,
    registers: [registry],
    async collect() {
      const states = ["waiting", "active", "failed", "delayed"] as const;
      if (!analysisQueue || !queueReady) {
        for (const state of states) {
          this.set({ state }, 0);
        }
        return;
      }
      try {
        const counts = await analysisQueue.getJobCounts(...states);
        for (const state of states) {
          this.set({ state }, counts[state] ?? 0);
        }
      } catch {
        // Ignore transient Redis errors during metrics scrape
      }
    },
  });
}

export async function initMeetingQueue(logger: Logger): Promise<void> {
  try {
    connection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    connection.on("ready", () => {
      queueReady = true;
    });
    connection.on("error", (err) => {
      queueReady = false;
      logger.warn({ err: err.message }, "Redis connection warning in api-gateway");
    });

    await connection.connect();

    analysisQueue = new Queue<AnalyzeJobPayload>(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: true,
      },
    });

    analysisWorker = new Worker<AnalyzeJobPayload>(
      QUEUE_NAME,
      async (job) => {
        await runAiAnalysisAndPersist(job.data);
        logger.info({ jobId: job.id, meetingId: job.data.meetingId }, "completed BullMQ meeting analysis");
      },
      { connection }
    );

    analysisWorker.on("failed", async (job, err) => {
      logger.error({ jobId: job?.id, meetingId: job?.data.meetingId, err }, "BullMQ meeting analysis failed");
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        await markMeetingFailed(job.data.meetingId).catch((dbErr) =>
          logger.error({ dbErr, meetingId: job.data.meetingId }, "failed to mark meeting as failed")
        );
      }
    });

    seriesSchedulerQueue = new Queue(SCHEDULER_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: 20,
      },
    });

    await seriesSchedulerQueue.upsertJobScheduler(
      "recurring-series-auto-join",
      { pattern: "* * * * *" },
      { name: "check-recurring-series" }
    );

    seriesSchedulerWorker = new Worker(
      SCHEDULER_QUEUE_NAME,
      async () => {
        await runScheduledSeriesAutoJoin(logger);
        await runCalendarAutoJoin(logger);
      },
      { connection }
    );

    seriesSchedulerWorker.on("failed", (job, err) => {
      logger.error({ jobId: job?.id, err }, "BullMQ series-scheduler job failed");
    });

    queueReady = true;
    logger.info({ redisUrl: env.REDIS_URL }, "api-gateway BullMQ meeting-analysis queue ready");
  } catch (err) {
    queueReady = false;
    logger.warn({ err }, "Redis not reachable — api-gateway BullMQ queue disabled");
  }
}

export async function enqueueMeetingAnalysis(payload: AnalyzeJobPayload): Promise<boolean> {
  if (!isMeetingQueueReady() || !analysisQueue) return false;
  await analysisQueue.add("analyze-meeting", payload);
  return true;
}

export async function closeMeetingQueue(): Promise<void> {
  await seriesSchedulerWorker?.close();
  await seriesSchedulerQueue?.close();
  await analysisWorker?.close();
  await analysisQueue?.close();
  connection?.disconnect();
  queueReady = false;
}
