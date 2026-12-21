let isOnline = true;
const listeners = new Set<(state: {isConnected: boolean; isInternetReachable: boolean}) => void>();

export const __setMockOnline = (online: boolean) => {
  isOnline = online;
  const payload = {isConnected: online, isInternetReachable: online};
  for (const listener of listeners) {
    listener(payload);
  }
};

export const __clearMockNetInfo = () => {
  isOnline = true;
  listeners.clear();
};

const NetInfo = {
  fetch: jest.fn(async () => ({
    isConnected: isOnline,
    isInternetReachable: isOnline,
  })),
  addEventListener: jest.fn(
    (cb: (state: {isConnected: boolean; isInternetReachable: boolean}) => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  ),
  __setMockOnline,
  __clearMockNetInfo,
};

export default NetInfo;
