import type {
  UploadProfile,
  UploadSession,
} from '../types/upload-session.type';

interface UploadStartResult {
  session: UploadSession;
  profile: UploadProfile;
}

const toErrorMessage = async (response: Response) => {
  try {
    const payload = (await response.json()) as { message?: string };
    return payload.message || '요청 처리 중 오류가 발생했습니다.';
  } catch {
    return '요청 처리 중 오류가 발생했습니다.';
  }
};

const ensureOk = async (response: Response) => {
  if (!response.ok) {
    throw new Error(await toErrorMessage(response));
  }
};

const readNumberHeader = (
  response: Response,
  key: string,
  fallback: number,
) => {
  const value = response.headers.get(key);
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const readOptionalNumberHeader = (response: Response, key: string) => {
  const value = response.headers.get(key);
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const uploadApi = {
  async startUpload(file: File): Promise<UploadStartResult> {
    const body = new FormData();
    body.append('file', file);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body,
    });

    await ensureOk(response);
    const session = (await response.json()) as UploadSession;

    return {
      session,
      profile: {
        baseDelayMsPerMb: readNumberHeader(
          response,
          'x-base-delay-ms-per-mb',
          150,
        ),
        failAtRatio: readOptionalNumberHeader(response, 'x-fail-at-ratio'),
      },
    };
  },

  async pauseUpload(id: string) {
    const response = await fetch(`/api/upload/${id}/pause`, {
      method: 'POST',
    });

    await ensureOk(response);
  },

  async resumeUpload(id: string) {
    const response = await fetch(`/api/upload/${id}/resume`, {
      method: 'POST',
    });

    await ensureOk(response);
  },

  async cancelUpload(id: string) {
    const response = await fetch(`/api/upload/${id}`, {
      method: 'DELETE',
    });

    await ensureOk(response);
  },
};
