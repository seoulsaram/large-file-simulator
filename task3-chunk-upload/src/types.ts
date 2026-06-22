// 화면에 표시할 Mock 파일 유형
export type MockFileType = 'document' | 'video' | 'image' | 'archive';

// 업로드 수명주기 상태
export type UploadStatus =
  | 'pending'
  | 'uploading'
  | 'paused'
  | 'failed'
  | 'completed';

// 파일 1개의 업로드 진행 정보를 표현하는 모델
export interface MockUploadFile {
  id: string;
  // init API에서 발급받는 업로드 세션 ID
  uploadId: string | null;
  name: string;
  type: MockFileType;
  sizeBytes: number;
  lastModified: string;
  // 과제 요구사항 기준 기본 청크 크기(기본 5MB)
  chunkSizeBytes: number;
  chunkCount: number;
  // 재개/복구를 위해 업로드 완료/실패 청크 인덱스를 별도 관리
  uploadedChunkIndexes: number[];
  failedChunkIndexes: number[];
  status: UploadStatus;
  speedBytesPerSec: number | null;
  estimatedSecondsRemaining: number | null;
  // 마지막 실패 원인 메시지
  lastError: string | null;
}

// 상단 요약 카드 계산용 집계 타입
export interface UploadSummary {
  totalFiles: number;
  totalBytes: number;
  totalChunks: number;
  uploadedChunks: number;
}
