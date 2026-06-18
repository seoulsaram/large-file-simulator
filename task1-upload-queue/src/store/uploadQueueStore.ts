import { create } from 'zustand';
import type { QueueFileInput, UploadQueueItem } from '../types/file.type';
import { uploadApi } from '../apis/upload.api';
import type { UploadControl } from '../types/upload-session.type';

const MB = 1024 * 1024;
const TICK_MS = 2500;
const MAX_AUTO_RETRIES = 3;

interface UploadQueueState {
  items: UploadQueueItem[];
  activeUploadId?: string;
  enqueueFiles: (files: QueueFileInput[]) => void;
  pauseItem: (id: string) => void;
  resumeItem: (id: string) => void;
  cancelItem: (id: string) => Promise<void>;
  cancelAll: () => Promise<void>;
  retryItem: (id: string) => void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

const failUpload = async (id: string, message: string) => {
  const state = useUploadQueueStore.getState();
  const item = state.items.find((entry) => entry.id === id);
  if (!item) {
    clearActiveUpload(id);
    return;
  }

  const nextRetryCount = item.autoRetryCount + 1;
  if (nextRetryCount <= MAX_AUTO_RETRIES) {
    const backoffSeconds = 2 ** (nextRetryCount - 1);

    updateItem(id, (current) => ({
      ...current,
      status: 'pending',
      progress: 0,
      uploadedBytes: 0,
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: nextRetryCount,
      serverId: undefined,
      failAtRatio: null,
      errorMessage: `${message} ${backoffSeconds}초 후 재시도합니다. (${nextRetryCount}/${MAX_AUTO_RETRIES})`,
    }));

    await wait(backoffSeconds * 1000);

    const latest = useUploadQueueStore
      .getState()
      .items.find((entry) => entry.id === id);
    if (!latest || latest.status !== 'pending') {
      clearActiveUpload(id);
      startNextUpload();
      return;
    }

    void runUpload(id);
    return;
  }

  updateItem(id, (current) => ({
    ...current,
    status: 'failed',
    progress: 0,
    uploadedBytes: 0,
    speedMbps: 0,
    etaSeconds: null,
    serverId: undefined,
    failAtRatio: null,
    errorMessage: `${message} 자동 재시도 한도를 초과했습니다.`,
  }));

  finalizeUpload(id);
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
      await uploadApi.resumeUpload(item.serverId);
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
    const message =
      error instanceof Error
        ? error.message
        : '알 수 없는 업로드 오류가 발생했습니다.';
    await failUpload(id, message);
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
      updateItem(id, (current) => ({
        ...current,
        status: 'cancelled',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      if (item.serverId) {
        try {
          await uploadApi.cancelUpload(item.serverId);
        } catch {
          /*  */
        }
      }

      finalizeUpload(id);
      return;
    }

    if (control.pauseRequested) {
      if (item.serverId) {
        await uploadApi.pauseUpload(item.serverId);
      }

      updateItem(id, (current) => ({
        ...current,
        status: 'paused',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      finalizeUpload(id);
      return;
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
  pauseItem: (id) => {
    const item = useUploadQueueStore
      .getState()
      .items.find((entry) => entry.id === id);
    if (!item) {
      return;
    }

    if (item.status === 'pending') {
      updateItem(id, (current) => ({
        ...current,
        status: 'paused',
        errorMessage: undefined,
      }));

      if (useUploadQueueStore.getState().activeUploadId === id) {
        clearActiveUpload(id);
        startNextUpload();
      }

      return;
    }

    const control = ensureControl(id);
    control.pauseRequested = true;
  },

  resumeItem: (id) => {
    updateItem(id, (current) => ({
      ...current,
      status: 'pending',
      speedMbps: 0,
      etaSeconds: null,
      errorMessage: undefined,
    }));

    startNextUpload();
  },

  cancelItem: async (id) => {
    const state = useUploadQueueStore.getState();
    const target = state.items.find((item) => item.id === id);
    if (!target) {
      return;
    }

    const control = ensureControl(id);
    control.cancelRequested = true;

    if (target.status !== 'uploading') {
      updateItem(id, (current) => ({
        ...current,
        status: 'cancelled',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      if (target.serverId) {
        try {
          await uploadApi.cancelUpload(target.serverId);
        } catch {
          /*  */
        }
      }

      if (useUploadQueueStore.getState().activeUploadId === id) {
        clearActiveUpload(id);
      }

      startNextUpload();
    }
  },

  cancelAll: async () => {
    const state = useUploadQueueStore.getState();

    state.items.forEach((item) => {
      if (item.status === 'completed' || item.status === 'cancelled') {
        return;
      }

      const control = ensureControl(item.id);
      control.cancelRequested = true;
    });

    set((current) => ({
      activeUploadId: undefined,
      items: current.items.map((item) =>
        item.status === 'completed' || item.status === 'cancelled'
          ? item
          : {
              ...item,
              status: 'cancelled',
              speedMbps: 0,
              etaSeconds: null,
              errorMessage: undefined,
            },
      ),
    }));

    await Promise.allSettled(
      state.items
        .filter((item) => item.serverId)
        .map((item) => uploadApi.cancelUpload(item.serverId!)),
    );
  },

  retryItem: (id) => {
    updateItem(id, (current) => ({
      ...current,
      status: 'pending',
      progress: 0,
      uploadedBytes: 0,
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: 0,
      totalAttempts: 0,
      serverId: undefined,
      failAtRatio: null,
      errorMessage: undefined,
    }));

    startNextUpload();
  },
}));
