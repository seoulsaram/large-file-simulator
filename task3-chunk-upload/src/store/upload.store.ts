import { create } from 'zustand';
import { uploadApi } from '../apis/upload.api';
import type { MockUploadFile } from '../types';
import { generateMockUploadFiles } from '../utils/mockfileGenerator';

//한 파일 내에서 동시에 보낼 최대 청크 개수(병럴로 보내는 청크 개수 제한)
const MAX_CONCURRENT_CHUNKS = 3;

//청크 전송 실패 시 최대 재시도횟수
const MAX_RETRY_ATTEMPTS = 4;

//첫 에러 발생 시 재시도 대기 시간의 기점(1초)
const INITIAL_BACKOFF_MS = 1000;

//프론트엔드의 화면 상태(파일 목록)을 저장할 로컬스토리지 키값
const UPLOAD_UI_STORAGE_KEY = 'task3-upload-ui-state';

/* 
비동기 루프 안에서 특정 파일 업로드 프로세스가 동시에 두 번 이상 겹쳐 가동되는
것을 방지하기 위해, 현재 엔진이 돌아가고 있는 파일 id를 Set으로 관리
*/
const runningFileIds = new Set<string>();

// localStorage에 남은 이전 MSW 업로드 세션을 클리어
const clearUploadSessions = () => {
  localStorage.removeItem('task3-upload-sessions');
};

interface PersistedUploadState {
  files: MockUploadFile[];
}

/* 
유저가 화면에서 보던 파일 업로드 진척도 목록을
로컬스토리지와 동기화하기 위한 읽기/쓰기/지우기 함수들
*/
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

//재시도 전에 지수 백오프 시간 동안 메인 프로세스를 잠시 멈추게 하는 함수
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

//진행중이던 업로드 세션이 남아있다면, 새로고침 후에도 이어서 업로드를 재개할 수 있도록
//로컬스토리지에서 이전 상태를 읽어와 초기값으로 세팅
const persistedState = readPersistedUploadState();

export const useUploadStore = create<UploadStoreState>((set, get) => {
  // 특정 파일(fileId)의 단 한 조각(chunkIndex)을 책임지고 전송하는 비동기 워커 함수
  const uploadChunkWithRetry = async (
    fileId: string,
    chunkIndex: number,
  ): Promise<void> => {
    let attempt = 0;
    let backoffMs = INITIAL_BACKOFF_MS;

    //최대 4번의 재시도 루프를 돈다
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
        //청크 업로드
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

  /* 
  단일 파일 연속 업로드 스캐줄러.
  특정 파일 하나를 완전히 끝마치거나 일시정지될 때까지 무한 관제하는 함수
  */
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
            //서버에서 받은 uploadId와 이미 업로드된 청크 인덱스 배열을 상태에 반영
            uploadId: initResponse.uploadId,
            uploadedChunkIndexes: initResponse.uploadedChunkIndexes,
            status: initResponse.completed ? 'completed' : 'uploading',
            lastError: null,
          })),
        }));
      } else {
        try {
          // 재개 케이스: 서버 상태를 먼저 동기화
          // 만약 uploadId가 이미 있는 파일이라면, 서버 상태 조회 api를 호출해
          //내가 어디까지 받아뒀나? 하고 물어본 뒤 완료 배열 정보를 최신화 함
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

      //메인 관제 루프
      // 파일 업로드가 끝날 때까지 멈추지 않음.
      //중간에 유저가 정지 명령을 내리면 break로 탈출함
      while (true) {
        current = getById(get().files, fileId);
        if (!current) {
          break;
        }

        if (current.status === 'paused') {
          break;
        }

        //최종 완료 검사
        //성공한 조각의 수와 전체 조각 수가 맞아떨어지면 서버에 완료를 알림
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

        /* 
        대기열 큐 필터링
        아직 전송되지 않은 순수 잔여 조각들을 모음.
        Set.has 고속탐색을 활용해 이미 성공했거나 4번 최종 실패된 인덱스는
        큐 목록에서 원천 배제함
        */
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

        // 남은 스택 목록(queue)에서 스레드 개수(최대3개)만큼
        //병렬의 가상 워커 배열을 생성
        const queue = [...pendingChunkIndexes];
        const workerCount = Math.min(MAX_CONCURRENT_CHUNKS, queue.length);

        // 슬라이딩 동시성: 워커가 끝나는 즉시 다음 청크를 가져감
        const workers = Array.from({ length: workerCount }, async () => {
          //각 워커 내부에서 아래 while 루프를 돌며
          //공용 대기열의 맨 앞 대가리 조각을 먼저 선점하여 추출(shift())하고
          // 앞서 만든 uploadChunkWithRetry를 동기적으로 수행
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

        //3개의 워커 스레드가 모두 연산을 일시정자히거나
        //대기열이 고갈되어 귀환할 때까지 락을 걸고 대기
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

// 스토어의 파일 진행률 데이터나 속도가 바뀔대마다 실시간 가로채기해서
//로컬스토리지에 백업
useUploadStore.subscribe((state) => {
  writePersistedUploadState(state.files);
});
