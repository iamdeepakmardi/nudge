import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../lib/env.js";

export interface AuthUser {
  sub: string;
  email: string;
  plan: "free" | "pro" | "team";
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// const JWT_SECRET = process.env.JWT_SECRET ?? "nudge-dev-secret-change-in-prod";

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid Authorization header" });
    return;
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}
