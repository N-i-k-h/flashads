/**
 * @format
 */

import React from 'react';
import {AppState, NativeModules, type AppStateStatus} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import * as RNFS from '@dr.pogodin/react-native-fs';
import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {PlaybackScreen} from '../src/screens/PlaybackScreen';
import {detectRuntimeDevice} from '../src/services/deviceDetection';
import {clearManifestDatabase} from '../src/services/manifestStore';
import {
  buildManifestSignature,
  synchronizePlaylist,
} from '../src/services/playlistSync';
import {saveDeviceCredentials} from '../src/services/secureStorage';
import type {LocalPlaylistManifest, SyncProgressInfo} from '../src/types/player';

const mockKeychain = Keychain as typeof Keychain & {
  __clearMockKeychain: () => void;
};
const mockFs = RNFS as typeof RNFS & {
  __clearMockFs: () => void;
};
const mockNetInfo = NetInfo as typeof NetInfo & {
  __clearMockNetInfo: () => void;
  __setMockOnline: (online: boolean) => void;
};

const flushMicrotasks = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

function makeHeartbeatOk(lastSeen = new Date().toISOString()) {
  return {
    ok: true,
    status: 200,
    headers: {get: () => null},
    json: async () => ({
      success: true,
      data: {
        ok: true,
        screenId: 'scr_stab_01',
        pairingStatus: 'verified',
        deviceStatus: 'online',
        lastSeen,
      },
    }),
  };
}

function makePlaylistOk(
  items: Array<{
    id: string;
    contentId: string;
    fileName: string;
    fileType: 'image' | 'video';
    mimeType: string;
    fileUrl: string;
    duration: number;
    order: number;
  }> = [],
  updatedAt = '2026-12-20T10:00:00.000Z',
) {
  return {
    ok: true,
    status: 200,
    headers: {get: () => null},
    json: async () => ({
      success: true,
      data: {
        screen: {
          id: 'scr_stab_01',
          screenName: 'Stability Display',
          orientation: 'portrait',
          pairingStatus: 'verified',
          deviceStatus: 'online',
        },
        playlist:
          items.length > 0
            ? {
                id: 'pl_stab_01',
                name: 'Stability Loop',
                items: items.map(item => ({
                  ...item,
                  orientation: 'portrait',
                  thumbnailUrl: '',
                })),
                totalDuration: items.reduce((s, i) => s + i.duration, 0),
                updatedAt,
              }
            : null,
      },
    }),
  };
}

function makeHeartbeat429(retryAfterSeconds = 120) {
  return {
    ok: false,
    status: 429,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'retry-after' ? String(retryAfterSeconds) : null,
    },
    json: async () => ({
      success: false,
      error: {
        code: 'HEARTBEAT_RATE_LIMIT',
        message: 'Heartbeat rate limit exceeded.',
      },
    }),
  };
}

function countEndpoint(fetchMock: jest.Mock, suffix: string): number {
  return fetchMock.mock.calls.filter(([url]) =>
    String(url).endsWith(suffix),
  ).length;
}

async function seedCredentials() {
  const runtimeDevice = detectRuntimeDevice();
  await saveDeviceCredentials({
    screenId: 'scr_stab_01',
    screenName: 'Stability Display',
    deviceId: 'FA-PHN-STAB01',
    deviceToken: 'tok_stability_0123456789abcdef',
    pairedAt: new Date().toISOString(),
    adminAssignedCategory: 'Portrait Digital Signage',
    orientation: 'portrait',
    resolution: '1080 x 1920',
    runtimeDevice,
  });
}

describe('Flash Ads Player Stability, Heartbeat Rate Limiting & Background Sync', () => {
  let activeRenderer: ReactTestRenderer.ReactTestRenderer | null = null;
  let appStateListeners: Array<(state: AppStateStatus) => void> = [];
  let appStateSpy: jest.SpyInstance;
  const originalFlashAdsEnv = NativeModules.FlashAdsEnv;

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    jest.clearAllMocks();
    mockKeychain.__clearMockKeychain();
    mockFs.__clearMockFs();
    mockNetInfo.__clearMockNetInfo();
    await clearManifestDatabase();
    appStateListeners = [];
    appStateSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateListeners.push(handler);
        return {
          remove: () => {
            appStateListeners = appStateListeners.filter(fn => fn !== handler);
          },
        } as ReturnType<typeof AppState.addEventListener>;
      });
    NativeModules.FlashAdsEnv = {
      runtimeCategory: 'android_phone',
      runtimeLabel: 'Android Phone',
      isUiModeTelevision: false,
      hasLeanback: false,
      hasTelevisionFeature: false,
      hasTouchscreen: true,
      hasTelephony: true,
      smallestWidthDp: 411,
    };
    (globalThis as unknown as {fetch: jest.Mock}).fetch = jest.fn();
  });

  afterEach(async () => {
    if (activeRenderer) {
      const toUnmount = activeRenderer;
      activeRenderer = null;
      await ReactTestRenderer.act(async () => {
        toUnmount.unmount();
        await flushMicrotasks();
      });
    }
    appStateSpy.mockRestore();
    NativeModules.FlashAdsEnv = originalFlashAdsEnv;
    jest.useRealTimers();
  });

  test('1, 2, 6 & 10. Maintains exactly one heartbeat scheduler, skips duplicate playlist fetches on heartbeat, keeps Player Ready calm, and survives stage switches without extra listeners', async () => {
    await seedCredentials();
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/player/heartbeat')) {
        return makeHeartbeatOk();
      }
      if (url.endsWith('/player/playlist')) {
        return makePlaylistOk([]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushMicrotasks(12);
    });

    // Bootstrap did 1 heartbeat + 1 playlist fetch (inside bootstrap validate) + 1 sync playlist check
    const initialBeats = countEndpoint(fetchMock, '/player/heartbeat');
    const initialPlaylistCalls = countEndpoint(fetchMock, '/player/playlist');
    expect(initialBeats).toBe(1);
    expect(appStateListeners).toHaveLength(1);
    expect(mockNetInfo.addEventListener).toHaveBeenCalledTimes(1);

    // Player Ready must stay calm (no Checking.../Syncing... banners or spinners)
    const jsonAfterBoot = JSON.stringify(activeRenderer!.toJSON());
    expect(jsonAfterBoot).toContain('Player Ready');
    expect(jsonAfterBoot).toContain('Silent background sync active');
    expect(jsonAfterBoot).not.toContain('Checking for playlist updates...');
    expect(jsonAfterBoot).not.toContain('Syncing...');
    expect(jsonAfterBoot).not.toContain('Checking...');

    // Toggle Play Ads -> Back to Controls: MUST NOT register duplicate timers or listeners
    const playBtn = activeRenderer!.root.findByProps({testID: 'btn-play-ads'});
    await ReactTestRenderer.act(async () => {
      playBtn.props.onPress();
      await flushMicrotasks();
    });
    expect(appStateListeners).toHaveLength(1);

    const exitBtn = activeRenderer!.root.findByProps({
      testID: 'btn-exit-playback',
    });
    await ReactTestRenderer.act(async () => {
      exitBtn.props.onPress();
      await flushMicrotasks();
    });
    expect(appStateListeners).toHaveLength(1);

    // Advance 30s -> exactly 1 more heartbeat, ZERO duplicate /player/playlist calls from heartbeat!
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(30000);
      await flushMicrotasks(12);
    });
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(initialBeats + 1);
    expect(countEndpoint(fetchMock, '/player/playlist')).toBe(initialPlaylistCalls);

    // Advance another 15s (t=45s) -> exactly 1 background sync /player/playlist call, still calm
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(15000);
      await flushMicrotasks(12);
    });
    expect(countEndpoint(fetchMock, '/player/playlist')).toBe(
      initialPlaylistCalls + 1,
    );
    const jsonAfterSync = JSON.stringify(activeRenderer!.toJSON());
    expect(jsonAfterSync).not.toContain('Checking for playlist updates...');
    expect(jsonAfterSync).not.toContain('Syncing...');
    expect(jsonAfterSync).not.toContain('Checking...');
  });

  test('3. HTTP 429 on heartbeat honors Retry-After header and does not falsely flip to Offline Mode', async () => {
    await seedCredentials();
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    let beatCount = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/player/heartbeat')) {
        beatCount += 1;
        return beatCount === 1 ? makeHeartbeat429(120) : makeHeartbeatOk();
      }
      if (url.endsWith('/player/playlist')) {
        return makePlaylistOk([]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushMicrotasks(12);
    });

    expect(beatCount).toBe(1);
    const statusText = JSON.stringify(activeRenderer!.toJSON());
    expect(statusText).toContain('Heartbeat paused for 120s');
    // 429 means server responded — pill must stay Connected, NOT Offline Mode
    expect(statusText).toContain('Authenticated • Connected');

    // Advancing 30s, 60s, 90s must NOT send any heartbeat during Retry-After=120s
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(90000);
      await flushMicrotasks(12);
    });
    expect(beatCount).toBe(1);

    // Triggering AppState active during cooldown must ALSO stay suppressed
    await ReactTestRenderer.act(async () => {
      for (const listener of appStateListeners) {
        listener('active');
      }
      await flushMicrotasks(12);
    });
    expect(beatCount).toBe(1);

    // At 120s total, next heartbeat runs and clears the cooldown notice
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(30000);
      await flushMicrotasks(12);
    });
    expect(beatCount).toBe(2);
    const recoveredJson = JSON.stringify(activeRenderer!.toJSON());
    expect(recoveredJson).not.toContain('Heartbeat paused');
  });

  test('4. Unchanged playlist in background mode preserves manifest reference and emits no checking/completed banners', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    const items = [
      {
        id: 'i1',
        contentId: 'cnt_bg_1',
        fileName: 'bg_ad.jpg',
        fileType: 'image' as const,
        mimeType: 'image/jpeg',
        fileUrl: 'https://r2.example.com/bg_ad.jpg?sig=1',
        duration: 10,
        order: 1,
      },
    ];
    fetchMock.mockResolvedValue(makePlaylistOk(items));

    const first = await synchronizePlaylist({
      deviceToken: 'tok_bg_0123456789abcdef',
    });
    expect(first.status).toBe('synced');
    const firstSig = buildManifestSignature(first.manifest);

    const emitted: SyncProgressInfo[] = [];
    const second = await synchronizePlaylist({
      deviceToken: 'tok_bg_0123456789abcdef',
      background: true,
      onProgress: info => emitted.push(info),
    });

    expect(second.status).toBe('up_to_date');
    expect(second.hasChanges).toBe(false);
    expect(second.downloadedCount).toBe(0);
    expect(buildManifestSignature(second.manifest)).toBe(firstSig);
    expect(emitted).toHaveLength(0);
  });

  test('5 & 9. Unchanged manifest signature does not reset PlaybackScreen position during offline/background updates', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce(
      makePlaylistOk([
        {
          id: 'p1',
          contentId: 'cnt_p1',
          fileName: 'ad_one.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/ad_one.jpg',
          duration: 5,
          order: 1,
        },
        {
          id: 'p2',
          contentId: 'cnt_p2',
          fileName: 'ad_two.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/ad_two.jpg',
          duration: 5,
          order: 2,
        },
      ]),
    );
    const synced = await synchronizePlaylist({
      deviceToken: 'tok_pb_0123456789abcdef',
    });
    const manifestA: LocalPlaylistManifest = synced.manifest!;

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlaybackScreen
          manifest={manifestA}
          screenName="Stability Display"
          screenOrientation="portrait"
          isOnline
          syncProgress={null}
          isTv={false}
          onExitPlayback={jest.fn()}
        />,
      );
      await flushMicrotasks(12);
    });

    // Advance 5s so image transitions from item 1 -> item 2
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(5000);
      await flushMicrotasks(6);
    });
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain('ad_two.jpg');

    // Re-render with a cloned manifest having identical signature (simulates background sync/offline)
    const clonedSameManifest: LocalPlaylistManifest = {
      ...manifestA,
      syncedAt: new Date(Date.now() + 45000).toISOString(),
      items: manifestA.items.map(item => ({...item})),
    };
    await ReactTestRenderer.act(async () => {
      activeRenderer!.update(
        <PlaybackScreen
          manifest={clonedSameManifest}
          screenName="Stability Display"
          screenOrientation="portrait"
          isOnline={false}
          syncProgress={null}
          isTv={false}
          onExitPlayback={jest.fn()}
        />,
      );
      await flushMicrotasks(6);
    });

    // Playback position stays on ad_two.jpg (NOT reset to ad_one.jpg)
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain('ad_two.jpg');
  });

  test('7. Rapid NetInfo offline/online flapping is debounced into a single reconnect check without duplicate timers', async () => {
    await seedCredentials();
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/player/heartbeat')) {
        return makeHeartbeatOk();
      }
      if (url.endsWith('/player/playlist')) {
        return makePlaylistOk([]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushMicrotasks(12);
    });

    const baselineBeats = countEndpoint(fetchMock, '/player/heartbeat');

    // Rapid offline/online flaps inside 2s debounce window
    await ReactTestRenderer.act(async () => {
      mockNetInfo.__setMockOnline(false);
      jest.advanceTimersByTime(300);
      mockNetInfo.__setMockOnline(true);
      jest.advanceTimersByTime(300);
      mockNetInfo.__setMockOnline(false);
      jest.advanceTimersByTime(300);
      mockNetInfo.__setMockOnline(true);
      await flushMicrotasks(6);
    });

    // Still inside 2s debounce — zero reconnect heartbeats fired yet
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(baselineBeats);

    // Wait past debounce window — wait until initial 30s cooldown passes
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(29500);
      await flushMicrotasks(12);
    });

    // Only one additional heartbeat fired (not 2 or 3 from flapping!)
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(
      baselineBeats + 1,
    );
  });

  test('8. Repeated heartbeat network failures back off exponentially (30s -> 60s -> 120s) and avoid noisy notice until 3rd failure', async () => {
    await seedCredentials();
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockRejectedValue(new Error('Network request failed'));

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushMicrotasks(12);
    });

    // Failure #1 at t=0 -> next allowed at t=30s; noisy error notice suppressed until 3rd failure
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(1);
    const firstFailJson = JSON.stringify(activeRenderer!.toJSON());
    expect(firstFailJson).toContain('Offline mode • local cache preserved');
    expect(firstFailJson).not.toContain('Cannot connect to Flash Ads server');

    // Advance 30s -> Failure #2 -> next backoff 60s
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(30000);
      await flushMicrotasks(12);
    });
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(2);

    // Advance 30s (t=60s) -> STILL in 60s backoff window (no retry storm!)
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(30000);
      await flushMicrotasks(12);
    });
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(2);

    // Advance 30s (t=90s) -> Failure #3 -> notice appears & backoff grows to 120s
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(30000);
      await flushMicrotasks(12);
    });
    expect(countEndpoint(fetchMock, '/player/heartbeat')).toBe(3);
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain(
      'Cannot connect to Flash Ads server',
    );
  });

  test('11. Videos (45s / 90s) play until natural onEnd and are never cut off at 15 seconds', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce(
      makePlaylistOk([
        {
          id: 'vid_45',
          contentId: 'cnt_vid_45',
          fileName: 'promo_45s.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/promo_45s.mp4',
          duration: 45,
          order: 1,
        },
        {
          id: 'vid_90',
          contentId: 'cnt_vid_90',
          fileName: 'promo_90s.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/promo_90s.mp4',
          duration: 90,
          order: 2,
        },
      ]),
    );

    const synced = await synchronizePlaylist({
      deviceToken: 'tok_vid_dur_0123456789abcdef',
    });
    const manifest: LocalPlaylistManifest = synced.manifest!;
    expect(manifest.items[0].duration).toBe(45);
    expect(manifest.items[1].duration).toBe(90);

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlaybackScreen
          manifest={manifest}
          screenName="Duration Display"
          screenOrientation="landscape"
          isOnline
          syncProgress={null}
          isTv={false}
          onExitPlayback={jest.fn()}
        />,
      );
      await flushMicrotasks(12);
    });

    // Advance 15s, 30s, 45s, 60s -> STILL on promo_45s.mp4 until Video emits onEnd
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(60000);
      await flushMicrotasks(6);
    });
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain('promo_45s.mp4');

    // Emit natural onEnd -> advances to promo_90s.mp4
    const videoEl = activeRenderer!.root.findByProps({
      testID: 'playback-video-player',
    });
    await ReactTestRenderer.act(async () => {
      videoEl.props.onEnd();
      await flushMicrotasks(6);
    });
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain('promo_90s.mp4');

    // Advance 90s -> STILL on promo_90s.mp4 until Video emits onEnd (no timer cutoff!)
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(90000);
      await flushMicrotasks(6);
    });
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain('promo_90s.mp4');
  });
});
