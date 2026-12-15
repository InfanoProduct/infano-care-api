import type { Request, Response, NextFunction } from "express";

// Log route templates only. URLs, parameters and payloads can contain private data.
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  if (req.path === "/health" || req.path.startsWith("/uploads/")) return next();
  const start = Date.now();
  res.once("finish", () => {
    console.log(JSON.stringify({
      at: new Date().toISOString(),
      method: req.method,
      route: req.route?.path ?? "unmatched",
      status: res.statusCode,
      durationMs: Date.now() - start,
    }));
  });
  next();
}
