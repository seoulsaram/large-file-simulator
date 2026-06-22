import { create } from 'zustand';
import { uploadApi } from '../apis/upload.api';
import type { MockUploadFile } from '../types';
import { generateMockUploadFiles } from '../utils/mockfileGenerator';

const MAX_CONCURRENT_CHUNKS = 3;

const MAX_RETRY_ATTEMPTS = 4;
const INITIAL_BACKOFF_MS = 1000;
const UPLOAD_UI_STORAGE_KEY = 'task3-upload-ui-state';

// 파일별 중복 실행 방지용 러닝 집합
const runningFileIds = new Set<string>();

// localStorage에 남은 이전 MSW 업로드 세션을 클리어
const clearUploadSessions = () => {
  localStorage.removeItem('task3-upload-sessions');
};

interface PersistedUploadState {
  files: MockUploadFile[];
}

const readPersistedUploadState = (): PersistedUploadState | null => {
  try {
    const raw = localStorage.getItem(UPLOAD_UI_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as PersistedUploadState;
    return Array.isArray(parsed.files) ? parsed : null;
  } catch {
    return null;
  }
};

const writePersistedUploadState = (files: MockUploadFile[]) => {
  localStorage.setItem(UPLOAD_UI_STORAGE_KEY, JSON.stringify({ files }));
};

const clearPersistedUploadState = () => {
  localStorage.removeItem(UPLOAD_UI_STORAGE_KEY);
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

interface UploadStoreState {
  files: MockUploadFile[];
  isSimulationRunning: boolean;
  generateMockFiles: (count?: number) => void;
  startSimulation: () => Promise<void>;
  pauseSimulation: () => void;
  resumeSimulation: () => Promise<void>;
  resetSimulation: () => void;
  // 파일 단위 제어
  startFile: (fileId: string) => Promise<void>;
  pauseFile: (fileId: string) => void;
  resumeFile: (fileId: string) => Promise<void>;
  // 실패 청크만 골라서 재시도
  retryFailedChunks: (fileId: string) => Promise<void>;
  // 새로고침 후 uploading 상태 파일 자동 복구
  resumePersistedUploads: () => Promise<void>;
}

const updateFile = (
  files: MockUploadFile[],
  fileId: string,
  updater: (file: MockUploadFile) => MockUploadFile,
): MockUploadFile[] => {
  // 불변 업데이트 헬퍼: 특정 파일만 교체
  return files.map((file) => (file.id === fileId ? updater(file) : file));
};

const getById = (
  files: MockUploadFile[],
  fileId: string,
): MockUploadFile | null => {
  return files.find((file) => file.id === fileId) ?? null;
};

const persistedState = readPersistedUploadState();

export const useUploadStore = create<UploadStoreState>((set, get) => {
  // 청크 단위 업로드 + exponential backoff(1s -> 2s -> 4s)
  const uploadChunkWithRetry = async (
    fileId: string,
    chunkIndex: number,
  ): Promise<void> => {
    let attempt = 0;
    let backoffMs = INITIAL_BACKOFF_MS;

    while (attempt < MAX_RETRY_ATTEMPTS) {
      const current = getById(get().files, fileId);
      // paused면 해당 워커 즉시 중단
      if (!current || current.status === 'paused') {
        return;
      }

      if (!current.uploadId) {
        throw new Error('Upload session is not initialized');
      }

      try {
        const response = await uploadApi.uploadChunk({
          uploadId: current.uploadId,
          chunkIndex,
          chunkSizeBytes: current.chunkSizeBytes,
          chunkCount: current.chunkCount,
        });

        // 응답을 받기 전에 pause가 눌렸을 수 있으므로 현재 상태를 먼저 확인
        const currentStatus = getById(get().files, fileId)?.status;
        const isPaused = currentStatus === 'paused';

        set((state) => ({
          files: updateFile(state.files, fileId, (file) => ({
            ...file,
            // paused 상태는 덮어쓰지 않음
            status: file.status === 'paused' ? 'paused' : 'uploading',
            uploadedChunkIndexes: response.uploadedChunkIndexes,
            failedChunkIndexes: file.failedChunkIndexes.filter(
              (index) => index !== chunkIndex,
            ),
            speedBytesPerSec: isPaused ? null : response.speedBytesPerSec,
            estimatedSecondsRemaining: isPaused
              ? null
              : response.estimatedSecondsRemaining,
            lastError: null,
          })),
        }));

        if (isPaused) return;
        return;
      } catch (error) {
        attempt += 1;

        if (attempt >= MAX_RETRY_ATTEMPTS) {
          set((state) => ({
            files: updateFile(state.files, fileId, (file) => ({
              ...file,
              // 청크 하나가 최종 실패해도 다른 청크 업로드는 계속 진행
              status: file.status === 'paused' ? 'paused' : 'uploading',
              failedChunkIndexes: Array.from(
                new Set([...file.failedChunkIndexes, chunkIndex]),
              ),
              speedBytesPerSec: null,
              estimatedSecondsRemaining: null,
              lastError:
                error instanceof Error ? error.message : 'Chunk upload failed',
            })),
          }));

          return;
        }

        await sleep(backoffMs);
        backoffMs *= 2;
      }
    }
  };

  const runUploadForFile = async (fileId: string): Promise<void> => {
    if (runningFileIds.has(fileId)) {
      return;
    }

    runningFileIds.add(fileId);

    try {
      let current = getById(get().files, fileId);
      if (!current) {
        return;
      }

      if (!current.uploadId) {
        // 첫 실행이면 세션 생성
        const initResponse = await uploadApi.init({
          fileName: current.name,
          sizeBytes: current.sizeBytes,
          chunkSizeBytes: current.chunkSizeBytes,
          chunkCount: current.chunkCount,
        });

        set((state) => ({
          files: updateFile(state.files, fileId, (file) => ({
            ...file,
            uploadId: initResponse.uploadId,
            uploadedChunkIndexes: initResponse.uploadedChunkIndexes,
            status: initResponse.completed ? 'completed' : 'uploading',
            lastError: null,
          })),
        }));
      } else {
        try {
          // 재개 케이스: 서버 상태를 먼저 동기화
          const status = await uploadApi.getStatus(current.uploadId);
          set((state) => ({
            files: updateFile(state.files, fileId, (file) => ({
              ...file,
              uploadedChunkIndexes: status.uploadedChunkIndexes,
              status: status.completed ? 'completed' : file.status,
            })),
          }));
        } catch {
          // Ignore status sync error and continue with current state.
        }
      }

      while (true) {
        current = getById(get().files, fileId);
        if (!current) {
          break;
        }

        if (current.status === 'paused') {
          break;
        }

        if (current.uploadedChunkIndexes.length >= current.chunkCount) {
          if (current.uploadId) {
            await uploadApi.complete(current.uploadId);
          }

          set((state) => ({
            files: updateFile(state.files, fileId, (file) => ({
              ...file,
              status: 'completed',
              speedBytesPerSec: null,
              estimatedSecondsRemaining: 0,
              lastError: null,
            })),
          }));
          break;
        }

        const uploadedSet = new Set(current.uploadedChunkIndexes);
        const failedSet = new Set(current.failedChunkIndexes);
        const pendingChunkIndexes: number[] = [];

        for (let index = 0; index < current.chunkCount; index += 1) {
          // 이미 성공한 청크와 최종 실패로 분류된 청크는 자동 큐에서 제외
          if (!uploadedSet.has(index) && !failedSet.has(index)) {
            pendingChunkIndexes.push(index);
          }
        }

        if (pendingChunkIndexes.length === 0) {
          // 더 진행할 청크는 없고 실패 청크가 남아 있으면 최종 failed 처리
          if (current.failedChunkIndexes.length > 0) {
            set((state) => ({
              files: updateFile(state.files, fileId, (file) => ({
                ...file,
                status: 'failed',
                speedBytesPerSec: null,
                estimatedSecondsRemaining: null,
              })),
            }));
            break;
          }

          continue;
        }

        const queue = [...pendingChunkIndexes];
        const workerCount = Math.min(MAX_CONCURRENT_CHUNKS, queue.length);

        // 슬라이딩 동시성: 워커가 끝나는 즉시 다음 청크를 가져감
        const workers = Array.from({ length: workerCount }, async () => {
          while (queue.length > 0) {
            const chunkIndex = queue.shift();
            if (chunkIndex === undefined) {
              break;
            }

            await uploadChunkWithRetry(fileId, chunkIndex);

            const latest = getById(get().files, fileId);
            if (!latest || latest.status === 'paused') {
              break;
            }
          }
        });

        const results = await Promise.allSettled(workers);

        const hasFailure = results.some(
          (result) => result.status === 'rejected',
        );
        if (hasFailure) {
          const latest = getById(get().files, fileId);
          if (latest?.status === 'paused') {
            break;
          }
        }
      }
    } finally {
      runningFileIds.delete(fileId);
    }
  };

  return {
    files: persistedState?.files ?? [],
    isSimulationRunning: false,

    generateMockFiles: (count = 20) => {
      // 새 파일 세트를 만들 때 이전 localStorage 세션도 같이 초기화
      clearUploadSessions();
      clearPersistedUploadState();
      const nextFiles = generateMockUploadFiles(count);
      set({ files: nextFiles, isSimulationRunning: false });
      runningFileIds.clear();
    },

    startSimulation: async () => {
      // 완료 파일 제외하고 업로드 시작
      const targets = get().files.filter((file) => file.status !== 'completed');

      if (targets.length === 0) {
        return;
      }

      set((state) => ({
        isSimulationRunning: true,
        files: state.files.map((file) =>
          file.status === 'completed' ? file : { ...file, status: 'uploading' },
        ),
      }));

      await Promise.all(targets.map((file) => runUploadForFile(file.id)));

      const hasUploading = get().files.some(
        (file) => file.status === 'uploading',
      );
      if (!hasUploading) {
        set({ isSimulationRunning: false });
      }
    },

    pauseSimulation: () => {
      // 업로드 중 파일만 paused로 전환
      set((state) => ({
        isSimulationRunning: false,
        files: state.files.map((file) =>
          file.status === 'uploading'
            ? {
                ...file,
                status: 'paused',
                speedBytesPerSec: null,
                estimatedSecondsRemaining: null,
              }
            : file,
        ),
      }));
    },

    resumeSimulation: async () => {
      // paused 파일만 다시 워커에 태움
      const targets = get().files.filter((file) => file.status === 'paused');
      if (targets.length === 0) {
        return;
      }

      set((state) => ({
        isSimulationRunning: true,
        files: state.files.map((file) =>
          file.status === 'paused' ? { ...file, status: 'uploading' } : file,
        ),
      }));

      await Promise.all(targets.map((file) => runUploadForFile(file.id)));

      const hasUploading = get().files.some(
        (file) => file.status === 'uploading',
      );
      if (!hasUploading) {
        set({ isSimulationRunning: false });
      }
    },

    resetSimulation: () => {
      clearUploadSessions();
      clearPersistedUploadState();
      set({ files: [], isSimulationRunning: false });
      runningFileIds.clear();
    },

    startFile: async (fileId: string) => {
      const target = getById(get().files, fileId);
      if (
        !target ||
        target.status === 'completed' ||
        target.status === 'uploading'
      ) {
        return;
      }

      set((state) => ({
        files: updateFile(state.files, fileId, (file) => ({
          ...file,
          status: 'uploading',
        })),
      }));

      await runUploadForFile(fileId);
    },

    pauseFile: (fileId: string) => {
      const target = getById(get().files, fileId);
      if (!target || target.status !== 'uploading') {
        return;
      }

      set((state) => ({
        files: updateFile(state.files, fileId, (file) => ({
          ...file,
          status: 'paused',
          speedBytesPerSec: null,
          estimatedSecondsRemaining: null,
        })),
      }));
    },

    resumeFile: async (fileId: string) => {
      const target = getById(get().files, fileId);
      if (!target || target.status !== 'paused') {
        return;
      }

      set((state) => ({
        files: updateFile(state.files, fileId, (file) => ({
          ...file,
          status: 'uploading',
        })),
      }));

      await runUploadForFile(fileId);
    },

    retryFailedChunks: async (fileId: string) => {
      const target = getById(get().files, fileId);
      // 실패 청크가 없으면 아무것도 하지 않음
      if (!target || target.failedChunkIndexes.length === 0) {
        return;
      }

      // 실패 청크를 pending 상태로 되돌리고 uploading으로 전환
      set((state) => ({
        files: updateFile(state.files, fileId, (file) => {
          const retriedSet = new Set(file.failedChunkIndexes);
          return {
            ...file,
            status: 'uploading',
            // 실패했던 청크를 업로드 목록에서 제거해 재업로드 대상으로 만듦
            uploadedChunkIndexes: file.uploadedChunkIndexes.filter(
              (idx) => !retriedSet.has(idx),
            ),
            failedChunkIndexes: [],
            lastError: null,
            speedBytesPerSec: null,
            estimatedSecondsRemaining: null,
          };
        }),
      }));

      await runUploadForFile(fileId);
    },

    resumePersistedUploads: async () => {
      const targets = get().files.filter((file) => file.status === 'uploading');
      if (targets.length === 0) {
        return;
      }

      set({ isSimulationRunning: true });

      await Promise.all(targets.map((file) => runUploadForFile(file.id)));

      const hasUploading = get().files.some(
        (file) => file.status === 'uploading',
      );
      if (!hasUploading) {
        set({ isSimulationRunning: false });
      }
    },
  };
});

useUploadStore.subscribe((state) => {
  writePersistedUploadState(state.files);
});
