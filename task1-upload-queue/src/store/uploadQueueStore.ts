import { create } from 'zustand';
import type { QueueFileInput, UploadQueueItem } from '../types/file.type';
import { uploadApi } from '../apis/upload.api';
import type {
  UploadControl,
  UploadStatusSnapshot,
} from '../types/upload-session.type';

const MB = 1024 * 1024;
const MAX_AUTO_RETRIES = 3;
const CHUNK_MAX_RETRIES = 4;
const CHUNK_BACKOFF_BASE_MS = 400;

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

const applySnapshot = (
  id: string,
  snapshot: UploadStatusSnapshot,
  speedMbps: number,
  errorMessage?: string,
) => {
  updateItem(id, (current) => {
    const remainingBytes = Math.max(
      0,
      snapshot.fileSize - snapshot.uploadedBytes,
    );
    const etaSeconds = speedMbps > 0 ? remainingBytes / (speedMbps * MB) : null;

    return {
      ...current,
      serverId: snapshot.id,
      status: snapshot.status,
      progress: snapshot.progress,
      uploadedBytes: snapshot.uploadedBytes,
      speedMbps,
      etaSeconds,
      errorMessage,
    };
  });
};

const startNextUpload = () => {
  const nextId = getNextPendingItemId();
  if (!nextId) return;

  void runUpload(nextId);
};

const getNextPendingItemId = (): string | undefined => {
  const state = useUploadQueueStore.getState();

  if (state.activeUploadId) {
    return undefined;
  }

  const pendingItem = state.items.find((item) => item.status === 'pending');

  if (!pendingItem) return undefined;

  useUploadQueueStore.setState({ activeUploadId: pendingItem.id });
  return pendingItem.id;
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
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: nextRetryCount,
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
    speedMbps: 0,
    etaSeconds: null,
    errorMessage: `${message} 자동 재시도 한도를 초과했습니다.`,
  }));

  finalizeUpload(id);
};

const uploadChunkWithRetry = async (
  id: string,
  serverId: string,
  chunkIndex: number,
  chunk: Blob,
): Promise<number> => {
  for (let attempt = 1; attempt <= CHUNK_MAX_RETRIES; attempt += 1) {
    try {
      const startedAt = Date.now();
      await uploadApi.uploadChunk(serverId, chunkIndex, chunk);
      const elapsedSeconds = Math.max(0.001, (Date.now() - startedAt) / 1000);
      return chunk.size / elapsedSeconds / MB;
    } catch (error) {
      if (attempt === CHUNK_MAX_RETRIES) {
        throw error;
      }

      const backoffMs = CHUNK_BACKOFF_BASE_MS * 2 ** (attempt - 1);
      updateItem(id, (current) => ({
        ...current,
        errorMessage: `청크 #${chunkIndex} 업로드 실패. ${Math.round(backoffMs / 1000)}초 후 재시도합니다.`,
      }));
      await wait(backoffMs);
    }
  }

  throw new Error('청크 업로드 재시도가 모두 실패했습니다.');
};

const uploadRemainingChunks = async (id: string, serverId: string) => {
  while (true) {
    const state = useUploadQueueStore.getState();
    const item = state.items.find((entry) => entry.id === id);
    const control = ensureControl(id);

    if (!item) {
      finalizeUpload(id);
      return;
    }

    if (control.cancelRequested) {
      try {
        await uploadApi.cancelUpload(serverId);
      } catch {
        /*  */
      }

      updateItem(id, (current) => ({
        ...current,
        status: 'cancelled',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      finalizeUpload(id);
      return;
    }

    if (control.pauseRequested) {
      await uploadApi.pauseUpload(serverId);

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

    const snapshot = await uploadApi.getUploadStatus(serverId);
    applySnapshot(id, snapshot, item.speedMbps, undefined);

    if (snapshot.status === 'completed') {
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

    const uploadedSet = new Set(snapshot.uploadedChunkIndices);
    const nextChunkIndex = Array.from(
      { length: snapshot.totalChunks },
      (_, idx) => idx,
    ).find((idx) => !uploadedSet.has(idx));

    if (nextChunkIndex === undefined) {
      updateItem(id, (current) => ({
        ...current,
        status: 'completed',
        progress: 100,
        uploadedBytes: current.file.size,
        speedMbps: 0,
        etaSeconds: 0,
      }));
      finalizeUpload(id);
      return;
    }

    const start = nextChunkIndex * snapshot.chunkSize;
    const end = Math.min(item.file.size, start + snapshot.chunkSize);
    const chunk = item.file.slice(start, end);

    const speedMbps = await uploadChunkWithRetry(
      id,
      serverId,
      nextChunkIndex,
      chunk,
    );
    const refreshed = await uploadApi.getUploadStatus(serverId);
    applySnapshot(id, refreshed, speedMbps, undefined);
  }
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
    let serverId = item.serverId;

    if (serverId) {
      await uploadApi.resumeUpload(serverId);
    } else {
      const started = await uploadApi.startUpload(item.file);
      serverId = started.session.id;

      updateItem(id, (current) => ({
        ...current,
        baseDelayMsPerMb: started.profile.baseDelayMsPerMb,
        failAtRatio: started.profile.failAtRatio,
      }));
    }

    if (!serverId) {
      throw new Error('업로드 세션을 생성하지 못했습니다.');
    }

    updateItem(id, (current) => ({
      ...current,
      serverId,
      totalAttempts: current.totalAttempts + 1,
      status: 'uploading',
      speedMbps: 0,
      etaSeconds: null,
      errorMessage: undefined,
    }));

    await uploadRemainingChunks(id, serverId);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : '알 수 없는 업로드 오류가 발생했습니다.';
    await failUpload(id, message);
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
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: 0,
      totalAttempts: 0,
      errorMessage: undefined,
    }));

    startNextUpload();
  },
}));
