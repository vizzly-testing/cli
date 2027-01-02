import { sendError } from './response.js';

export function isLoopbackHost(host, port) {
  return ['127.0.0.1', 'localhost'].some(
    address =>
      host === `${address}:${port}` || (port === 80 && host === address)
  );
}

function localOrigin(req) {
  return new URL(`http://${req.headers.host}`).origin;
}

export function corsMiddleware(req, res, pathname) {
  let origin = req.headers.origin;
  let fetchSite = req.headers['sec-fetch-site'];
  let captureRoute =
    pathname === '/__vizzly/capture' ||
    pathname === '/screenshot' ||
    pathname === '/flush';

  if (
    (captureRoute && (origin || fetchSite)) ||
    (origin
      ? origin !== localOrigin(req)
      : ['cross-site', 'same-site'].includes(fetchSite))
  ) {
    sendError(res, 403, 'Browser origin is not allowed');
    return true;
  }

  res.setHeader('Vary', 'Origin, Sec-Fetch-Site');
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 200;
    res.end();
    return true;
  }

  return false;
}
