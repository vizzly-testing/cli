import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createArtifactFiles, filesystemRoot } from './artifact-files.js';
import { getGlobalConfigDir } from './global-config.js';

export function newCaptureToken() {
  return randomBytes(32).toString('hex');
}

function sessionPath(port) {
  return join(getGlobalConfigDir(), 'capture', `${port}.json`);
}

export function registerCaptureSession(port, project, token) {
  let path = sessionPath(port);
  let files = createArtifactFiles(filesystemRoot(path));
  files.writeFileSync(
    path,
    JSON.stringify({ project: realpathSync(project), token }),
    {
      mode: 0o600,
      createParents: true,
    }
  );
  return () => {
    try {
      if (JSON.parse(files.readFileSync(path, 'utf8')).token === token)
        files.unlinkSync(path);
    } catch {
      // A removed or replaced record no longer belongs to this listener.
    }
  };
}

export function readCaptureToken(port, project) {
  if (
    !/^\d{1,5}$/.test(String(port)) ||
    Number(port) < 1 ||
    Number(port) > 65535
  )
    return null;
  let path = sessionPath(port);
  try {
    let files = createArtifactFiles(filesystemRoot(path));
    let stat = lstatSync(path);
    if (
      stat.nlink !== 1 ||
      (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077))
    )
      return null;
    let session = JSON.parse(files.readFileSync(path, 'utf8'));
    if (project && session.project !== realpathSync(project)) return null;
    return validToken(session.token) ? session.token : null;
  } catch {
    return null;
  }
}

function validToken(token) {
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
}

function proof(token, challenge) {
  return createHmac('sha256', token).update(challenge).digest('hex');
}

let captureErrorCode = 'CAPTURE_AUTH_REQUIRED';
let captureError =
  'Local authentication failed. Update the Vizzly SDK or plugin and rerun your tests.';
export let captureRecovery = [
  "The local server couldn't verify the client. No token changes are needed.",
  'Update the Vizzly SDK or plugin in your test project.',
  'For Node, update @vizzly-testing/cli locally even if you upgraded globally.',
  'Restart your test runner and any TDD server, then rerun your tests.',
].join('\n  ');

export function captureWarning(rejected) {
  if (!Number.isSafeInteger(rejected) || rejected < 1) return undefined;
  let requests = rejected === 1 ? 'request' : 'requests';
  return {
    code: captureErrorCode,
    rejected,
    message: `Screenshot capture incomplete. Vizzly rejected ${rejected} screenshot ${requests}.\n  ${captureRecovery}`,
  };
}

export function handleCaptureAuth(req, res, pathname, token, onRejected) {
  if (pathname === '/__vizzly/capture') {
    let challenge = req.headers['x-vizzly-challenge'];
    if (
      req.method !== 'HEAD' ||
      !/^[a-f0-9]{32}$/.test(challenge) ||
      !validToken(token)
    ) {
      res.writeHead(400).end();
    } else {
      res
        .writeHead(204, {
          'cache-control': 'no-store',
          'x-vizzly-proof': proof(token, challenge),
        })
        .end();
    }
    return true;
  }
  if (req.method !== 'POST' || !['/screenshot', '/flush'].includes(pathname))
    return false;
  let supplied = req.headers['x-vizzly-capture'];
  if (
    validToken(supplied) &&
    validToken(token) &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(token))
  )
    return false;
  if (pathname === '/screenshot') onRejected?.();
  // Some older clients display only the HTTP status text.
  res
    .writeHead(401, captureError, { 'content-type': 'application/json' })
    .end(JSON.stringify({ code: captureErrorCode, error: captureError }));
  return true;
}

// Only send a nonce until the listener proves it has the private session key.
export async function verifyCaptureServer(url, token) {
  if (!validToken(token) || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url))
    throw new Error('Invalid local Vizzly session');
  let challenge = randomBytes(16).toString('hex');
  let response = await fetch(`${url}/__vizzly/capture`, {
    method: 'HEAD',
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
    headers: { 'x-vizzly-challenge': challenge },
  });
  if (
    response.status !== 204 ||
    response.headers.get('x-vizzly-proof') !== proof(token, challenge)
  ) {
    throw new Error(
      'Could not verify the local Vizzly server. Restart it with the current CLI.'
    );
  }
  return { 'x-vizzly-capture': token };
}
