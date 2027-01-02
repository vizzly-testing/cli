/**
 * JSON Body Parser Middleware
 * Parses JSON request bodies for POST requests
 */

/**
 * Parse JSON body from request
 * @param {http.IncomingMessage} req
 * @returns {Promise<Object|null>} Parsed JSON body or null for non-POST
 */
export function parseJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (
      req.method !== 'POST' &&
      req.method !== 'PUT' &&
      req.method !== 'PATCH'
    ) {
      resolve(null);
      return;
    }

    let chunks = [];
    let length = 0;
    let tooLarge = () =>
      Object.assign(new Error('Request body is too large'), {
        code: 'BODY_TOO_LARGE',
      });
    req.on('error', reject);
    if (Number(req.headers?.['content-length']) > maxBytes) {
      req.resume();
      reject(tooLarge());
      return;
    }

    req.on('data', chunk => {
      if (length > maxBytes) return;
      let bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += bytes.length;
      if (length > maxBytes) {
        chunks.length = 0;
        reject(tooLarge());
        return;
      }
      chunks.push(bytes);
    });

    req.on('end', () => {
      if (length > maxBytes) return;
      if (!length) {
        resolve({});
        return;
      }

      try {
        let data = JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
        resolve(data);
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}
