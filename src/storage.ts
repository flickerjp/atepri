// 保存層の抽象化: Chrome拡張内では chrome.storage.local、
// 通常のWebページ / Node等の環境では localStorage にフォールバックする。

interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

function chromeStorage(): StorageLike | null {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return {
        get: <T>(key: string) =>
          new Promise<T | undefined>((resolve) => {
            chrome.storage.local.get(key, (items) => resolve(items[key] as T | undefined));
          }),
        set: (key, value) =>
          new Promise<void>((resolve) => {
            chrome.storage.local.set({ [key]: value }, () => resolve());
          }),
      };
    }
  } catch {
    /* fall through */
  }
  return null;
}

function localStorageFallback(): StorageLike {
  return {
    get: async <T>(key: string) => {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        return raw ? (JSON.parse(raw) as T) : undefined;
      } catch {
        return undefined;
      }
    },
    set: async (key, value) => {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(value));
      } catch {
        /* 保存できない環境では黙って諦める */
      }
    },
  };
}

export const storage: StorageLike = chromeStorage() ?? localStorageFallback();
