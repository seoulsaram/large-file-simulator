import { create } from 'zustand';
import type { QueueFileInput, UploadQueueItem } from '../types/file.type';

interface UploadQueueState {
  items: UploadQueueItem[];
  enqueueFiles: (files: QueueFileInput[]) => void;
}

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
    }));

    set((state) => ({
      items: [...state.items, ...queueItems],
    }));
  },
}));
