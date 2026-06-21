import type { UploadStatus } from './status.type';

export interface UploadSession {
  id: string;
  fileName: string;
  fileSize: number;
  progress: number;
  status: Exclude<UploadStatus, 'cancelled'>;
}

export interface UploadStatusSnapshot extends UploadSession {
  uploadedBytes: number;
  chunkSize: number;
  totalChunks: number;
  uploadedChunkIndices: number[];
}

export interface UploadChunkResult {
  sessionId: string;
  chunkIndex: number;
  uploadedBytes: number;
  progress: number;
  uploadedChunkIndices: number[];
  status: Exclude<UploadStatus, 'cancelled'>;
}

export interface UploadProfile {
  baseDelayMsPerMb: number;
  failAtRatio: number | null; // 인위적 업로드 실패를 발생시킬 진행률 조건 (0.0 ~ 1.0, null이면 에러 없음)
}

export interface UploadControl {
  pauseRequested: boolean;
  cancelRequested: boolean;
}
