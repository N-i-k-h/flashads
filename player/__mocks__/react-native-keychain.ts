export const STORAGE_TYPE = {
  AES_CBC: 'KeystoreAESCBC',
  AES_GCM_NO_AUTH: 'KeystoreAESGCM_NoAuth',
  AES_GCM: 'KeystoreAESGCM',
  RSA: 'KeystoreRSAECB',
} as const;

export const ACCESSIBLE = {
  WHEN_UNLOCKED: 'AccessibleWhenUnlocked',
  AFTER_FIRST_UNLOCK: 'AccessibleAfterFirstUnlock',
  ALWAYS: 'AccessibleAlways',
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'AccessibleWhenPasscodeSetThisDeviceOnly',
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly',
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY:
    'AccessibleAfterFirstUnlockThisDeviceOnly',
} as const;

export const SECURITY_LEVEL = {
  SECURE_SOFTWARE: 0,
  SECURE_HARDWARE: 1,
  ANY: 2,
} as const;

const store = new Map<string, {username: string; password: string}>();

export const setGenericPassword = jest.fn(
  async (
    username: string,
    password: string,
    options?: {service?: string; storage?: string},
  ) => {
    const key = options?.service || 'default';
    store.set(key, {username, password});
    return {
      service: key,
      storage: options?.storage || STORAGE_TYPE.AES_GCM_NO_AUTH,
    };
  },
);

export const getGenericPassword = jest.fn(
  async (options?: {service?: string}) => {
    const key = options?.service || 'default';
    const entry = store.get(key);
    if (!entry) {
      return false;
    }
    return {
      service: key,
      username: entry.username,
      password: entry.password,
      storage: STORAGE_TYPE.AES_GCM_NO_AUTH,
    };
  },
);

export const resetGenericPassword = jest.fn(
  async (options?: {service?: string}) => {
    const key = options?.service || 'default';
    return store.delete(key);
  },
);

export const hasGenericPassword = jest.fn(
  async (options?: {service?: string}) => {
    const key = options?.service || 'default';
    return store.has(key);
  },
);

export const __clearMockKeychain = () => {
  store.clear();
};
