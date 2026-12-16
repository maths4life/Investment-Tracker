import type { Request, Response, NextFunction } from 'express';

export const DEFAULT_USER_ID = 'default-profile';

declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

/**
 * Assigns the single-portfolio user scope to every API request.
 * Prevents unauthenticated header spoofing across browsers.
 */
export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  req.userId = DEFAULT_USER_ID;
  next();
}
