/**
 * Screenshot Server Operations - I/O operations with dependency injection
 *
 * Each operation takes its dependencies as parameters for testability.
 */

import { isLoopbackHost } from '../../adapters/http/middleware/cors.js';
import { parseJsonBody } from '../../adapters/http/middleware/json-parser.js';
import { handleCaptureAuth } from '../../shared/capture-session.js';
import {
  extractScreenshotData,
  getEffectiveBuildId,
} from './screenshot.normalizers.js';
import {
  buildBadRequestResponse,
  buildInternalErrorResponse,
  buildNotFoundResponse,
  buildSuccessResponse,
} from './screenshot.serializers.js';
import { validateScreenshotRequest } from './screenshot.validations.js';
import {
  buildServerListenOptions,
  buildServerStartedMessage,
  buildServerStoppedMessage,
} from './screenshot-server-options.js';

export let maxScreenshotRequestBytes = 64 * 1024 * 1024;

// ============================================================================
// Request Handling
// ============================================================================

/**
 * Handle incoming HTTP request
 * @param {Object} options - Options
 * @param {Object} options.req - HTTP request
 * @param {Object} options.res - HTTP response
 * @param {Object} options.deps - Dependencies
 * @param {Object} options.deps.buildManager - Build manager for screenshot storage
 * @param {Function} options.deps.createError - Error factory
 * @param {Object} options.deps.output - Output utilities
 */
export async function handleRequest({ req, res, deps }) {
  let { buildManager, output } = deps;

  if (
    !isLoopbackHost(req.headers.host?.toLowerCase(), req.socket.localPort) ||
    req.headers.origin ||
    req.headers['sec-fetch-site']
  ) {
    sendResponse(res, {
      status: 403,
      body: { error: 'Browser origin or host is not allowed' },
    });
    return;
  }

  if (handleCaptureAuth(req, res, req.url, deps.captureToken)) return;
  // Check if this is a screenshot endpoint
  if (!isScreenshotEndpoint(req.method, req.url)) {
    let response = buildNotFoundResponse();
    sendResponse(res, response);
    return;
  }

  try {
    // Parse request body
    let body = await parseJsonBody(req, maxScreenshotRequestBytes);

    // Validate required fields
    let validation = validateScreenshotRequest(body);
    if (!validation.valid) {
      let response = buildBadRequestResponse(validation.error);
      sendResponse(res, response);
      return;
    }

    // Process screenshot
    let effectiveBuildId = getEffectiveBuildId(body.buildId);
    let screenshotData = extractScreenshotData(body);

    await buildManager.addScreenshot(effectiveBuildId, screenshotData);

    let response = buildSuccessResponse();
    sendResponse(res, response);
  } catch (error) {
    if (error.code === 'BODY_TOO_LARGE') {
      sendResponse(res, { status: 413, body: { error: error.message } });
      return;
    }
    output.error('Failed to process screenshot:', error);
    let response = buildInternalErrorResponse();
    sendResponse(res, response);
  }
}

/**
 * Send response to client
 * @param {Object} res - HTTP response
 * @param {{ status: number, body: Object }} response - Response data
 */
function sendResponse(res, response) {
  res.statusCode = response.status;
  res.end(JSON.stringify(response.body));
}

// ============================================================================
// Server Lifecycle
// ============================================================================

/**
 * Start the HTTP server
 * @param {Object} options - Options
 * @param {Object} options.config - Server configuration
 * @param {Function} options.requestHandler - Request handler function
 * @param {Object} options.deps - Dependencies
 * @param {Function} options.deps.createHttpServer - HTTP server factory (http.createServer)
 * @param {Function} options.deps.createError - Error factory
 * @param {Object} options.deps.output - Output utilities
 * @returns {Promise<Object>} HTTP server instance
 */
export function startServer({ config, requestHandler, deps }) {
  let { createHttpServer, createError, output } = deps;

  return new Promise((resolve, reject) => {
    let server = createHttpServer(requestHandler);
    let { port, host } = buildServerListenOptions(config);

    server.listen(port, host, error => {
      if (error) {
        reject(
          createError(
            `Failed to start screenshot server: ${error.message}`,
            'SERVER_ERROR'
          )
        );
      } else {
        output.info(buildServerStartedMessage(port));
        resolve(server);
      }
    });
  });
}

/**
 * Stop the HTTP server
 * @param {Object} options - Options
 * @param {Object|null} options.server - HTTP server instance
 * @param {Object} options.deps - Dependencies
 * @param {Object} options.deps.output - Output utilities
 * @returns {Promise<void>}
 */
export function stopServer({ server, deps }) {
  let { output } = deps;

  if (!server) {
    return Promise.resolve();
  }

  return new Promise(resolve => {
    server.close(() => {
      output.info(buildServerStoppedMessage());
      resolve();
    });
  });
}

/**
 * Check if request is for the screenshot endpoint
 * @param {string} method - HTTP method
 * @param {string} url - Request URL
 * @returns {boolean}
 */
export function isScreenshotEndpoint(method, url) {
  return method === 'POST' && url === '/screenshot';
}
