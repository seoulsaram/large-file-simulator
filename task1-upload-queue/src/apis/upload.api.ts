import type {
  UploadChunkResult,
  UploadProfile,
  UploadStatusSnapshot,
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

// HTTP 헤더 읽는 함수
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
  //업로드 시작 요청
  async startUpload(file: File): Promise<UploadStartResult> {
    const body = new FormData();
    body.append('file', file);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body,
    });

    //에러 났는지 검사
    await ensureOk(response);

    //서버가 발급해준 새로운, 혹은 기존 업로드 세션 JSON데이터를 가져옴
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

  //업로드 일시정지
  async pauseUpload(id: string) {
    const response = await fetch(`/api/upload/${id}/pause`, {
      method: 'POST',
    });

    await ensureOk(response);
  },

  //업로드 재개
  async resumeUpload(id: string) {
    const response = await fetch(`/api/upload/${id}/resume`, {
      method: 'POST',
    });

    await ensureOk(response);
  },

  //업로드 취소
  async cancelUpload(id: string) {
    const response = await fetch(`/api/upload/${id}`, {
      method: 'DELETE',
    });

    await ensureOk(response);
  },

  //실시간 진행 상태 조회
  //네트워크가 끊겼다 붙었거나 페이지를 새로고침했을 때,
  //현재 서버쪽에 이 파일 조각들이 어디까지 올라가 있나요? 질문하기 위해 GET요청을 보내
  //전체 스냅샷 데이터를 리턴받음
  async getUploadStatus(id: string): Promise<UploadStatusSnapshot> {
    const response = await fetch(`/api/upload/${id}/status`, {
      method: 'GET',
    });

    await ensureOk(response);
    return (await response.json()) as UploadStatusSnapshot;
  },

  //청크 업로드
  async uploadChunk(
    id: string, //세션 아이디
    chunkIndex: number,
    chunk: Blob,
  ): Promise<UploadChunkResult> {
    //잘게 쪼개진 데이터 조각(Blob)과 해당 조각의 번호를 FormData에 담음
    const body = new FormData();
    body.append('chunk', chunk);
    body.append('chunkIndex', String(chunkIndex));

    //세션 아이디와 현재 조각 번호를 명시한 뒤 put메서드를 이용해 해당 데이터를 보냄
    const response = await fetch(`/api/upload/${id}/chunks/${chunkIndex}`, {
      method: 'PUT',
      body,
    });

    await ensureOk(response);
    return (await response.json()) as UploadChunkResult;
  },
};
