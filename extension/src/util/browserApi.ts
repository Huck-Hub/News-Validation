/**
 * Cross-browser WebExtension API accessor.
 * Works natively across Firefox, Chrome, Edge, Brave, Opera, Vivaldi, and Arc (Manifest V3).
 */
export const extApi: typeof chrome =
  (globalThis as unknown as { browser?: typeof chrome }).browser ??
  globalThis.chrome;

export const API_URL_STORAGE_KEY = "newsguard:api-base-url";

export const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api";

export const getConfiguredApiBaseUrl = async (): Promise<string> => {
  try {
    const stored = await extApi?.storage?.local?.get(API_URL_STORAGE_KEY);
    const custom = stored?.[API_URL_STORAGE_KEY];
    if (typeof custom === "string" && custom.trim().startsWith("http")) {
      return custom.trim().replace(/\/+$/, "");
    }
  } catch {
    // Fallback to default when running outside extension context
  }
  return DEFAULT_API_BASE_URL.replace(/\/+$/, "");
};

export const setConfiguredApiBaseUrl = async (url: string): Promise<string> => {
  const cleaned = url.trim().replace(/\/+$/, "");
  if (!cleaned) {
    await extApi?.storage?.local?.remove(API_URL_STORAGE_KEY);
    return DEFAULT_API_BASE_URL.replace(/\/+$/, "");
  }
  await extApi?.storage?.local?.set({ [API_URL_STORAGE_KEY]: cleaned });
  return cleaned;
};
