import { delay, http, HttpResponse } from 'msw';

const STORAGE_KEY = 'task3-upload-sessions';

interface StoredUploadSession {
  uploadId: string;
  fileName: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  chunkCount: number;
  uploadedChunkIndexes: number[];
  completed: boolean;
}

interface SessionStore {
  sessions: Record<string, StoredUploadSession>;
}

const readStore = (): SessionStore => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { sessions: {} };
    }

    const parsed = JSON.parse(raw) as SessionStore;
    return parsed.sessions ? parsed : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
};

const writeStore = (store: SessionStore): void => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
};

const randomInt = (min: number, max: number): number => {
  return Math.floor(Math.random() * (max - min + 1)) + min;
};

const makeUploadId = () => {
  return `upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

export const handlers = [
  http.post('/api/upload/init', async ({ request }) => {
    const body = (await request.json()) as {
      fileName: string;
      sizeBytes: number;
      chunkSizeBytes: number;
      chunkCount: number;
    };

    const store = readStore();

    const existingSession = Object.values(store.sessions).find(
      (session) =>
        session.fileName === body.fileName &&
        session.sizeBytes === body.sizeBytes &&
        session.chunkSizeBytes === body.chunkSizeBytes,
    );

    if (existingSession) {
      return HttpResponse.json({
        uploadId: existingSession.uploadId,
        uploadedChunkIndexes: existingSession.uploadedChunkIndexes,
        completed: existingSession.completed,
      });
    }

    const uploadId = makeUploadId();
    store.sessions[uploadId] = {
      uploadId,
      fileName: body.fileName,
      sizeBytes: body.sizeBytes,
      chunkSizeBytes: body.chunkSizeBytes,
      chunkCount: body.chunkCount,
      uploadedChunkIndexes: [],
      completed: false,
    };
    writeStore(store);

    return HttpResponse.json({
      uploadId,
      uploadedChunkIndexes: [],
      completed: false,
    });
  }),

  http.post('/api/upload/chunk', async ({ request }) => {
    const body = (await request.json()) as {
      uploadId: string;
      chunkIndex: number;
      chunkSizeBytes: number;
      chunkCount: number;
    };

    await delay(randomInt(100, 500));

    if (Math.random() < 0.15) {
      return HttpResponse.json(
        { message: 'Random chunk upload failure' },
        { status: 500 },
      );
    }

    const store = readStore();
    const session = store.sessions[body.uploadId];
    if (!session) {
      return HttpResponse.json(
        { message: 'Upload session not found' },
        { status: 404 },
      );
    }

    if (!session.uploadedChunkIndexes.includes(body.chunkIndex)) {
      session.uploadedChunkIndexes.push(body.chunkIndex);
      session.uploadedChunkIndexes.sort((a, b) => a - b);
    }

    if (session.uploadedChunkIndexes.length >= session.chunkCount) {
      session.completed = true;
    }

    writeStore(store);

    const speedBytesPerSec = randomInt(2, 14) * 1024 * 1024;
    const remainingChunkCount = Math.max(
      0,
      session.chunkCount - session.uploadedChunkIndexes.length,
    );
    const estimatedSecondsRemaining = Math.ceil(
      (remainingChunkCount * body.chunkSizeBytes) / speedBytesPerSec,
    );

    return HttpResponse.json({
      uploadId: session.uploadId,
      uploadedChunkIndexes: session.uploadedChunkIndexes,
      speedBytesPerSec,
      estimatedSecondsRemaining,
    });
  }),

  http.get('/api/upload/status/:uploadId', ({ params }) => {
    const uploadId = String(params.uploadId);
    const store = readStore();
    const session = store.sessions[uploadId];

    if (!session) {
      return HttpResponse.json(
        { message: 'Upload session not found' },
        { status: 404 },
      );
    }

    return HttpResponse.json({
      uploadId: session.uploadId,
      uploadedChunkIndexes: session.uploadedChunkIndexes,
      chunkCount: session.chunkCount,
      completed: session.completed,
    });
  }),

  http.post('/api/upload/complete', async ({ request }) => {
    const body = (await request.json()) as { uploadId: string };

    const store = readStore();
    const session = store.sessions[body.uploadId];

    if (!session) {
      return HttpResponse.json(
        { message: 'Upload session not found' },
        { status: 404 },
      );
    }

    session.completed = true;
    writeStore(store);

    return HttpResponse.json({ success: true });
  }),
];
