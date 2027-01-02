/**
 * HTTP server for serving static Storybook files
 * Needed because file:// protocol doesn't load assets properly
 */

import { lstat, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import serveStatic from 'serve-static';

// serve-static handles MIME, ranges and caching. Check every component,
// including implicit index pages, before handing it a request.
async function checkStaticPath(root, url) {
  let path;
  try {
    path = decodeURIComponent(url.split('?')[0]);
  } catch {
    return 400;
  }
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('\0')
  )
    return 400;
  if (path.endsWith('/')) path += 'index.html';
  let current = root;
  for (let part of path.split('/').filter(Boolean)) {
    if (part.startsWith('.') || part.includes(':')) return 404;
    current = join(current, part);
    let entry = await lstat(current);
    if (!entry.isFile() && !entry.isDirectory()) return 404;
  }
  return 0;
}

/**
 * Start an HTTP server to serve static files
 * @param {string} rootDir - Root directory to serve
 * @param {number} [port=0] - Port to listen on (0 = random available port)
 * @returns {Promise<Object>} Server instance with { server, port, url }
 */
export async function startStaticServer(rootDir, port = 0) {
  let absoluteRoot = await realpath(rootDir);
  let serve = serveStatic(absoluteRoot, { fallthrough: false });

  let server = createServer(async (req, res) => {
    let localPort = req.socket.localPort;
    if (
      ![`localhost:${localPort}`, `127.0.0.1:${localPort}`].includes(
        req.headers.host?.toLowerCase()
      )
    ) {
      res.writeHead(403).end();
      return;
    }
    let status = await checkStaticPath(absoluteRoot, req.url).catch(() => 404);
    if (status) {
      res.writeHead(status).end();
      return;
    }
    serve(req, res, error => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(error?.statusCode || 404, error?.headers);
      res.end();
    });
  });

  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => {
      let address = server.address();
      let actualPort = address.port;
      let url = `http://localhost:${actualPort}`;

      resolve({
        server,
        port: actualPort,
        url,
      });
    });

    server.on('error', reject);
  });
}

/**
 * Stop a static server
 * @param {Object} serverInfo - Server info from startStaticServer
 * @returns {Promise<void>}
 */
export async function stopStaticServer(serverInfo) {
  if (!serverInfo?.server) {
    return;
  }

  let { server } = serverInfo;

  await new Promise((resolve, reject) => {
    server.close(error => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });

    server.closeAllConnections();
  });
}
