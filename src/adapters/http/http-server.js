/**
 * HTTP Server
 * Thin dispatcher that routes requests to modular routers
 */

import { createServer } from 'node:http';
import { createAuthRouter } from '../../domains/auth/auth.routes.js';
import { createBaselineRouter } from '../../domains/baselines/baseline.routes.js';
import { createConfigRouter } from '../../domains/config/config.routes.js';
// Routers
import { createHealthRouter } from '../../domains/diagnostics/health.routes.js';
import { createProjectsRouter } from '../../domains/projects/projects.routes.js';
import { createDashboardRouter } from '../../domains/reports/dashboard.routes.js';
import { createEventsRouter } from '../../domains/reports/events.routes.js';
import { createAssetsRouter } from '../../domains/reports/report-assets.routes.js';
import { createScreenshotRouter } from '../../domains/screenshots/screenshot.routes.js';
import {
  captureRecovery,
  captureWarning,
  handleCaptureAuth,
  newCaptureToken,
} from '../../shared/capture-session.js';
import * as output from '../../shared/output.js';
import { createCloudProxyRouter } from './cloud-proxy.js';
// Middleware
import { corsMiddleware, isLoopbackHost } from './middleware/cors.js';
import { sendError } from './middleware/response.js';

export const createHttpServer = (port, screenshotHandler, services = {}) => {
  let server = null;
  let captureToken;
  let rejected = 0;
  let getCaptureWarning = () => captureWarning(rejected);
  let warningListeners = new Set();
  function rejectCapture() {
    rejected++;
    // The dashboard needs one notification per session, even before a report exists.
    if (rejected === 1) {
      if (services.daemon) output.error(getCaptureWarning().message);
      for (let notify of warningListeners) notify(captureRecovery);
      warningListeners.clear();
    }
  }
  const defaultBuildId = services.buildId || null;

  // Extract services
  const { configService, authService, projectService, tddService, workingDir } =
    services;

  // Create router context
  const routerContext = {
    getCaptureWarning,
    onCaptureWarning(notify) {
      if (rejected) notify(captureRecovery);
      else warningListeners.add(notify);
      return () => warningListeners.delete(notify);
    },
    port,
    screenshotHandler,
    defaultBuildId,
    configService,
    authService,
    projectService,
    tddService,
    workingDir: workingDir || process.cwd(),
    apiUrl: 'https://app.vizzly.dev',
  };

  // Initialize routers
  const routers = [
    createHealthRouter(routerContext),
    createAssetsRouter(routerContext),
    createScreenshotRouter(routerContext),
    createBaselineRouter(routerContext),
    createConfigRouter(routerContext),
    createAuthRouter(routerContext),
    createProjectsRouter(routerContext),
    createCloudProxyRouter(routerContext),
    createEventsRouter(routerContext), // SSE for real-time updates
    createDashboardRouter(routerContext), // Catch-all for SPA routes - must be last
  ];

  const handleRequest = async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (
      !isLoopbackHost(req.headers.host?.toLowerCase(), req.socket.localPort)
    ) {
      sendError(res, 403, 'Host is not allowed');
      return;
    }

    if (
      !req.url.startsWith('/') ||
      req.url.startsWith('//') ||
      req.url.includes('\\')
    ) {
      sendError(res, 400, 'Invalid request path');
      return;
    }
    const parsedUrl = new URL(req.url, 'http://localhost');
    const pathname = parsedUrl.pathname;
    if (corsMiddleware(req, res, pathname)) return;
    if (handleCaptureAuth(req, res, pathname, captureToken, rejectCapture))
      return;

    // Try each router in order
    for (const router of routers) {
      try {
        const handled = await router(req, res, pathname, parsedUrl);
        if (handled) {
          return;
        }
      } catch (error) {
        output.debug('server', `router error: ${pathname}`, {
          error: error.message,
        });
        sendError(res, 500, 'Internal server error');
        return;
      }
    }

    // No router handled the request
    sendError(res, 404, 'Not found');
  };

  const start = () => {
    return new Promise((resolve, reject) => {
      rejected = 0;
      captureToken = newCaptureToken();
      server = createServer(async (req, res) => {
        try {
          await handleRequest(req, res);
        } catch (error) {
          output.debug('server', 'error', { error: error.message });
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Internal server error' }));
        }
      });

      server.listen(port, '127.0.0.1', error => {
        if (error) {
          reject(error);
        } else {
          // Don't log here - let the caller handle success logging via onServerReady callback
          // This prevents duplicate "listening on" messages
          resolve();
        }
      });

      server.on('error', error => {
        if (error.code === 'EADDRINUSE') {
          reject(
            new Error(
              `Port ${port} is already in use. Try a different port with --port.`
            )
          );
        } else {
          reject(error);
        }
      });
    });
  };

  const stop = () => {
    if (server) {
      return new Promise(resolve => {
        // Close all keep-alive connections immediately (Node 18.2+)
        if (server.closeAllConnections) {
          server.closeAllConnections();
        }
        server.close(() => {
          server = null;
          captureToken = null;
          warningListeners.clear();
          // Print after the child finishes so test output can't bury the fix.
          let warning = getCaptureWarning();
          if (warning && !services.daemon) output.error(warning.message);
          resolve();
        });
      });
    }
    return Promise.resolve();
  };

  /**
   * Finish build - flush any pending background operations
   * Call this before finalizing a build to ensure all uploads complete
   */
  const finishBuild = async _buildId => {
    // Flush screenshot handler if it has a flush method (API mode)
    if (screenshotHandler?.flush) {
      const stats = await screenshotHandler.flush();
      if (stats.uploaded > 0 || stats.failed > 0) {
        output.debug('upload', 'flushed', {
          uploaded: stats.uploaded,
          failed: stats.failed,
        });
      }
      return stats;
    }

    return null;
  };

  return {
    start,
    stop,
    finishBuild,
    getServer: () => server,
    getCaptureWarning,
    getCaptureToken: () => captureToken,
  };
};
