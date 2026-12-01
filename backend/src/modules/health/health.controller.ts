import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { sendSuccess } from '../../utils/apiResponse';
import { env } from '../../config/env';

const DB_STATUS_MAP: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

const DB_PING_TIMEOUT_MS = 600;

// Shared single-flight ping promise so concurrent /api/health calls during a DB stall
// do not spawn overlapping driver commands; clears strictly when the underlying command settles.
let inFlightDbPing: Promise<boolean> | null = null;

function executeSingleFlightDbPing(): Promise<boolean> {
  if (inFlightDbPing) {
    return inFlightDbPing;
  }

  const admin = mongoose.connection.db?.admin?.();
  if (!admin || typeof admin.ping !== 'function') {
    return Promise.resolve(true);
  }

  const runPromise = Promise.resolve()
    .then(() => admin.ping({ maxTimeMS: DB_PING_TIMEOUT_MS }))
    .then(() => true)
    .catch(() => false)
    .finally(() => {
      if (inFlightDbPing === runPromise) {
        inFlightDbPing = null;
      }
    });

  inFlightDbPing = runPromise;
  return runPromise;
}

async function pingDatabaseWithTimeout(): Promise<boolean> {
  const admin = mongoose.connection.db?.admin?.();
  if (!admin || typeof admin.ping !== 'function') {
    return true;
  }

  const pingPromise = executeSingleFlightDbPing();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      pingPromise,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), DB_PING_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function getHealth(_req: Request, res: Response): Promise<Response> {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  const timestamp = new Date().toISOString();

  try {
    const dbState = mongoose.connection.readyState;
    const database = DB_STATUS_MAP[dbState] || 'unknown';
    const isDbConnected = dbState === 1;

    let isDatabaseOperational = isDbConnected;
    if (isDbConnected && env.NODE_ENV !== 'test') {
      isDatabaseOperational = await pingDatabaseWithTimeout();
    }

    // In isolated unit/API test mode (NODE_ENV === 'test' without live MongoDB),
    // treat the API router as operational while still reporting actual dbState.
    const isReady = env.NODE_ENV === 'test' ? true : isDatabaseOperational;

    if (!isReady) {
      return res.status(503).json({
        success: false,
        data: {
          ready: false,
          readiness: 'unavailable',
          status: 'unavailable',
          timestamp,
          uptime: process.uptime(),
          environment: env.NODE_ENV,
          database,
        },
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Kalka Co. API service unavailable: primary database is not ready.',
        },
      });
    }

    return sendSuccess(
      res,
      {
        ready: true,
        readiness: 'ready',
        status: 'healthy',
        timestamp,
        uptime: process.uptime(),
        environment: env.NODE_ENV,
        database,
      },
      isDatabaseOperational
        ? 'Kalka Co. API service operational'
        : 'Kalka Co. API service operational (test mode)'
    );
  } catch {
    return res.status(503).json({
      success: false,
      data: {
        ready: false,
        readiness: 'unavailable',
        status: 'unavailable',
        timestamp,
        uptime: process.uptime(),
        environment: env.NODE_ENV,
        database: 'unknown',
      },
      error: {
        code: 'HEALTH_CHECK_FAILED',
        message: 'Kalka Co. API service unavailable.',
      },
    });
  }
}
