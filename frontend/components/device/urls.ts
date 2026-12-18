const urls = new Map<string, string>();
export const blobURL = (id: string, file: string) =>
  urls.get(id + "/" + file) || "";
export function register(key: string, blob: Blob) {
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
}
export function forget(key: string) {
  const url = urls.get(key);
  if (url) URL.revokeObjectURL(url);
  urls.delete(key);
}
