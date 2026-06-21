import { delay, http, HttpResponse } from 'msw';
import type {
  UploadChunkResult,
  UploadProfile,
  UploadStatusSnapshot,
  UploadSession,
} from './types/upload-session.type';

const MB = 1024 * 1024;

interface MockUploadSession extends UploadSession, UploadProfile {
  uploadedBytes: number;
  chunkSize: number;
  totalChunks: number;
  uploadedChunkIndices: number[];
  fileFingerprint: string;
  chunkFailureChance: number;
  chunkAttempts: Record<number, number>;
}

const sessions = new Map<string, MockUploadSession>();
const sessionByFingerprint = new Map<string, string>();

const chooseChunkSize = (fileSize: number) => {
  if (fileSize <= 10 * MB) {
    return 256 * 1024;
  }

  if (fileSize <= 100 * MB) {
    return 1024 * 1024;
  }

  return 2 * 1024 * 1024;
};

const createProfile = (fileSize: number) => {
  if (fileSize <= 5 * MB) {
    return {
      baseDelayMsPerMb: Math.round(70 + Math.random() * 45),
      failAtRatio: null,
      chunkFailureChance: 0.08,
    };
  }

  if (fileSize <= 50 * MB) {
    return {
      baseDelayMsPerMb: Math.round(120 + Math.random() * 80),
      failAtRatio: null,
      chunkFailureChance: 0.12,
    };
  }

  return {
    baseDelayMsPerMb: Math.round(190 + Math.random() * 130),
    failAtRatio: null,
    chunkFailureChance: 0.18,
  };
};

const toUploadedBytes = (session: MockUploadSession) => {
  return session.uploadedChunkIndices.reduce((sum, index) => {
    const start = index * session.chunkSize;
    const remaining = Math.max(0, session.fileSize - start);
    return sum + Math.min(session.chunkSize, remaining);
  }, 0);
};

const syncSession = (session: MockUploadSession) => {
  const uploadedBytes = toUploadedBytes(session);
  session.uploadedBytes = uploadedBytes;
  session.progress =
    session.fileSize > 0
      ? Number(((uploadedBytes / session.fileSize) * 100).toFixed(1))
      : 100;

  if (session.uploadedChunkIndices.length >= session.totalChunks) {
    session.status = 'completed';
    session.progress = 100;
  }
};

const buildPayload = (session: MockUploadSession): UploadSession => ({
  id: session.id,
  fileName: session.fileName,
  fileSize: session.fileSize,
  progress: session.progress,
  status: session.status,
});

const buildStatusPayload = (
  session: MockUploadSession,
): UploadStatusSnapshot => ({
  id: session.id,
  fileName: session.fileName,
  fileSize: session.fileSize,
  progress: session.progress,
  uploadedBytes: session.uploadedBytes,
  chunkSize: session.chunkSize,
  totalChunks: session.totalChunks,
  uploadedChunkIndices: [...session.uploadedChunkIndices],
  status: session.status,
});

const buildChunkPayload = (
  session: MockUploadSession,
  chunkIndex: number,
): UploadChunkResult => ({
  sessionId: session.id,
  chunkIndex,
  uploadedBytes: session.uploadedBytes,
  progress: session.progress,
  uploadedChunkIndices: [...session.uploadedChunkIndices],
  status: session.status,
});

const sessionNotFound = () =>
  HttpResponse.json(
    { message: '업로드 세션을 찾을 수 없습니다.' },
    { status: 404 },
  );

export const handlers = [
  http.post('/api/upload', async ({ request }) => {
    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return HttpResponse.json(
        { message: 'file 필드는 필수입니다.' },
        { status: 400 },
      );
    }

    const fileFingerprint = [
      file.name,
      file.size,
      file.type || 'application/octet-stream',
      file.lastModified,
    ].join('::');

    const existingId = sessionByFingerprint.get(fileFingerprint);
    if (existingId) {
      const existing = sessions.get(existingId);
      if (existing) {
        if (existing.status === 'failed') {
          existing.status = 'uploading';
        }

        syncSession(existing);
        return HttpResponse.json(buildPayload(existing));
      }
    }

    const chunkSize = chooseChunkSize(file.size);
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
    const profile = createProfile(file.size);

    const session: MockUploadSession = {
      id: crypto.randomUUID(),
      fileFingerprint,
      fileName: file.name,
      fileSize: file.size,
      progress: 0,
      uploadedBytes: 0,
      chunkSize,
      totalChunks,
      uploadedChunkIndices: [],
      status: 'uploading',
      baseDelayMsPerMb: profile.baseDelayMsPerMb,
      failAtRatio: profile.failAtRatio,
      chunkFailureChance: profile.chunkFailureChance,
      chunkAttempts: {},
    };

    sessions.set(session.id, session);
    sessionByFingerprint.set(fileFingerprint, session.id);

    await delay(70 + Math.round(Math.random() * 110));

    const headers = new Headers({
      'x-base-delay-ms-per-mb': String(session.baseDelayMsPerMb),
    });

    return HttpResponse.json(buildPayload(session), { headers });
  }),

  http.get('/api/upload/:id/status', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    syncSession(session);
    await delay(40 + Math.round(Math.random() * 60));
    return HttpResponse.json(buildStatusPayload(session));
  }),

  http.put(
    '/api/upload/:id/chunks/:chunkIndex',
    async ({ params, request }) => {
      const session = sessions.get(String(params.id));
      if (!session) {
        return sessionNotFound();
      }

      const chunkIndex = Number(params.chunkIndex);
      if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
        return HttpResponse.json(
          { message: '유효하지 않은 청크 인덱스입니다.' },
          { status: 400 },
        );
      }

      if (chunkIndex >= session.totalChunks) {
        return HttpResponse.json(
          { message: '청크 인덱스가 범위를 벗어났습니다.' },
          { status: 400 },
        );
      }

      if (session.status !== 'uploading') {
        return HttpResponse.json(
          { message: '업로드가 진행 중인 상태가 아닙니다.' },
          { status: 409 },
        );
      }

      const formData = await request.formData();
      const chunk = formData.get('chunk');
      if (!(chunk instanceof Blob)) {
        return HttpResponse.json(
          { message: 'chunk 필드는 필수입니다.' },
          { status: 400 },
        );
      }

      if (session.uploadedChunkIndices.includes(chunkIndex)) {
        syncSession(session);
        return HttpResponse.json(buildChunkPayload(session, chunkIndex));
      }

      const nextAttempt = (session.chunkAttempts[chunkIndex] ?? 0) + 1;
      session.chunkAttempts[chunkIndex] = nextAttempt;

      const chunkSizeMb = chunk.size / MB;
      const simulatedDelayMs = Math.max(
        50,
        chunkSizeMb * session.baseDelayMsPerMb + Math.random() * 80,
      );
      await delay(Math.round(simulatedDelayMs));

      const shouldFail =
        nextAttempt <= 2 && Math.random() < session.chunkFailureChance;
      if (shouldFail) {
        return HttpResponse.json(
          { message: '청크 업로드 중 네트워크 오류가 발생했습니다.' },
          { status: 503 },
        );
      }

      session.uploadedChunkIndices.push(chunkIndex);
      session.uploadedChunkIndices.sort((a, b) => a - b);
      syncSession(session);

      return HttpResponse.json(buildChunkPayload(session, chunkIndex));
    },
  ),

  http.post('/api/upload/:id/pause', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    syncSession(session);
    if (session.status !== 'completed') {
      session.status = 'paused';
    }

    await delay(80);
    return HttpResponse.json({ success: true, status: 'paused' });
  }),

  http.post('/api/upload/:id/resume', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    syncSession(session);
    if (session.status !== 'completed') {
      session.status = 'uploading';
    }

    await delay(80);
    return HttpResponse.json({ success: true, status: 'uploading' });
  }),

  http.delete('/api/upload/:id', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    session.status = 'failed';
    await delay(80);
    return HttpResponse.json({ success: true });
  }),
];
