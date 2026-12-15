import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../../config/logger.js";

export class AppError extends Error {
  public statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
  }
}

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  logger.error({ statusCode: err.statusCode || (err instanceof ZodError ? 400 : 500) }, "API request failed");

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ 
      error: err.message,
      details: (err as any).details 
    });
  }

  if (err instanceof ZodError) {
    const errorMessages = err.errors.map((e) => e.message).filter(Boolean);
    const firstMessage = errorMessages[0] || "Validation failed";
    const combinedMessage = errorMessages.join(". ");

    return res.status(400).json({
      error: firstMessage,
      message: firstMessage,
      fullError: combinedMessage,
      details: err.errors.map((e) => ({
        path: e.path.join("."),
        message: e.message,
      })),
    });
  }

  if (err.name === "SyntaxError" && "body" in err) {
    return res.status(400).json({ error: "Malformed JSON in request body" });
  }

  if (err.type==="entity.too.large" || err.code==="LIMIT_FILE_SIZE" || err.code==="LIMIT_FIELD_VALUE") {
    return res.status(413).json({error:"Request exceeds the permitted size."});
  }
  if (err.type==="encoding.unsupported") return res.status(415).json({error:"Unsupported request encoding."});
  const statusCode = err.statusCode || 500;
  let message = err.message;

  // Only classify connection failures as database outages; Prisma validation errors
  // can indicate stale generated clients or invalid query data.
  const lowerMsg = (message || "").toLowerCase();
  const databaseErrorCodes = new Set([
    "P1000",
    "P1001",
    "P1002",
    "P1003",
    "P1008",
    "P1010",
    "P1011",
    "P1017",
    "P2024",
  ]);
  const isDbError =
    (typeof err.code === "string" && databaseErrorCodes.has(err.code)) ||
    lowerMsg.includes("connection closed") || 
    lowerMsg.includes("closed the connection") || 
    lowerMsg.includes("can't reach database") ||
    lowerMsg.includes("connection refused") ||
    lowerMsg.includes("timed out fetching a new connection");

  if (isDbError) {
    message = "Database is temporarily unreachable. Please try again in a few moments.";
  } else if (process.env.NODE_ENV === "production") {
    message = "Internal Server Error";
  }

  res.status(statusCode).json({ error: message });
};
