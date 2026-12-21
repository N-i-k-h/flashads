export const DocumentDirectoryPath = '/data/user/0/com.flashads.player/files';
export const CachesDirectoryPath = '/data/user/0/com.flashads.player/cache';

interface MockFileEntry {
  size: number;
  mtime: Date;
}

const files = new Map<string, MockFileEntry>();
const dirs = new Set<string>([DocumentDirectoryPath, CachesDirectoryPath]);
let mockFreeSpaceBytes = 2 * 1024 * 1024 * 1024; // 2 GB default
let nextJobId = 1;
let customDownloadHandler:
  | ((options: {
      fromUrl: string;
      toFile: string;
      begin?: (res: {statusCode: number; contentLength: number}) => void;
      progress?: (res: {bytesWritten: number; contentLength: number}) => void;
    }) => Promise<{statusCode: number; bytesWritten: number; finalSize?: number}>)
  | null = null;

export const __setMockFreeSpace = (bytes: number) => {
  mockFreeSpaceBytes = bytes;
};

export const __setMockFile = (path: string, size: number) => {
  const parent = path.slice(0, path.lastIndexOf('/'));
  if (parent) {
    dirs.add(parent);
  }
  files.set(path, {size, mtime: new Date()});
};

export const __setMockDownloadHandler = (handler: typeof customDownloadHandler) => {
  customDownloadHandler = handler;
};

export const __clearMockFs = () => {
  files.clear();
  dirs.clear();
  dirs.add(DocumentDirectoryPath);
  dirs.add(CachesDirectoryPath);
  mockFreeSpaceBytes = 2 * 1024 * 1024 * 1024;
  customDownloadHandler = null;
};

export const exists = jest.fn(async (filepath: string) => {
  return files.has(filepath) || dirs.has(filepath);
});

export const mkdir = jest.fn(async (dirpath: string) => {
  dirs.add(dirpath);
});

export const stat = jest.fn(async (filepath: string) => {
  const entry = files.get(filepath);
  if (!entry) {
    throw new Error(`ENOENT: ${filepath}`);
  }
  return {
    name: filepath.split('/').pop() || '',
    path: filepath,
    size: entry.size,
    mode: 0,
    ctime: entry.mtime,
    mtime: entry.mtime,
    originalFilepath: filepath,
    isFile: () => true,
    isDirectory: () => false,
  };
});

export const unlink = jest.fn(async (path: string) => {
  files.delete(path);
  dirs.delete(path);
});

export const moveFile = jest.fn(async (from: string, to: string) => {
  const entry = files.get(from);
  if (!entry) {
    throw new Error(`ENOENT move: ${from}`);
  }
  files.delete(from);
  files.set(to, entry);
});

export const readDir = jest.fn(async (dirpath: string) => {
  const prefix = `${dirpath}/`;
  const entries: Array<{
    name: string;
    path: string;
    size: number;
    isFile: () => boolean;
    isDirectory: () => boolean;
  }> = [];

  for (const [path, info] of files.entries()) {
    if (path.startsWith(prefix) && !path.slice(prefix.length).includes('/')) {
      entries.push({
        name: path.slice(prefix.length),
        path,
        size: info.size,
        isFile: () => true,
        isDirectory: () => false,
      });
    }
  }
  return entries;
});

export const getFSInfo = jest.fn(async () => ({
  totalSpace: 16 * 1024 * 1024 * 1024,
  freeSpace: mockFreeSpaceBytes,
}));

export const stopDownload = jest.fn((_jobId: number) => {});

export const downloadFile = jest.fn(
  (options: {
    fromUrl: string;
    toFile: string;
    begin?: (res: {statusCode: number; contentLength: number}) => void;
    progress?: (res: {bytesWritten: number; contentLength: number}) => void;
  }) => {
    const jobId = nextJobId++;
    const promise = (async () => {
      if (customDownloadHandler) {
        const res = await customDownloadHandler(options);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          __setMockFile(options.toFile, res.finalSize ?? res.bytesWritten);
        }
        return {
          jobId,
          statusCode: res.statusCode,
          bytesWritten: res.bytesWritten,
        };
      }
      const defaultSize = 1024 * 256;
      options.begin?.({statusCode: 200, contentLength: defaultSize});
      options.progress?.({bytesWritten: defaultSize, contentLength: defaultSize});
      __setMockFile(options.toFile, defaultSize);
      return {jobId, statusCode: 200, bytesWritten: defaultSize};
    })();
    return {jobId, promise};
  },
);
