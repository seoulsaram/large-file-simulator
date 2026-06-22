import type {
  MockFileType,
  MockUploadFile,
  UploadStatus,
  UploadSummary,
} from '../types';

const MB = 1024 * 1024;

const FILE_TYPE_POOL: MockFileType[] = [
  'document',
  'video',
  'image',
  'archive',
];

const FILE_NAME_BY_TYPE: Record<MockFileType, string[]> = {
  document: ['proposal', 'spec', 'report', 'summary', 'meeting-notes'],
  video: ['demo', 'intro', 'session', 'trailer', 'walkthrough'],
  image: ['hero-banner', 'thumbnail', 'diagram', 'poster', 'photo-pack'],
  archive: ['backup', 'release', 'dataset', 'assets', 'bundle'],
};

const FILE_EXT_BY_TYPE: Record<MockFileType, string[]> = {
  document: ['pdf', 'docx', 'txt', 'md'],
  video: ['mp4', 'mov', 'webm'],
  image: ['png', 'jpg', 'webp'],
  archive: ['zip', '7z', 'tar'],
};

const pickRandom = <T>(list: T[]): T => {
  const index = Math.floor(Math.random() * list.length);
  return list[index];
};

const randomInt = (min: number, max: number): number => {
  return Math.floor(Math.random() * (max - min + 1)) + min;
};

const createFileName = (type: MockFileType, index: number): string => {
  const base = pickRandom(FILE_NAME_BY_TYPE[type]);
  const ext = pickRandom(FILE_EXT_BY_TYPE[type]);
  return `${base}-${index + 1}.${ext}`;
};

const createSizeByType = (type: MockFileType): number => {
  if (type === 'video') return randomInt(120, 850) * MB;
  if (type === 'archive') return randomInt(40, 420) * MB;
  if (type === 'image') return randomInt(5, 60) * MB;
  return randomInt(2, 80) * MB;
};

const createStatus = (): UploadStatus => {
  const roll = Math.random();
  if (roll < 0.45) return 'completed';
  if (roll < 0.7) return 'uploading';
  if (roll < 0.82) return 'paused';
  if (roll < 0.9) return 'failed';
  return 'pending';
};

export const generateMockUploadFiles = (
  count = 60,
  chunkSizeBytes = 5 * MB,
): MockUploadFile[] => {
  const items: MockUploadFile[] = [];

  for (let i = 0; i < count; i++) {
    const type = pickRandom(FILE_TYPE_POOL);
    const sizeBytes = createSizeByType(type);
    const chunkCount = Math.max(1, Math.ceil(sizeBytes / chunkSizeBytes));
    const status = createStatus();

    let uploadedChunkCount = 0;
    if (status === 'completed') uploadedChunkCount = chunkCount;
    else if (status === 'uploading')
      uploadedChunkCount = randomInt(
        Math.floor(chunkCount * 0.15),
        Math.max(1, Math.floor(chunkCount * 0.9)),
      );
    else if (status === 'paused' || status === 'failed')
      uploadedChunkCount = randomInt(
        0,
        Math.max(0, Math.floor(chunkCount * 0.7)),
      );

    const uploadedChunkIndexes = Array.from(
      { length: uploadedChunkCount },
      (_, index) => index,
    );

    const speedBytesPerSec =
      status === 'uploading' ? randomInt(2, 14) * MB : null;

    const remainingBytes = Math.max(
      0,
      sizeBytes - uploadedChunkCount * chunkSizeBytes,
    );
    const estimatedSecondsRemaining =
      status === 'uploading' && speedBytesPerSec
        ? Math.ceil(remainingBytes / speedBytesPerSec)
        : null;

    items.push({
      id: `upload-file-${i + 1}`,
      name: createFileName(type, i),
      type,
      sizeBytes,
      lastModified: new Date(
        Date.now() - randomInt(1, 60) * 24 * 60 * 60 * 1000,
      ).toISOString(),
      chunkSizeBytes,
      chunkCount,
      uploadedChunkIndexes,
      status,
      speedBytesPerSec,
      estimatedSecondsRemaining,
    });
  }

  return items;
};

export const summarizeUploads = (items: MockUploadFile[]): UploadSummary => {
  return items.reduce<UploadSummary>(
    (accumulator, item) => {
      accumulator.totalFiles += 1;
      accumulator.totalBytes += item.sizeBytes;
      accumulator.totalChunks += item.chunkCount;
      accumulator.uploadedChunks += item.uploadedChunkIndexes.length;
      return accumulator;
    },
    {
      totalFiles: 0,
      totalBytes: 0,
      totalChunks: 0,
      uploadedChunks: 0,
    },
  );
};

export const formatBytes = (bytes: number): string => {
  if (bytes <= 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1024, exponent);

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[exponent]}`;
};

export const formatDuration = (seconds: number | null): string => {
  if (seconds === null) return '-';
  if (seconds <= 0) return '0s';

  const hour = Math.floor(seconds / 3600);
  const minute = Math.floor((seconds % 3600) / 60);
  const second = seconds % 60;

  if (hour > 0) return `${hour}h ${minute}m`;
  if (minute > 0) return `${minute}m ${second}s`;
  return `${second}s`;
};
