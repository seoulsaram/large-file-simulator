import type { UploadStatus } from './status.type';

export interface QueueFileInput {
  file: File;
  sourcePath?: string;
}

export interface UploadQueueItem extends QueueFileInput {
  id: string;
  file: File;
  sourcePath?: string;
  serverId?: string; //서버측 업로드 완료 후 발급되는 아이디
  status: UploadStatus;
  progress: number;
  uploadedBytes: number; //현재까지 업로드 완료된 파일크기
  speedMbps: number; //현재 업로드 속도
  etaSeconds: number | null; //업로드 완료까지 남은 시간. null인 경우 ETA 계산 불가 (예: 업로드 시작 전)
  autoRetryCount: number; //자동 재시도 횟수 (네트워크 오류 등으로 인한 실패 시)
  totalAttempts: number; //총 업로드 시도 횟수 (자동 재시도 포함)
  errorMessage?: string; //업로드 실패 시 에러 메시지
  baseDelayMsPerMb: number; //업로드 지연시간 (파일 크기 1MB당 지연 시간)
  failAtRatio: number | null;
}
