export function createOriginPolicy(configured: string[], development: boolean) {
  const allowed = new Set(configured.map(value => {
    const url = new URL(value);
    if (!["http:","https:"].includes(url.protocol) || url.origin !== value ||
        (!development && url.protocol !== "https:")) {
      throw new Error("ALLOWED_ORIGINS must contain exact origins with no path. Production origins require HTTPS.");
    }
    return url.origin;
  }));
  return (origin: string | undefined) => {
    if (origin === undefined) return true;
    if (allowed.has(origin)) return true;
    if (!development) return false;
    try {
      const url = new URL(origin);
      return url.origin === origin && ["http:","https:"].includes(url.protocol) &&
        ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    } catch { return false; }
  };
}

export function isHealthPath(path: string) {
  return ["/health","/api/health","/ready","/api/ready"].includes(path);
}

export function bodyLimit(path: string) {
  // Bulk school import may carry a CSV as structured JSON.
  return /^\/api\/school\/[^/]+\/students\/import\/?$/.test(path) ? "2mb" : "128kb";
}
