export const publicAssetFolders = ["assets","blog","experts","programs","shop","tracker/stories"] as const;
const publicExtensions = /\.(?:png|jpe?g|webp|gif|avif|pdf|mp4|webm|mp3|wav|m4a)$/i;

export function publicFolder(value: unknown): value is string {
  return typeof value === "string" && publicAssetFolders.some(folder=>folder===value);
}

export function publicFilename(value: unknown): value is string {
  return typeof value === "string" && /^[a-z\d][a-z\d ._-]{0,180}$/i.test(value) &&
    !value.includes("..") && publicExtensions.test(value) &&
    !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])\./i.test(value);
}

export function publicAssetRequest(rawPath: string) {
  try {
    const parts = rawPath.replace(/^\//,"").split("/").map(decodeURIComponent);
    const filename = parts.pop();
    const folder = parts.join("/");
    return publicFolder(folder) && publicFilename(filename) ? {folder,filename} : null;
  } catch { return null; }
}

const imageExtensions: Record<string,string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
export function rasterExtension(contentType: string) {
  return Object.hasOwn(imageExtensions,contentType) ? imageExtensions[contentType] : null;
}
