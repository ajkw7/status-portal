let warned = false;

function warnOnce(message: string): void {
  if (!warned) {
    warned = true;
    console.warn(`[status-portal] ${message}`);
  }
}

/**
 * The address under which visitors reach the site, without a trailing slash.
 * The server only knows the address it listens on, so deployments have to set
 * PUBLIC_BASE_URL.
 */
export function getPublicBaseUrl(request: Request): string {
  const fallback = new URL(request.url).origin;
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      warnOnce(`PUBLIC_BASE_URL is not set; feed links use ${fallback}.`);
    }
    return fallback;
  }
  if (!URL.canParse(configured) || !/^https?:/i.test(configured)) {
    warnOnce(
      `PUBLIC_BASE_URL is not an http(s) address; feed links use ${fallback}.`
    );
    return fallback;
  }
  const url = new URL(configured);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}
