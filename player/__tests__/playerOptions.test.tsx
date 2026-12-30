/**
 * @format
 */

import React from 'react';
import {AppState, NativeModules} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import * as Keychain from 'react-native-keychain';
import * as RNFS from '@dr.pogodin/react-native-fs';
import NetInfo from '@react-native-community/netinfo';
import App from '../App';
import {AuthenticatedReadyScreen} from '../src/screens/AuthenticatedReadyScreen';
import {PlaybackScreen} from '../src/screens/PlaybackScreen';
import {PlayerOptionsScreen} from '../src/screens/PlayerOptionsScreen';
import {clearManifestDatabase} from '../src/services/manifestStore';
import {COLORS} from '../src/theme/colors';
import type {
  LocalPlaylistManifest,
  StoredDeviceCredentials,
} from '../src/types/player';

const mockKeychain = Keychain as typeof Keychain & {
  __clearMockKeychain: () => void;
};
const mockFs = RNFS as typeof RNFS & {
  __clearMockFs: () => void;
  __setMockFile: (path: string, size: number) => void;
};
const mockNetInfo = NetInfo as typeof NetInfo & {
  __clearMockNetInfo: () => void;
};

const flushPromises = () =>
  new Promise<void>(resolve => {
    setTimeout(resolve, 0);
  });

describe('Player Options — Start FlashAds app when device boots', () => {
  let savedPref = true;
  let savedOverlayAllowed = true;
  let activeRenderer: ReactTestRenderer.ReactTestRenderer | null = null;
  const originalDisplay = NativeModules.FlashAdsDisplay;
  const originalEnv = NativeModules.FlashAdsEnv;

  const mockIsAutoStartEnabled = jest.fn(async () => savedPref);
  const mockSetAutoStartEnabled = jest.fn(async (enabled: boolean) => {
    savedPref = Boolean(enabled);
    return savedPref;
  });
  const mockCanDrawOverlays = jest.fn(async () => savedOverlayAllowed);
  const mockOpenOverlayPermissionSettings = jest.fn(async () => true);

  beforeEach(async () => {
    jest.clearAllMocks();
    savedPref = true;
    savedOverlayAllowed = true;
    mockKeychain.__clearMockKeychain();
    mockFs.__clearMockFs();
    mockNetInfo.__clearMockNetInfo();
    await clearManifestDatabase();
    NativeModules.FlashAdsDisplay = {
      setKeepScreenOn: jest.fn(),
      setImmersiveMode: jest.fn(),
      setOrientationMode: jest.fn(),
      isAutoStartEnabled: mockIsAutoStartEnabled,
      setAutoStartEnabled: mockSetAutoStartEnabled,
      canDrawOverlays: mockCanDrawOverlays,
      openOverlayPermissionSettings: mockOpenOverlayPermissionSettings,
    };
    NativeModules.FlashAdsEnv = {
      runtimeCategory: 'android_tv',
      runtimeLabel: 'Android TV',
      isUiModeTelevision: true,
      hasLeanback: true,
      hasTelevisionFeature: true,
      hasTouchscreen: false,
      hasTelephony: false,
      smallestWidthDp: 540,
    };
    (globalThis as unknown as {fetch: jest.Mock}).fetch = jest.fn();
  });

  afterEach(async () => {
    NativeModules.FlashAdsDisplay = originalDisplay;
    NativeModules.FlashAdsEnv = originalEnv;
    if (activeRenderer) {
      const target = activeRenderer;
      activeRenderer = null;
      await ReactTestRenderer.act(async () => {
        target.unmount();
        await flushPromises();
      });
    }
    jest.clearAllTimers();
  });

  test('renders exactly one setting defaulting to ON without overwriting native preferences on mount', async () => {
    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlayerOptionsScreen isTv onClose={jest.fn()} />,
      );
      await flushPromises();
    });

    const json = JSON.stringify(activeRenderer!.toJSON());
    expect(json).toContain('Player Options');
    expect(json).toContain('Start FlashAds app when device boots');
    expect(json).toContain(
      'Automatically launch the FlashAds application when the Android TV or device starts.',
    );
    expect(json).not.toContain('Auto Resume');
    expect(json).not.toContain('auto resume');

    const switchHostNodes = activeRenderer!.root
      .findAllByProps({accessibilityRole: 'switch'})
      .filter(node => typeof node.type === 'string');
    expect(switchHostNodes).toHaveLength(1);
    expect(switchHostNodes[0].props.accessibilityState.checked).toBe(true);
    expect(mockIsAutoStartEnabled).toHaveBeenCalledTimes(1);
    expect(mockSetAutoStartEnabled).not.toHaveBeenCalled();
  });

  test('saves OFF immediately and preserves OFF across reopening without resetting to ON', async () => {
    const onClose = jest.fn();
    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlayerOptionsScreen isTv onClose={onClose} />,
      );
      await flushPromises();
    });

    const toggle = activeRenderer!.root.findByProps({
      testID: 'toggle-auto-start-boot',
    });
    await ReactTestRenderer.act(async () => {
      await toggle.props.onPress();
      await flushPromises();
    });

    expect(mockSetAutoStartEnabled).toHaveBeenCalledTimes(1);
    expect(mockSetAutoStartEnabled).toHaveBeenCalledWith(false);
    expect(savedPref).toBe(false);
    expect(
      activeRenderer!.root.findByProps({testID: 'auto-start-state-label'}).props
        .children,
    ).toBe('OFF');

    // Simulate closing and reopening the screen / restarting the app
    await ReactTestRenderer.act(async () => {
      activeRenderer!.unmount();
      activeRenderer = null;
      await flushPromises();
    });

    mockSetAutoStartEnabled.mockClear();
    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlayerOptionsScreen isTv={false} onClose={onClose} />,
      );
      await flushPromises();
    });

    expect(
      activeRenderer!.root.findByProps({testID: 'auto-start-state-label'}).props
        .children,
    ).toBe('OFF');
    expect(mockSetAutoStartEnabled).not.toHaveBeenCalled();
  });

  test('reverts toggle state and displays error if native save fails', async () => {
    mockSetAutoStartEnabled.mockRejectedValueOnce(new Error('disk full'));
    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlayerOptionsScreen isTv={false} onClose={jest.fn()} />,
      );
      await flushPromises();
    });

    await ReactTestRenderer.act(async () => {
      await activeRenderer!.root
        .findByProps({testID: 'toggle-auto-start-boot'})
        .props.onPress();
      await flushPromises();
    });

    expect(
      activeRenderer!.root.findByProps({testID: 'auto-start-state-label'}).props
        .children,
    ).toBe('ON');
    expect(
      activeRenderer!.root.findByProps({testID: 'player-options-error'}).props
        .children,
    ).toBe('Failed to save setting. Please try again.');
  });

  test('opens and closes Player Options from App PairingScreen without resetting state', async () => {
    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer!.root
        .findByProps({testID: 'btn-player-options'})
        .props.onPress();
      await flushPromises();
    });
    expect(
      activeRenderer!.root.findAllByProps({testID: 'player-options-overlay'})
        .length,
    ).toBeGreaterThan(0);
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain(
      'Start FlashAds app when device boots',
    );

    await ReactTestRenderer.act(async () => {
      activeRenderer!.root
        .findByProps({testID: 'btn-options-back'})
        .props.onPress();
      await flushPromises();
    });
    expect(
      activeRenderer!.root.findAllByProps({testID: 'player-options-overlay'}),
    ).toHaveLength(0);
    expect(JSON.stringify(activeRenderer!.toJSON())).toContain(
      'Connect Your Screen',
    );
  });

  test('shows single boot toggle directly on AuthenticatedReadyScreen (Controls) and resyncs on bootSettingVersion change', async () => {
    const sampleCreds: StoredDeviceCredentials = {
      screenId: 'scr-1',
      screenName: 'Lobby TV',
      deviceId: 'dev-1',
      deviceToken: 'tok-1',
      pairedAt: '2026-12-24T00:00:00.000Z',
      adminAssignedCategory: 'Android TV',
      orientation: 'landscape',
      resolution: '1920 x 1080',
      runtimeDevice: {
        runtimeCategory: 'android_tv',
        runtimeLabel: 'Android TV',
        useTvInterface: true,
        isUiModeTelevision: true,
        hasLeanback: true,
        hasTelevisionFeature: true,
        hasTouchscreen: false,
        hasTelephony: false,
        smallestWidthDp: 540,
        manufacturer: 'Google',
        model: 'TV Emulator',
        detectedAt: '2026-12-24T00:00:00.000Z',
      },
    };

    const renderReady = (bootSettingVersion: number) => (
      <AuthenticatedReadyScreen
        credentials={sampleCreds}
        connectionOnline
        statusMessage={null}
        isChecking={false}
        activeManifest={null}
        cacheStats={{totalBytes: 0, verifiedFileCount: 0, freeSpaceBytes: 1024}}
        syncProgress={null}
        isSyncing={false}
        bootSettingVersion={bootSettingVersion}
        onStartPlayback={jest.fn()}
        onSyncNow={jest.fn(async () => {})}
        onVerifyConnection={jest.fn(async () => {})}
        onResetPairing={jest.fn(async () => {})}
      />
    );

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(renderReady(0));
      await flushPromises();
    });

    const json = JSON.stringify(activeRenderer!.toJSON());
    expect(json).toContain('Player Ready');
    expect(json).toContain('Start FlashAds app when device boots');
    expect(json).not.toContain('Auto Resume');

    const switchHostNodes = activeRenderer!.root
      .findAllByProps({accessibilityRole: 'switch'})
      .filter(node => typeof node.type === 'string');
    expect(switchHostNodes).toHaveLength(1);
    expect(switchHostNodes[0].props.accessibilityState.checked).toBe(true);

    // Toggle OFF directly inside Controls screen
    await ReactTestRenderer.act(async () => {
      await activeRenderer!.root
        .findByProps({testID: 'toggle-auto-start-boot'})
        .props.onPress();
      await flushPromises();
    });
    expect(savedPref).toBe(false);
    expect(
      activeRenderer!.root.findByProps({testID: 'auto-start-state-label'}).props
        .children,
    ).toBe('OFF');
    expect(
      activeRenderer!.root.findByProps({testID: 'player-options-feedback'})
        .props.children,
    ).toBe('Saved • Disabled (OFF)');

    // Simulate external change via PlayerOptionsScreen modal followed by bootSettingVersion bump
    savedPref = true;
    await ReactTestRenderer.act(async () => {
      activeRenderer!.update(renderReady(1));
      await flushPromises();
    });

    expect(
      activeRenderer!.root.findByProps({testID: 'auto-start-state-label'}).props
        .children,
    ).toBe('ON');
    expect(
      activeRenderer!.root.findAllByProps({testID: 'player-options-feedback'}),
    ).toHaveLength(0);
  });

  test('renders Player Options next to Controls in PlaybackScreen HUD and pauses auto-hide while optionsOpen', async () => {
    const mediaPath = `${RNFS.DocumentDirectoryPath}/media/ad-1.jpg`;
    mockFs.__setMockFile(mediaPath, 16);

    const manifest: LocalPlaylistManifest = {
      playlistId: 'pl-1',
      playlistName: 'Main Loop',
      playlistUpdatedAt: '2026-12-24T00:00:00.000Z',
      totalDuration: 15,
      syncedAt: '2026-12-24T00:00:00.000Z',
      items: [
        {
          id: 'item-1',
          contentId: 'cnt-1',
          order: 0,
          duration: 15,
          fileName: 'ad-1.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          orientation: 'landscape',
          localPath: mediaPath,
          fileSize: 16,
          downloadStatus: 'verified',
        },
      ],
    };

    const onOpenOptions = jest.fn();
    const onExitPlayback = jest.fn();
    const flushMicrotasks = async () => {
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    };

    jest.useFakeTimers();
    try {
      const renderPlayback = (optionsOpen: boolean) => (
        <PlaybackScreen
          manifest={manifest}
          screenName="Lobby TV"
          screenOrientation="landscape"
          isOnline
          syncProgress={null}
          isTv
          optionsOpen={optionsOpen}
          onOpenOptions={onOpenOptions}
          onExitPlayback={onExitPlayback}
        />
      );

      await ReactTestRenderer.act(async () => {
        activeRenderer = ReactTestRenderer.create(renderPlayback(false));
        await flushMicrotasks();
      });

      const optionsBtn = activeRenderer!.root.findByProps({
        testID: 'btn-playback-options',
      });
      const exitBtn = activeRenderer!.root.findByProps({
        testID: 'btn-exit-playback',
      });
      expect(optionsBtn).toBeTruthy();
      expect(exitBtn).toBeTruthy();

      await ReactTestRenderer.act(async () => {
        optionsBtn.props.onFocus();
        await flushMicrotasks();
      });
      const focusedOptsBtn = activeRenderer!.root
        .findAllByProps({testID: 'btn-playback-options'})
        .find(node => typeof node.type === 'string')!;
      const flatOptsStyle = Object.assign(
        {},
        ...(Array.isArray(focusedOptsBtn.props.style)
          ? focusedOptsBtn.props.style.flat(Infinity).filter(Boolean)
          : [focusedOptsBtn.props.style]),
      );
      expect(flatOptsStyle.backgroundColor).toBe(COLORS.orangeLight);
      expect(flatOptsStyle.borderColor).toBe(COLORS.white);

      const focusedOptsText = focusedOptsBtn.findByProps({
        children: 'Player Options',
      });
      const flatOptsTextStyle = Object.assign(
        {},
        ...(Array.isArray(focusedOptsText.props.style)
          ? focusedOptsText.props.style.flat(Infinity).filter(Boolean)
          : [focusedOptsText.props.style]),
      );
      expect(flatOptsTextStyle.color).toBe(COLORS.orangeDark);

      await ReactTestRenderer.act(async () => {
        optionsBtn.props.onPress();
        await flushMicrotasks();
      });
      expect(onOpenOptions).toHaveBeenCalledTimes(1);

      // Hide playback stage & pause HUD auto-hide while optionsOpen is true
      await ReactTestRenderer.act(async () => {
        activeRenderer!.update(renderPlayback(true));
        await flushMicrotasks();
      });
      expect(
        activeRenderer!.root.findAllByProps({testID: 'playback-stage'}),
      ).toHaveLength(0);
      await ReactTestRenderer.act(async () => {
        jest.advanceTimersByTime(6000);
        await flushMicrotasks();
      });

      // After closing Player Options, HUD is still visible (auto-hide stayed paused)
      await ReactTestRenderer.act(async () => {
        activeRenderer!.update(renderPlayback(false));
        await flushMicrotasks();
      });
      expect(
        activeRenderer!.root.findAllByProps({testID: 'playback-hud'}).length,
      ).toBeGreaterThan(0);
      await ReactTestRenderer.act(async () => {
        jest.advanceTimersByTime(5100);
        await flushMicrotasks();
      });
      expect(
        activeRenderer!.root.findAllByProps({testID: 'playback-hud'}),
      ).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  test('prompts on app open when auto-boot is ON and Display over other apps is missing, then auto-dismisses when granted', async () => {
    savedPref = true;
    savedOverlayAllowed = false;
    let appStateHandler: ((state: string) => void) | null = null;
    const addListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, handler) => {
        appStateHandler = handler as (state: string) => void;
        return {remove: jest.fn()};
      });

    try {
      await ReactTestRenderer.act(async () => {
        activeRenderer = ReactTestRenderer.create(<App />);
        await flushPromises();
      });

      expect(
        activeRenderer!.root.findAllByProps({
          testID: 'overlay-permission-prompt',
        }).length,
      ).toBeGreaterThan(0);

      await ReactTestRenderer.act(async () => {
        await activeRenderer!.root
          .findByProps({testID: 'btn-overlay-allow'})
          .props.onPress();
        await flushPromises();
      });
      expect(mockOpenOverlayPermissionSettings).toHaveBeenCalledTimes(1);

      // Simulate user granting permission in Android Settings and returning to app
      savedOverlayAllowed = true;
      await ReactTestRenderer.act(async () => {
        appStateHandler?.('active');
        await flushPromises();
      });

      expect(
        activeRenderer!.root.findAllByProps({
          testID: 'overlay-permission-prompt',
        }),
      ).toHaveLength(0);
    } finally {
      addListenerSpy.mockRestore();
    }
  });

  test('dismisses startup overlay prompt with Not Now and still shows inline Open Settings action in Player Options', async () => {
    savedPref = true;
    savedOverlayAllowed = false;

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer!.root
        .findByProps({testID: 'btn-overlay-not-now'})
        .props.onPress();
      await flushPromises();
    });
    expect(
      activeRenderer!.root.findAllByProps({
        testID: 'overlay-permission-prompt',
      }),
    ).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      activeRenderer!.root
        .findByProps({testID: 'btn-player-options'})
        .props.onPress();
      await flushPromises();
    });

    const switchHostNodes = activeRenderer!.root
      .findAllByProps({accessibilityRole: 'switch'})
      .filter(node => typeof node.type === 'string');
    expect(switchHostNodes).toHaveLength(1);

    await ReactTestRenderer.act(async () => {
      await activeRenderer!.root
        .findByProps({testID: 'btn-grant-overlay-permission'})
        .props.onPress();
      await flushPromises();
    });
    expect(mockOpenOverlayPermissionSettings).toHaveBeenCalledTimes(1);
  });
});
