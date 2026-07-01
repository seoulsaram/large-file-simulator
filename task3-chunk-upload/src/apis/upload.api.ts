// 업로드 세션 생성(또는 기존 세션 복원) 요청 페이로드
export interface UploadInitRequest {
  fileName: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  chunkCount: number;
}

export interface UploadInitResponse {
  uploadId: string;
  uploadedChunkIndexes: number[];
  completed: boolean;
}

export interface UploadChunkRequest {
  uploadId: string;
  chunkIndex: number;
  chunkSizeBytes: number;
  chunkCount: number;
}

export interface UploadChunkResponse {
  uploadId: string;
  uploadedChunkIndexes: number[];
  speedBytesPerSec: number;
  estimatedSecondsRemaining: number;
}

export interface UploadStatusResponse {
  uploadId: string;
  uploadedChunkIndexes: number[];
  chunkCount: number;
  completed: boolean;
}

// 공통 응답 파서: 실패 응답이면 메시지를 Error로 통일
const asJson = async <T>(response: Response): Promise<T> => {
  if (!response.ok) {
    const errorBody = await response
      .json()
      .catch(() => ({ message: 'Unknown upload error' }));
    throw new Error(errorBody.message ?? 'Unknown upload error');
  }

  return response.json() as Promise<T>;
};

export const uploadApi = {
  // 업로드 세션 초기화
  // 파일 정보를 보내 서버에 업로드 세션을 개설하거나, 기존에 올리다 멈춘 기록이 있다면 복원된 정보를 받아옴
  init: async (payload: UploadInitRequest): Promise<UploadInitResponse> => {
    const response = await fetch('/api/upload/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    return asJson<UploadInitResponse>(response);
  },

  // 단일 청크 업로드
  uploadChunk: async (
    payload: UploadChunkRequest,
  ): Promise<UploadChunkResponse> => {
    const response = await fetch('/api/upload/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    return asJson<UploadChunkResponse>(response);
  },

  // 업로드 상태 동기화(새로고침 복구 시 사용)
  getStatus: async (uploadId: string): Promise<UploadStatusResponse> => {
    const response = await fetch(`/api/upload/status/${uploadId}`);
    return asJson<UploadStatusResponse>(response);
  },

  // 업로드 완료 처리
  complete: async (uploadId: string): Promise<{ success: boolean }> => {
    const response = await fetch('/api/upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    });

    return asJson<{ success: boolean }>(response);
  },
};
