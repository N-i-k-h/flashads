/**
 * @format
 */

import React from 'react';
import {DeviceEventEmitter, NativeModules} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import * as RNFS from '@dr.pogodin/react-native-fs';
import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {detectRuntimeDevice} from '../src/services/deviceDetection';
import {clearManifestDatabase} from '../src/services/manifestStore';
import {
  clearDeviceCredentials,
  loadDeviceCredentials,
  saveDeviceCredentials,
} from '../src/services/secureStorage';
import {verifyPairingCode} from '../src/services/playerApi';

const mockKeychain = Keychain as typeof Keychain & {
  __clearMockKeychain: () => void;
};

const mockFs = RNFS as typeof RNFS & {
  __clearMockFs: () => void;
};

const mockNetInfo = NetInfo as typeof NetInfo & {
  __clearMockNetInfo: () => void;
};

const flushPromises = () =>
  new Promise<void>(resolve => {
    setTimeout(resolve, 0);
  });

function getTextContent(tree: ReactTestRenderer.ReactTestRenderer): string {
  return JSON.stringify(tree.toJSON());
}

describe('Flash Ads Player Pairing Screen (Manual Input + On-Screen Keypad)', () => {
  let activeRenderer: ReactTestRenderer.ReactTestRenderer | null = null;
  const originalFlashAdsEnv = NativeModules.FlashAdsEnv;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockKeychain.__clearMockKeychain();
    mockFs.__clearMockFs();
    mockNetInfo.__clearMockNetInfo();
    await clearManifestDatabase();
    NativeModules.FlashAdsEnv = originalFlashAdsEnv;
    (globalThis as unknown as {fetch: jest.Mock}).fetch = jest.fn();
  });

  afterEach(async () => {
    NativeModules.FlashAdsEnv = originalFlashAdsEnv;
    if (activeRenderer) {
      const toUnmount = activeRenderer;
      activeRenderer = null;
      await ReactTestRenderer.act(async () => {
        toUnmount.unmount();
        await flushPromises();
      });
    }
    jest.clearAllTimers();
  });

  test('renders both manual input and on-screen keypad on Phone with no mode/device selection', async () => {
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

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    const content = getTextContent(activeRenderer!);
    expect(content).toContain('Connect Your Screen');
    expect(content).toContain('pairing-phone-layout');
    expect(content).toContain('pairing-code-input');
    expect(content).toContain('pairing-keypad-grid');
    expect(content).not.toContain('Welcome to Flash Ads');
    expect(content).not.toContain('Choose how you want to use');
    expect(content).not.toContain('32-inch');
    expect(content).not.toContain('Choose your device');
  });

  test('shares a single 6-digit code state across manual typing, hardware keys, and keypad, and enables Connect only at 6 digits', async () => {
    NativeModules.FlashAdsEnv = {
      runtimeCategory: 'android_tv',
      runtimeLabel: 'Android TV',
      isUiModeTelevision: true,
      hasLeanback: true,
      hasTelevisionFeature: true,
      hasTouchscreen: false,
      hasTelephony: false,
      smallestWidthDp: 540,
      initialFocusedLabel: 'Digit 1',
    };

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    const tree = activeRenderer!;
    expect(getTextContent(tree)).toContain('pairing-tv-layout');

    const root = tree.root;
    const textInput = root.findByProps({testID: 'pairing-code-input'});
    const key1 = root.findByProps({testID: 'tv-key-1'});
    const key2 = root.findByProps({testID: 'tv-key-2'});
    const key3 = root.findByProps({testID: 'tv-key-3'});
    const key7 = root.findByProps({testID: 'tv-key-7'});
    const keyBackspace = root.findByProps({testID: 'tv-key-backspace'});
    const keyClear = root.findByProps({testID: 'tv-key-clear'});

    // Type 482 manually into TextInput (physical / native keyboard)
    await ReactTestRenderer.act(async () => {
      textInput.props.onChangeText('482');
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code 482',
    );
    expect(root.findByProps({testID: 'btn-submit-pairing'}).props.disabled).toBe(true);

    // Append 1, 2 via on-screen keypad (shared state => 48212)
    await ReactTestRenderer.act(async () => {
      key1.props.onPress();
      key2.props.onPress();
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code 48212',
    );
    expect(root.findByProps({testID: 'btn-submit-pairing'}).props.disabled).toBe(true);

    // Append 3 via keypad -> 482123, Connect button enables
    await ReactTestRenderer.act(async () => {
      key3.props.onPress();
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code 482123',
    );
    expect(root.findByProps({testID: 'btn-submit-pairing'}).props.disabled).toBe(false);

    // Prevent 7th digit
    await ReactTestRenderer.act(async () => {
      key7.props.onPress();
      DeviceEventEmitter.emit('FlashAdsHardwareKey', {type: 'digit', digit: '9'});
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code 482123',
    );

    // Backspace deletes last digit -> 48212 and disables Connect
    await ReactTestRenderer.act(async () => {
      keyBackspace.props.onPress();
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code 48212',
    );
    expect(root.findByProps({testID: 'btn-submit-pairing'}).props.disabled).toBe(true);

    // Clear resets completely
    await ReactTestRenderer.act(async () => {
      keyClear.props.onPress();
      await flushPromises();
    });
    expect(root.findByProps({testID: 'pairing-code-box-group'}).props.accessibilityLabel).toBe(
      'Pairing code empty',
    );
  });

  test('validates 6-digit format before calling backend API', async () => {
    await expect(verifyPairingCode('12345', 'FA-TV-TEST01')).rejects.toMatchObject(
      {
        kind: 'VALIDATION_ERROR',
      },
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test('stores credentials securely in Keystore and skips pairing on restart when valid', async () => {
    const runtimeDevice = detectRuntimeDevice();
    await saveDeviceCredentials({
      screenId: 'scr_001',
      screenName: 'Main Lobby Display',
      deviceId: 'FA-TV-112233',
      deviceToken: 'tok_secure_1234567890abcdef',
      pairedAt: '2026-12-02T10:00:00.000Z',
      adminAssignedCategory: 'Landscape Digital Signage',
      orientation: 'landscape',
      resolution: '1920 x 1080',
      runtimeDevice,
    });

    const loaded = await loadDeviceCredentials();
    expect(loaded?.deviceToken).toBe('tok_secure_1234567890abcdef');

    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            ok: true,
            screenId: 'scr_001',
            pairingStatus: 'verified',
            deviceStatus: 'online',
            lastSeen: '2026-12-02T10:05:00.000Z',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            screen: {
              id: 'scr_001',
              screenName: 'Main Lobby Display',
              orientation: 'landscape',
              pairingStatus: 'verified',
              deviceStatus: 'online',
            },
            playlist: null,
          },
        }),
      });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    const content = getTextContent(activeRenderer!);
    expect(content).toContain('Player Ready');
    expect(content).toContain('Main Lobby Display');
    expect(content).not.toContain('tok_secure_1234567890abcdef');
  });

  test('clears stored credentials and shows pairing screen when backend reports revoked/401', async () => {
    const runtimeDevice = detectRuntimeDevice();
    await saveDeviceCredentials({
      screenId: 'scr_002',
      screenName: 'Revoked Display',
      deviceId: 'FA-PHN-445566',
      deviceToken: 'tok_revoked_1234567890abcdef',
      pairedAt: '2026-12-02T10:00:00.000Z',
      adminAssignedCategory: 'Portrait Digital Signage',
      orientation: 'portrait',
      resolution: '1080 x 1920',
      runtimeDevice,
    });

    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({
        success: false,
        error: {
          code: 'DEVICE_REVOKED',
          message: 'This device has been revoked by an administrator.',
        },
      }),
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    const content = getTextContent(activeRenderer!);
    expect(content).toContain('Connect Your Screen');
    expect(content).toContain('revoked');

    const after = await loadDeviceCredentials();
    expect(after).toBeNull();
    await clearDeviceCredentials();
  });
});
