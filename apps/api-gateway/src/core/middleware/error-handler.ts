import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors.js";

export function createErrorHandler(
  fallbackHandler: (err: Error, req: Request, res: Response, next: NextFunction) => void
) {
  return (err: Error, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.extra ?? {}),
      });
      return;
    }
    fallbackHandler(err, req, res, next);
  };
}
