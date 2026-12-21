/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import * as RNFS from '@dr.pogodin/react-native-fs';
import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {PlaybackScreen} from '../src/screens/PlaybackScreen';
import {detectRuntimeDevice} from '../src/services/deviceDetection';
import {
  clearManifestDatabase,
  getActiveManifest,
} from '../src/services/manifestStore';
import {synchronizePlaylist} from '../src/services/playlistSync';
import {saveDeviceCredentials, loadDeviceCredentials} from '../src/services/secureStorage';
import type {LocalPlaylistManifest} from '../src/types/player';

const mockFs = RNFS as typeof RNFS & {
  __clearMockFs: () => void;
  __setMockFreeSpace: (bytes: number) => void;
  __setMockDownloadHandler: (
    handler:
      | ((options: {
          fromUrl: string;
          toFile: string;
          begin?: (res: {statusCode: number; contentLength: number}) => void;
          progress?: (res: {bytesWritten: number; contentLength: number}) => void;
        }) => Promise<{statusCode: number; bytesWritten: number; finalSize?: number}>)
      | null,
  ) => void;
};

const mockNetInfo = NetInfo as typeof NetInfo & {
  __clearMockNetInfo: () => void;
  __setMockOnline: (online: boolean) => void;
};

const mockKeychain = Keychain as typeof Keychain & {
  __clearMockKeychain: () => void;
};

const flushPromises = () =>
  new Promise<void>(resolve => {
    setTimeout(resolve, 0);
  });

function buildPlaylistResponse(
  updatedAt: string,
  items: Array<{
    id: string;
    contentId: string;
    fileName: string;
    fileType: 'image' | 'video';
    mimeType: string;
    fileUrl: string;
    duration: number;
    order: number;
  }>,
) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      data: {
        screen: {
          id: 'scr_offline_01',
          screenName: 'Lobby Display',
          orientation: 'landscape',
          pairingStatus: 'verified',
          deviceStatus: 'online',
        },
        playlist: {
          id: 'pl_01',
          name: 'Main Promo Loop',
          items: items.map(item => ({
            ...item,
            orientation: 'landscape',
            thumbnailUrl: '',
          })),
          totalDuration: items.reduce((s, i) => s + i.duration, 0),
          updatedAt,
        },
      },
    }),
  };
}

describe('Flash Ads Offline Media Caching, Sync & Playback', () => {
  let activeRenderer: ReactTestRenderer.ReactTestRenderer | null = null;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockKeychain.__clearMockKeychain();
    mockFs.__clearMockFs();
    mockNetInfo.__clearMockNetInfo();
    await clearManifestDatabase();
    (globalThis as unknown as {fetch: jest.Mock}).fetch = jest.fn();
  });

  afterEach(async () => {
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

  test('1, 7 & 8. First sync downloads all media, adding an item avoids duplicates, and replacing removes obsolete files', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;

    // Initial sync with 2 items
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
        {
          id: 'i1',
          contentId: 'cnt_img_1',
          fileName: 'promo1.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/promo1.jpg?X-Amz-Signature=sig1',
          duration: 10,
          order: 1,
        },
        {
          id: 'i2',
          contentId: 'cnt_vid_1',
          fileName: 'spot1.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/spot1.mp4?X-Amz-Signature=sig2',
          duration: 15,
          order: 2,
        },
      ]),
    );

    const first = await synchronizePlaylist({deviceToken: 'tok_device_0123456789'});
    expect(first.status).toBe('synced');
    expect(first.downloadedCount).toBe(2);
    expect(first.manifest?.items).toHaveLength(2);
    expect(await RNFS.exists(first.manifest!.items[0].localPath)).toBe(true);
    expect(await RNFS.exists(first.manifest!.items[1].localPath)).toBe(true);

    // Scenario 7: Add 3rd ad -> only 1 new download (existing 2 reused)
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:05:00.000Z', [
        {
          id: 'i1',
          contentId: 'cnt_img_1',
          fileName: 'promo1.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/promo1.jpg?X-Amz-Signature=sig1b',
          duration: 10,
          order: 1,
        },
        {
          id: 'i2',
          contentId: 'cnt_vid_1',
          fileName: 'spot1.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/spot1.mp4?X-Amz-Signature=sig2b',
          duration: 15,
          order: 2,
        },
        {
          id: 'i3',
          contentId: 'cnt_img_2',
          fileName: 'promo2.png',
          fileType: 'image',
          mimeType: 'image/png',
          fileUrl: 'https://r2.example.com/promo2.png?X-Amz-Signature=sig3',
          duration: 8,
          order: 3,
        },
      ]),
    );

    const second = await synchronizePlaylist({deviceToken: 'tok_device_0123456789'});
    expect(second.status).toBe('synced');
    expect(second.downloadedCount).toBe(1);
    expect(second.manifest?.items).toHaveLength(3);

    // Scenario 8: Replace cnt_img_1 with cnt_img_3 -> old promo1 deleted cleanly after swap
    const oldPath = first.manifest!.items[0].localPath;
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:10:00.000Z', [
        {
          id: 'i1_new',
          contentId: 'cnt_img_3',
          fileName: 'promo3.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/promo3.jpg?X-Amz-Signature=sig4',
          duration: 12,
          order: 1,
        },
        {
          id: 'i2',
          contentId: 'cnt_vid_1',
          fileName: 'spot1.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/spot1.mp4?X-Amz-Signature=sig2c',
          duration: 15,
          order: 2,
        },
      ]),
    );

    const third = await synchronizePlaylist({deviceToken: 'tok_device_0123456789'});
    expect(third.status).toBe('synced');
    expect(third.downloadedCount).toBe(1);
    expect(third.removedCount).toBeGreaterThanOrEqual(2);
    expect(await RNFS.exists(oldPath)).toBe(false);
    expect(await RNFS.exists(third.manifest!.items[0].localPath)).toBe(true);
  });

  test('2 & 3. Plays local images and videos from file:// cache and advances cleanly without crashing on error', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
        {
          id: 'item_img',
          contentId: 'cnt_1',
          fileName: 'slide.png',
          fileType: 'image',
          mimeType: 'image/png',
          fileUrl: 'https://r2.example.com/slide.png',
          duration: 5,
          order: 1,
        },
        {
          id: 'item_vid',
          contentId: 'cnt_2',
          fileName: 'clip.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/clip.mp4',
          duration: 12,
          order: 2,
        },
      ]),
    );

    const syncRes = await synchronizePlaylist({deviceToken: 'tok_device_0123456789'});
    const manifest: LocalPlaylistManifest = syncRes.manifest!;

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(
        <PlaybackScreen
          manifest={manifest}
          screenName="Lobby Display"
          screenOrientation="landscape"
          isOnline={false}
          syncProgress={null}
          isTv
          onExitPlayback={jest.fn()}
        />,
      );
      await flushPromises();
    });

    const imgPlayer = activeRenderer!.root.findByProps({
      testID: 'playback-image-player',
    });
    expect(imgPlayer.props.source.uri).toMatch(/^file:\/\//);

    // Simulate image error -> advances cleanly to cached video without crashing
    await ReactTestRenderer.act(async () => {
      imgPlayer.props.onError();
      await flushPromises();
    });

    const videoPlayer = activeRenderer!.root.findByProps({
      testID: 'playback-video-player',
    });
    expect(videoPlayer.props.source.uri).toMatch(/^file:\/\/.*\.mp4$/);
  });

  test('4, 5 & 6. Offline disconnect and cold restart while offline preserves cache and launches offline playback immediately', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
        {
          id: 'item_1',
          contentId: 'cnt_img_offline',
          fileName: 'offline_banner.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/offline_banner.jpg',
          duration: 10,
          order: 1,
        },
      ]),
    );
    await synchronizePlaylist({deviceToken: 'tok_offline_1234567890'});

    const runtimeDevice = detectRuntimeDevice();
    await saveDeviceCredentials({
      screenId: 'scr_off',
      screenName: 'Offline Kiosk',
      deviceId: 'FA-TV-OFFLINE1',
      deviceToken: 'tok_offline_1234567890',
      pairedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      adminAssignedCategory: 'Landscape Digital Signage',
      orientation: 'landscape',
      resolution: '1920 x 1080',
      runtimeDevice,
    });

    // Disconnect internet & cold-start App
    mockNetInfo.__setMockOnline(false);
    fetchMock.mockRejectedValue(new Error('Network request failed'));

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    // Playback begins directly from local SQLite + file cache without touching downloads or logging out
    const stage = activeRenderer!.root.findByProps({testID: 'playback-stage'});
    expect(stage).toBeTruthy();
    const imgPlayer = activeRenderer!.root.findByProps({
      testID: 'playback-image-player',
    });
    expect(imgPlayer.props.source.uri).toContain('offline_banner.jpg');
    expect(RNFS.downloadFile).toHaveBeenCalledTimes(1); // Only from initial sync; zero offline retry downloads
  });

  test('9, 10, 11, 12 & 13. Interrupted download, expired URL refresh, backend outage, and insufficient storage preserve active playlist', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;

    // Seed initial working playlist A
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
        {
          id: 'orig_1',
          contentId: 'cnt_orig',
          fileName: 'working.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/working.jpg',
          duration: 10,
          order: 1,
        },
      ]),
    );
    const baseline = await synchronizePlaylist({deviceToken: 'tok_1234567890abcdef'});
    expect(baseline.manifest?.items[0].contentId).toBe('cnt_orig');

    // Scenario 9: Download interrupted halfway -> previous manifest stays active & intact
    mockFs.__setMockDownloadHandler(async () => ({
      statusCode: 500,
      bytesWritten: 1024,
    }));
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:05:00.000Z', [
        {
          id: 'new_1',
          contentId: 'cnt_broken',
          fileName: 'broken.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/broken.mp4',
          duration: 15,
          order: 1,
        },
      ]),
    );
    const interrupted = await synchronizePlaylist({deviceToken: 'tok_1234567890abcdef'});
    expect(interrupted.status).toBe('sync_failed');
    expect((await getActiveManifest())?.items[0].contentId).toBe('cnt_orig');
    expect(await RNFS.exists(baseline.manifest!.items[0].localPath)).toBe(true);

    // Scenario 10: Signed URL expires (403) -> refreshes playlist URL once & completes sync!
    let downloadCalls = 0;
    mockFs.__setMockDownloadHandler(async options => {
      downloadCalls += 1;
      if (options.fromUrl.includes('expired_sig')) {
        options.begin?.({statusCode: 403, contentLength: 0});
        return {statusCode: 403, bytesWritten: 0};
      }
      options.begin?.({statusCode: 200, contentLength: 4096});
      return {statusCode: 200, bytesWritten: 4096, finalSize: 4096};
    });
    fetchMock
      .mockResolvedValueOnce(
        buildPlaylistResponse('2026-12-18T10:06:00.000Z', [
          {
            id: 'exp_1',
            contentId: 'cnt_refreshed',
            fileName: 'refreshed.jpg',
            fileType: 'image',
            mimeType: 'image/jpeg',
            fileUrl: 'https://r2.example.com/refreshed.jpg?X-Amz-Signature=expired_sig',
            duration: 10,
            order: 1,
          },
        ]),
      )
      .mockResolvedValueOnce(
        buildPlaylistResponse('2026-12-18T10:06:00.000Z', [
          {
            id: 'exp_1',
            contentId: 'cnt_refreshed',
            fileName: 'refreshed.jpg',
            fileType: 'image',
            mimeType: 'image/jpeg',
            fileUrl: 'https://r2.example.com/refreshed.jpg?X-Amz-Signature=fresh_sig',
            duration: 10,
            order: 1,
          },
        ]),
      );

    const refreshed = await synchronizePlaylist({deviceToken: 'tok_1234567890abcdef'});
    expect(refreshed.status).toBe('synced');
    expect(downloadCalls).toBe(2);
    expect((await getActiveManifest())?.items[0].contentId).toBe('cnt_refreshed');

    // Scenario 11: Backend temporarily unavailable -> keeps cnt_refreshed intact
    fetchMock.mockRejectedValueOnce(new Error('Connection refused'));
    const outage = await synchronizePlaylist({deviceToken: 'tok_1234567890abcdef'});
    expect(outage.status).toBe('offline');
    expect((await getActiveManifest())?.items[0].contentId).toBe('cnt_refreshed');

    // Scenario 12 & 13: Insufficient storage -> refuses download & protects working cnt_refreshed
    mockFs.__setMockFreeSpace(10 * 1024 * 1024); // Below 50 MB buffer
    mockFs.__setMockDownloadHandler(null);
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:15:00.000Z', [
        {
          id: 'huge_1',
          contentId: 'cnt_huge',
          fileName: 'huge.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/huge.mp4',
          duration: 30,
          order: 1,
        },
      ]),
    );
    const lowDisk = await synchronizePlaylist({deviceToken: 'tok_1234567890abcdef'});
    expect(lowDisk.status).toBe('insufficient_storage');
    expect((await getActiveManifest())?.items[0].contentId).toBe('cnt_refreshed');
    expect(await RNFS.exists(refreshed.manifest!.items[0].localPath)).toBe(true);
  });

  test('Post-pairing flow: Device Connected Successfully -> Download Advertisements -> Download Completed -> Auto Playback', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    const progressSnapshots: Array<{completedFiles: number; totalFiles: number; overallPercent: number}> = [];

    // 1. Pairing verify-code response
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          screen: {
            id: 'scr_pair_dl_01',
            screenName: 'Storefront Display',
            pairingStatus: 'verified',
            deviceStatus: 'online',
            deviceId: 'FA-TV-TEST',
            orientation: 'landscape',
            resolution: '1920 x 1080',
            deviceCategory: 'Landscape Digital Signage',
          },
          deviceCredentials: {
            screenId: 'scr_pair_dl_01',
            screenName: 'Storefront Display',
            deviceId: 'FA-TV-TEST',
            deviceToken: 'tok_postpair_0123456789',
            pairedAt: '2026-12-18T12:00:00.000Z',
          },
        },
      }),
    });

    // 2. Assigned playlist fetch right after verification
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T12:00:00.000Z', [
        {
          id: 'dl_1',
          contentId: 'cnt_dl_1',
          fileName: 'hero_banner.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/hero_banner.jpg?sig=1',
          duration: 10,
          order: 1,
        },
        {
          id: 'dl_2',
          contentId: 'cnt_dl_2',
          fileName: 'promo_spot.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/promo_spot.mp4?sig=2',
          duration: 15,
          order: 2,
        },
      ]),
    );

    mockFs.__setMockDownloadHandler(async options => {
      options.begin?.({statusCode: 200, contentLength: 2048});
      options.progress?.({bytesWritten: 1024, contentLength: 2048});
      options.progress?.({bytesWritten: 2048, contentLength: 2048});
      return {statusCode: 200, bytesWritten: 2048, finalSize: 2048};
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    // Enter 6-digit code via input & submit
    const root = activeRenderer!.root;
    const codeInput = root.findByProps({testID: 'pairing-code-input'});
    await ReactTestRenderer.act(async () => {
      codeInput.props.onChangeText('482910');
      await flushPromises();
    });

    const connectBtn = root.findByProps({testID: 'btn-submit-pairing'});
    await ReactTestRenderer.act(async () => {
      connectBtn.props.onPress();
      await flushPromises();
    });

    const postPairJson = JSON.stringify(activeRenderer!.toJSON());
    expect(postPairJson).toContain('Device Connected Successfully');
    expect(postPairJson).toContain('Download Advertisements');
    expect(postPairJson).toContain('Main Promo Loop (2 files)');
    expect(RNFS.downloadFile).not.toHaveBeenCalled();

    // Verify synchronizePlaylist progress reporting contract too
    const downloadBtn = activeRenderer!.root.findByProps({
      testID: 'btn-download-ads',
    });

    await ReactTestRenderer.act(async () => {
      downloadBtn.props.onPress();
      await flushPromises();
      await flushPromises();
    });

    const completedJson = JSON.stringify(activeRenderer!.toJSON());
    expect(completedJson).toContain('Download Completed');
    expect(RNFS.downloadFile).toHaveBeenCalledTimes(2);

    // Wait past auto-play delay (1200ms) -> auto enters PlaybackScreen without extra click
    await ReactTestRenderer.act(async () => {
      await new Promise<void>(resolve => {
        setTimeout(resolve, 1350);
      });
      await flushPromises();
    });

    const playbackStage = activeRenderer!.root.findByProps({
      testID: 'playback-stage',
    });
    expect(playbackStage).toBeTruthy();

    // Also verify sync progress file counts directly
    await clearManifestDatabase();
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T12:00:00.000Z', [
        {
          id: 'dl_1',
          contentId: 'cnt_dl_1',
          fileName: 'hero_banner.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/hero_banner.jpg?sig=1',
          duration: 10,
          order: 1,
        },
        {
          id: 'dl_2',
          contentId: 'cnt_dl_2',
          fileName: 'promo_spot.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/promo_spot.mp4?sig=2',
          duration: 15,
          order: 2,
        },
      ]),
    );
    await synchronizePlaylist({
      deviceToken: 'tok_postpair_0123456789',
      onProgress: info =>
        progressSnapshots.push({
          completedFiles: info.completedFiles,
          totalFiles: info.totalFiles,
          overallPercent: info.overallPercent,
        }),
    });
    const finalSnapshot = progressSnapshots[progressSnapshots.length - 1];
    expect(finalSnapshot).toEqual({
      completedFiles: 2,
      totalFiles: 2,
      overallPercent: 100,
    });
  });

  test('Subsequent launch: repairs only missing cached files when online while preserving intact files', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    fetchMock.mockResolvedValueOnce(
      buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
        {
          id: 'rep_1',
          contentId: 'cnt_rep_1',
          fileName: 'keep.jpg',
          fileType: 'image',
          mimeType: 'image/jpeg',
          fileUrl: 'https://r2.example.com/keep.jpg',
          duration: 8,
          order: 1,
        },
        {
          id: 'rep_2',
          contentId: 'cnt_rep_2',
          fileName: 'missing.mp4',
          fileType: 'video',
          mimeType: 'video/mp4',
          fileUrl: 'https://r2.example.com/missing.mp4',
          duration: 12,
          order: 2,
        },
      ]),
    );
    const seeded = await synchronizePlaylist({deviceToken: 'tok_repair_0123456789'});
    expect(seeded.manifest?.items).toHaveLength(2);

    // Delete only missing.mp4 on disk (simulates partial file corruption/loss)
    await RNFS.unlink(seeded.manifest!.items[1].localPath);
    jest.clearAllMocks();

    const runtimeDevice = detectRuntimeDevice();
    await saveDeviceCredentials({
      screenId: 'scr_repair',
      screenName: 'Repair Screen',
      deviceId: 'FA-PHN-REPAIR1',
      deviceToken: 'tok_repair_0123456789',
      pairedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      adminAssignedCategory: 'Portrait Digital Signage',
      orientation: 'portrait',
      resolution: '1080 x 1920',
      runtimeDevice,
    });

    // Heartbeat + Playlist calls on launch
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            ok: true,
            screenId: 'scr_repair',
            pairingStatus: 'verified',
            deviceStatus: 'online',
            lastSeen: '2026-12-18T12:10:00.000Z',
          },
        }),
      })
      .mockResolvedValueOnce(
        buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
          {
            id: 'rep_1',
            contentId: 'cnt_rep_1',
            fileName: 'keep.jpg',
            fileType: 'image',
            mimeType: 'image/jpeg',
            fileUrl: 'https://r2.example.com/keep.jpg',
            duration: 8,
            order: 1,
          },
          {
            id: 'rep_2',
            contentId: 'cnt_rep_2',
            fileName: 'missing.mp4',
            fileType: 'video',
            mimeType: 'video/mp4',
            fileUrl: 'https://r2.example.com/missing.mp4',
            duration: 12,
            order: 2,
          },
        ]),
      )
      .mockResolvedValueOnce(
        buildPlaylistResponse('2026-12-18T10:00:00.000Z', [
          {
            id: 'rep_1',
            contentId: 'cnt_rep_1',
            fileName: 'keep.jpg',
            fileType: 'image',
            mimeType: 'image/jpeg',
            fileUrl: 'https://r2.example.com/keep.jpg',
            duration: 8,
            order: 1,
          },
          {
            id: 'rep_2',
            contentId: 'cnt_rep_2',
            fileName: 'missing.mp4',
            fileType: 'video',
            mimeType: 'video/mp4',
            fileUrl: 'https://r2.example.com/missing.mp4',
            duration: 12,
            order: 2,
          },
        ]),
      );

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
      await flushPromises();
      await new Promise<void>(resolve => setTimeout(resolve, 25));
      await flushPromises();
    });

    // Only missing.mp4 should be downloaded; keep.jpg reused without re-download
    expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
    expect(await RNFS.exists(seeded.manifest!.items[1].localPath)).toBe(true);
  });

  test('Device token rotation saves new token in Keystore when due and preserves old token on error', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    const runtimeDevice = detectRuntimeDevice();
    const oldToken = 'tok_old_device_0123456789abcdef';
    const newToken = 'tok_new_device_fedcba9876543210';

    await saveDeviceCredentials({
      screenId: 'scr_rot',
      screenName: 'Rotation Display',
      deviceId: 'FA-TV-ROTATE',
      deviceToken: oldToken,
      pairedAt: '2025-01-01T00:00:00.000Z', // > 24h ago so rotation is due
      adminAssignedCategory: 'Landscape Digital Signage',
      orientation: 'landscape',
      resolution: '1920 x 1080',
      runtimeDevice,
    });

    // Heartbeat -> playlist -> rotate-token (network error first -> keeps oldToken)
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            ok: true,
            screenId: 'scr_rot',
            pairingStatus: 'verified',
            deviceStatus: 'online',
            lastSeen: '2026-12-18T12:00:00.000Z',
          },
        }),
      })
      .mockResolvedValueOnce(buildPlaylistResponse('2026-12-18T10:00:00.000Z', []))
      .mockRejectedValueOnce(new Error('Network unavailable'));

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
    });

    expect((await loadDeviceCredentials())?.deviceToken).toBe(oldToken);
    await ReactTestRenderer.act(async () => {
      activeRenderer?.unmount();
      activeRenderer = null;
      await flushPromises();
    });

    const freshRotatedAt = new Date().toISOString();
    // On remount, player recovers pending rotation FIRST using persisted idempotency key, then heartbeat -> playlist
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            deviceCredentials: {
              screenId: 'scr_rot',
              deviceId: 'FA-TV-ROTATE',
              deviceToken: newToken,
              rotatedAt: freshRotatedAt,
              recovered: true,
            },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            ok: true,
            screenId: 'scr_rot',
            pairingStatus: 'verified',
            deviceStatus: 'online',
            lastSeen: freshRotatedAt,
          },
        }),
      })
      .mockResolvedValueOnce(buildPlaylistResponse(freshRotatedAt, []));

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
      await new Promise<void>(resolve => setTimeout(resolve, 25));
      await flushPromises();
    });

    const savedAfter = await loadDeviceCredentials();
    expect(savedAfter?.deviceToken).toBe(newToken);
    expect(savedAfter?.rotatedAt).toBe(freshRotatedAt);
    expect(savedAfter?.pendingRotationKey).toBeUndefined();
  });

  test('HTML 403 proxy/WAF response never wipes Keystore credentials or offline cache', async () => {
    const fetchMock = (globalThis as unknown as {fetch: jest.Mock}).fetch;
    const runtimeDevice = detectRuntimeDevice();
    const token = 'tok_waf_safe_0123456789abcdef';

    await saveDeviceCredentials({
      screenId: 'scr_waf',
      screenName: 'WAF Safe Display',
      deviceId: 'FA-TV-WAF',
      deviceToken: token,
      pairedAt: new Date().toISOString(),
      adminAssignedCategory: 'Landscape Digital Signage',
      orientation: 'landscape',
      resolution: '1920 x 1080',
      runtimeDevice,
    });

    // Simulate Cloudflare/proxy HTML 403 (non-JSON, no backend error code)
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      headers: {get: () => null},
      json: async () => {
        throw new Error('Unexpected token < in JSON');
      },
    });

    await ReactTestRenderer.act(async () => {
      activeRenderer = ReactTestRenderer.create(<App />);
      await flushPromises();
      await new Promise<void>(resolve => setTimeout(resolve, 25));
      await flushPromises();
    });

    expect((await loadDeviceCredentials())?.deviceToken).toBe(token);
  });
});
