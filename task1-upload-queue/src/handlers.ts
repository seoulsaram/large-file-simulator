import { delay, http, HttpResponse } from 'msw';
import type { UploadProfile, UploadSession } from './types/upload-session.type';

interface MockUploadSession extends UploadSession, UploadProfile {}
const sessions = new Map<string, MockUploadSession>();

const createProfile = () => ({
  baseDelayMsPerMb: Math.round(100 + Math.random() * 100),
  failAtRatio:
    Math.random() < 0.1
      ? Number((0.25 + Math.random() * 0.55).toFixed(2))
      : null,
});

const sessionNotFound = () =>
  HttpResponse.json(
    { message: '업로드 세션을 찾을 수 없습니다.' },
    { status: 404 },
  );

const buildPayload = (session: MockUploadSession): UploadSession => ({
  id: session.id,
  fileName: session.fileName,
  fileSize: session.fileSize,
  progress: session.progress,
  status: session.status,
});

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

    const profile = createProfile();
    const session: MockUploadSession = {
      id: crypto.randomUUID(),
      fileName: file.name,
      fileSize: file.size,
      progress: 0,
      status: 'uploading',
      ...profile,
    };

    sessions.set(session.id, session);
    await delay(120 + Math.round(Math.random() * 240));

    const headers = new Headers({
      'x-base-delay-ms-per-mb': String(session.baseDelayMsPerMb),
    });

    if (session.failAtRatio !== null) {
      headers.set('x-fail-at-ratio', String(session.failAtRatio));
    }

    return HttpResponse.json(buildPayload(session), { headers });
  }),

  http.post('/api/upload/:id/pause', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    session.status = 'paused';
    await delay(90);

    return HttpResponse.json({ success: true, status: 'paused' });
  }),

  http.post('/api/upload/:id/resume', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    session.status = 'uploading';
    await delay(90);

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
