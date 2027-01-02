// Links supplied by API responses are web destinations only.
export function isWebUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
  if (/[\p{Cc}\\]/u.test(value)) return false;
  let url = URL.parse(value);
  return Boolean(url?.hostname && !url.username && !url.password);
}

export function getAppBaseUrl(apiUrl) {
  try {
    let url = new URL(apiUrl);
    let apiPathIndex = url.pathname.indexOf('/api');
    if (apiPathIndex !== -1) {
      url.pathname = url.pathname.slice(0, apiPathIndex) || '/';
      url.search = '';
      url.hash = '';
    }

    return url.toString().replace(/\/$/, '');
  } catch {
    return apiUrl.replace(/\/api(?:\/.*)?$/, '');
  }
}
