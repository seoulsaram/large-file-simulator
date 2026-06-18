import { create } from 'zustand';
import type { QueueFileInput, UploadQueueItem } from '../types/file.type';
import { uploadApi } from '../apis/upload.api';
import type { UploadControl } from '../types/upload-session.type';

const MB = 1024 * 1024;
const TICK_MS = 250;

interface UploadQueueState {
  items: UploadQueueItem[];
  activeUploadId?: string;
  enqueueFiles: (files: QueueFileInput[]) => void;
}

const wait = (ms: number) =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

const controls = new Map<string, UploadControl>();

const ensureControl = (id: string) => {
  const existing = controls.get(id);
  if (existing) {
    return existing;
  }

  const created: UploadControl = {
    pauseRequested: false,
    cancelRequested: false,
  };

  controls.set(id, created);
  return created;
};

const updateItem = (
  id: string,
  updater: (item: UploadQueueItem) => UploadQueueItem,
) => {
  useUploadQueueStore.setState((state) => ({
    items: state.items.map((item) => (item.id === id ? updater(item) : item)),
  }));
};

const clearActiveUpload = (id: string) => {
  useUploadQueueStore.setState((state) =>
    state.activeUploadId === id ? { activeUploadId: undefined } : {},
  );
};

const startNextUpload = () => {
  /* 서버 업로드 로직
  -한 번에 한 파일
  -진행률, 속도(MB/s), 예상 시간 표시
  -상태 업데이트
  -자동으로 다음 파일 업로드
  -실패 시 최대 3회 재시도
  */

  const nextId = getNextPendingItemId();
  if (!nextId) return;

  runUpload(nextId);
};

const getNextPendingItemId = (): string | undefined => {
  const state = useUploadQueueStore.getState();

  // 이미 업로드 중인 파일이 있으면 다음 파일을 가져오지 않음
  if (state.activeUploadId) {
    return undefined;
  }

  const pendingItem = state.items.find((item) => item.status === 'pending');

  if (!pendingItem) return undefined;

  // 업로드 시작하는 파일의 ID를 activeUploadId로 설정
  useUploadQueueStore.setState({ activeUploadId: pendingItem?.id });
  return pendingItem?.id;
};

const runUpload = async (id: string) => {
  const state = useUploadQueueStore.getState();
  const item = state.items.find((entry) => entry.id === id);
  if (!item || item.status !== 'pending') {
    clearActiveUpload(id);
    startNextUpload();
    return;
  }

  const control = ensureControl(id);
  control.pauseRequested = false;
  control.cancelRequested = false;

  try {
    let nextServerId = item.serverId;
    let nextBaseDelay = item.baseDelayMsPerMb;
    let nextFailAtRatio = item.failAtRatio;

    if (item.serverId) {
      /* TODO: 다운로드 재개 */
    } else {
      const started = await uploadApi.startUpload(item.file);
      nextServerId = started.session.id;
      nextBaseDelay = started.profile.baseDelayMsPerMb;
      nextFailAtRatio = started.profile.failAtRatio;
    }

    updateItem(id, (current) => ({
      ...current,
      serverId: nextServerId,
      baseDelayMsPerMb: nextBaseDelay,
      failAtRatio: nextFailAtRatio,
      totalAttempts: current.totalAttempts + 1,
      status: 'uploading',
      errorMessage: undefined,
    }));

    await simulateUpload(id);
  } catch (error) {
    console.error('업로드 중 오류 발생:', error);
    /* TODO: 업로드 실패 처리 */
  }
};

const simulateUpload = async (id: string) => {
  while (true) {
    const state = useUploadQueueStore.getState();
    const item = state.items.find((entry) => entry.id === id);
    const control = ensureControl(id);

    if (!item) {
      finalizeUpload(id);
      return;
    }

    if (control.cancelRequested) {
      /* TODO: */
    }

    if (control.pauseRequested) {
      /* TODO: */
    }

    if (item.uploadedBytes >= item.file.size) {
      updateItem(id, (current) => ({
        ...current,
        status: 'completed',
        progress: 100,
        uploadedBytes: current.file.size,
        speedMbps: 0,
        etaSeconds: 0,
        errorMessage: undefined,
      }));

      finalizeUpload(id);
      return;
    }

    await wait(TICK_MS);

    const latest = useUploadQueueStore
      .getState()
      .items.find((entry) => entry.id === id);
    if (!latest) {
      finalizeUpload(id);
      return;
    }

    const baseSpeedBytesPerSecond = (MB * 1000) / latest.baseDelayMsPerMb;
    const speedFactor = 0.72 + Math.random() * 0.62;
    const bytesPerSecond = baseSpeedBytesPerSecond * speedFactor;
    const uploadedBytes = Math.min(
      latest.file.size,
      latest.uploadedBytes + (bytesPerSecond * TICK_MS) / 1000,
    );
    const nextProgress = Number(
      ((uploadedBytes / latest.file.size) * 100).toFixed(1),
    );

    if (
      latest.failAtRatio !== null &&
      uploadedBytes / latest.file.size >= latest.failAtRatio
    ) {
      throw new Error('네트워크 오류가 발생했습니다.');
    }

    updateItem(id, (current) => ({
      ...current,
      status: 'uploading',
      uploadedBytes,
      progress: nextProgress,
      speedMbps: bytesPerSecond / MB,
      etaSeconds:
        bytesPerSecond > 0
          ? (current.file.size - uploadedBytes) / bytesPerSecond
          : null,
    }));
  }
};

const finalizeUpload = (id: string) => {
  controls.delete(id);
  clearActiveUpload(id);
  startNextUpload();
};

export const useUploadQueueStore = create<UploadQueueState>((set) => ({
  items: [],
  activeUploadId: undefined,
  enqueueFiles: (files) => {
    const queueItems: UploadQueueItem[] = files.map(({ file, sourcePath }) => ({
      id: crypto.randomUUID(),
      file,
      sourcePath,
      status: 'pending',
      progress: 0,
      uploadedBytes: 0,
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: 0,
      totalAttempts: 0,
      baseDelayMsPerMb: 150,
      failAtRatio: null,
    }));

    set((state) => ({
      items: [...state.items, ...queueItems],
    }));

    startNextUpload();
  },
}));
