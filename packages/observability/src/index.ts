import http, { type IncomingMessage, type ServerResponse } from "node:http";
import pino, { type Logger } from "pino";
import client from "prom-client";

export interface ObservabilityOptions {
  serviceName: string;
  environment?: string;
  collectDefaultMetrics?: boolean;
}

export interface ExpressLikeRequest {
  method: string;
  path: string;
  baseUrl?: string;
  route?: { path?: string };
}

function normalizeMetricPath(req: ExpressLikeRequest): string {
  if (req.route?.path) {
    return `${req.baseUrl ?? ""}${req.route.path}`;
  }
  return req.path
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

export interface ExpressLikeResponse {
  statusCode: number;
  on(event: string, listener: () => void): void;
  set(field: string, value: string): void;
  end(chunk?: string): void;
  status(code: number): { json(body: unknown): void };
}

export type ExpressNextFunction = (err?: unknown) => void;

export interface ServiceObservability {
  serviceName: string;
  logger: Logger;
  registry: client.Registry;
  httpDuration: client.Histogram<"method" | "path" | "status">;
  eventsProcessed: client.Counter<"subject" | "status">;
  errorsTotal: client.Counter<"type">;
  captureError: (err: unknown, context?: Record<string, unknown>) => void;
  recordEvent: (subject: string, status: "ok" | "error") => void;
  metricsText: () => Promise<string>;
  metricsContentType: string;
  expressMetricsMiddleware: () => (
    req: ExpressLikeRequest,
    res: ExpressLikeResponse,
    next: ExpressNextFunction
  ) => void;
  expressMetricsHandler: () => (_req: ExpressLikeRequest, res: ExpressLikeResponse) => Promise<void>;
  expressErrorHandler: () => (
    err: Error,
    _req: ExpressLikeRequest,
    res: ExpressLikeResponse,
    _next: ExpressNextFunction
  ) => void;
  handleNodeHttpObservability: (
    req: IncomingMessage,
    res: ServerResponse,
    healthPayload?: () => Record<string, unknown>
  ) => Promise<boolean>;
  startObservabilityServer: (
    port: number,
    healthPayload?: () => Record<string, unknown>
  ) => http.Server;
}

export function createLogger(serviceName: string): Logger {
  return pino({ name: serviceName });
}

export function initObservability(options: ObservabilityOptions): ServiceObservability {
  const {
    serviceName,
    collectDefaultMetrics = true,
  } = options;

  const logger = pino({ name: serviceName });

  const registry = client.register;
  registry.setDefaultLabels({ service: serviceName });

  if (collectDefaultMetrics && !registry.getSingleMetric("process_cpu_user_seconds_total")) {
    client.collectDefaultMetrics({ register: registry });
  }

  const httpDuration =
    (registry.getSingleMetric("http_request_duration_seconds") as
      | client.Histogram<"method" | "path" | "status">
      | undefined) ??
    new client.Histogram({
      name: "http_request_duration_seconds",
      help: "Duration of HTTP requests in seconds",
      labelNames: ["method", "path", "status"],
      registers: [registry],
    });

  const eventsProcessed =
    (registry.getSingleMetric("motivecho_events_total") as
      | client.Counter<"subject" | "status">
      | undefined) ??
    new client.Counter({
      name: "motivecho_events_total",
      help: "Total domain events processed by service",
      labelNames: ["subject", "status"],
      registers: [registry],
    });

  const errorsTotal =
    (registry.getSingleMetric("motivecho_errors_total") as
      | client.Counter<"type">
      | undefined) ??
    new client.Counter({
      name: "motivecho_errors_total",
      help: "Total captured errors by type",
      labelNames: ["type"],
      registers: [registry],
    });

  function captureError(err: unknown, context?: Record<string, unknown>): void {
    const errorType = err instanceof Error ? err.name : "UnknownError";
    errorsTotal.inc({ type: errorType });
    logger.error({ err, ...context }, "captured error");
  }

  function recordEvent(subject: string, status: "ok" | "error"): void {
    eventsProcessed.inc({ subject, status });
  }

  async function metricsText(): Promise<string> {
    return registry.metrics();
  }

  function expressMetricsMiddleware() {
    return (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressNextFunction): void => {
      const end = httpDuration.startTimer({ method: req.method });
      res.on("finish", () => {
        end({ path: normalizeMetricPath(req), status: String(res.statusCode) });
      });
      logger.info({ method: req.method, path: req.path }, "incoming request");
      next();
    };
  }

  function expressMetricsHandler() {
    return async (_req: ExpressLikeRequest, res: ExpressLikeResponse): Promise<void> => {
      try {
        res.set("Content-Type", registry.contentType);
        res.end(await registry.metrics());
      } catch (err) {
        captureError(err, { handler: "expressMetricsHandler" });
        res.status(500).json({ error: "Failed to collect metrics" });
      }
    };
  }

  function expressErrorHandler() {
    return (
      err: Error,
      req: ExpressLikeRequest,
      res: ExpressLikeResponse,
      _next: ExpressNextFunction
    ): void => {
      captureError(err, { method: req.method, path: req.path });
      res.status(500).json({ error: "Internal server error" });
    };
  }

  async function handleNodeHttpObservability(
    req: IncomingMessage,
    res: ServerResponse,
    healthPayload?: () => Record<string, unknown>
  ): Promise<boolean> {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          service: serviceName,
          ...(healthPayload ? healthPayload() : {}),
        })
      );
      return true;
    }
    if (req.method === "GET" && path === "/metrics") {
      res.writeHead(200, { "Content-Type": registry.contentType });
      res.end(await registry.metrics());
      return true;
    }
    return false;
  }

  function startObservabilityServer(
    port: number,
    healthPayload?: () => Record<string, unknown>
  ): http.Server {
    const server = http.createServer((req, res) => {
      void handleNodeHttpObservability(req, res, healthPayload)
        .then((handled) => {
          if (!handled) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Not found" }));
          }
        })
        .catch((err) => {
          captureError(err, { handler: "observabilityServer" });
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Internal server error" }));
          }
        });
    });
    server.listen(port, () => {
      logger.info({ port }, "observability HTTP server listening");
    });
    return server;
  }

  return {
    serviceName,
    logger,
    registry,
    httpDuration,
    eventsProcessed,
    errorsTotal,
    captureError,
    recordEvent,
    metricsText,
    metricsContentType: registry.contentType,
    expressMetricsMiddleware,
    expressMetricsHandler,
    expressErrorHandler,
    handleNodeHttpObservability,
    startObservabilityServer,
  };
}
