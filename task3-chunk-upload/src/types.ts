export type MockFileType = 'document' | 'video' | 'image' | 'archive';

export type UploadStatus =
  | 'pending'
  | 'uploading'
  | 'paused'
  | 'failed'
  | 'completed';

export interface MockUploadFile {
  id: string;
  name: string;
  type: MockFileType;
  sizeBytes: number;
  lastModified: string;
  chunkSizeBytes: number;
  chunkCount: number;
  uploadedChunkIndexes: number[];
  status: UploadStatus;
  speedBytesPerSec: number | null;
  estimatedSecondsRemaining: number | null;
}

export interface UploadSummary {
  totalFiles: number;
  totalBytes: number;
  totalChunks: number;
  uploadedChunks: number;
}
