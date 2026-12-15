import { UserRole } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
      };
      userId?: string;
      authSessionId?: string;
      userRole?: UserRole | string;
    }
  }
}

export {};
