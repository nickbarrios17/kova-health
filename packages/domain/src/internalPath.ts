/**
 * Where to go after signing in, from the `next` in the address bar: only a page of this web. Browsers
 * read «/\sitio.com» and «/<tab>/sitio.com» as another site, so backslashes and control characters are out.
 */
export function internalPath(next: string | null | undefined, fallback = '/'): string {
  // eslint-disable-next-line no-control-regex
  return next && /^\/(?!\/)[^\\\u0000-\u001f\u007f]*$/.test(next) ? next : fallback;
}
