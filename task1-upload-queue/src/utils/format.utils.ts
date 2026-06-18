import type { UploadStatus } from '../types/status.type';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export const formatBytes = (value: number) => {
  if (value <= 0) {
    return '0 B';
  }

  const index = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    BYTE_UNITS.length - 1,
  );

  const amount = value / 1024 ** index;
  const digits = amount >= 100 ? 0 : amount >= 10 ? 1 : 2;

  return `${amount.toFixed(digits)} ${BYTE_UNITS[index]}`;
};

export const formatSpeed = (value: number) => `${value.toFixed(2)} MB/s`;

export const formatDuration = (value: number | null) => {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return '--';
  }

  const totalSeconds = Math.ceil(value);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes === 0) {
    return `${seconds}s`;
  }

  return `${minutes}m ${seconds}s`;
};

export const formatStatus = (status: UploadStatus) => {
  switch (status) {
    case 'pending':
      return '대기';
    case 'uploading':
      return '업로드 중';
    case 'paused':
      return '일시정지';
    case 'completed':
      return '완료';
    case 'failed':
      return '실패';
    case 'cancelled':
      return '취소됨';
    default:
      return status;
  }
};
