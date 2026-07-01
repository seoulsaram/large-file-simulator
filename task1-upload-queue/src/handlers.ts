import { delay, http, HttpResponse } from 'msw';
import type {
  UploadChunkResult,
  UploadProfile,
  UploadStatusSnapshot,
  UploadSession,
} from './types/upload-session.type';

const MB = 1024 * 1024;

// 가상서버 메모리 내에서 파일 업로드 상태를 세부적으로 추적하기 위해 확장한 내부용 인터페이스
interface MockUploadSession extends UploadSession, UploadProfile {
  uploadedBytes: number;
  chunkSize: number;
  totalChunks: number;
  uploadedChunkIndices: number[]; // 지금까지 성공적으로 업로드된 청프들의 인덱스 배열
  fileFingerprint: string;
  chunkFailureChance: number;
  chunkAttempts: Record<number, number>; //각 청크가 몇번씩 업로드 시도했는지 횟수 (네트워크 에러 재시도 테스트용)
}

const sessions = new Map<string, MockUploadSession>();
// 중복 파일 검사나 이어올리기를 식별할 때 씀
const sessionByFingerprint = new Map<string, string>();

// 파일 전체 크기에 따라 데이터를 쪼갤 적절한 한 조각의 크기를 동적으로 결정하는 함수
const chooseChunkSize = (fileSize: number) => {
  // 10MB이하 : 청크당 256KB
  // 10MB~100MB : 청크당 1MB
  // 100MB 이상 : 청크당 2MB
  if (fileSize <= 10 * MB) {
    return 256 * 1024;
  }

  if (fileSize <= 100 * MB) {
    return 1024 * 1024;
  }

  return 2 * 1024 * 1024;
};

//파일 크기별로 가상의 네트워크 환경 프로필을 생성.
//큰 파일일수록 더 열악한 네트워크 환경을 시뮬레이션하도록 설정되어 있음
const createProfile = (fileSize: number) => {
  if (fileSize <= 5 * MB) {
    return {
      //MB당 70-115ms 지연
      baseDelayMsPerMb: Math.round(70 + Math.random() * 45),
      failAtRatio: null,
      // 8% 확률로 청크 업로드 실패 발생
      chunkFailureChance: 0.08,
    };
  }

  if (fileSize <= 50 * MB) {
    return {
      // MB당 120~200ms 지연
      baseDelayMsPerMb: Math.round(120 + Math.random() * 80),
      failAtRatio: null,
      // 12% 확률로 실패
      chunkFailureChance: 0.12,
    };
  }

  return {
    // MB당 190~320ms 지연
    baseDelayMsPerMb: Math.round(190 + Math.random() * 130),
    failAtRatio: null,
    // 18% 확률로 실패
    chunkFailureChance: 0.18,
  };
};

// 성공한 청크 번호들을 기반으로 현재까지 업로드 완료된 총 바이트 수를 계산.
const toUploadedBytes = (session: MockUploadSession) => {
  return session.uploadedChunkIndices.reduce((sum, index) => {
    const start = index * session.chunkSize;
    const remaining = Math.max(0, session.fileSize - start);
    return sum + Math.min(session.chunkSize, remaining);
  }, 0);
};

// 현재까지 완료된 바이트 수를 계산해서 세션 상태 객체에 반영.
const syncSession = (session: MockUploadSession) => {
  const uploadedBytes = toUploadedBytes(session);
  session.uploadedBytes = uploadedBytes;
  session.progress =
    session.fileSize > 0
      ? Number(((uploadedBytes / session.fileSize) * 100).toFixed(1))
      : 100;

  //성공한 청크 개수가 전체 필요한 청크 개수와 같아지면 업로드 상태를 'completed'(완료)로 바꿈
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

/* 
클라이언트가 현재 업로드 상태(어느 조각들을 가지고 있는지 등)를 상세히 알고 싶을 때 내려줄
상세 스냅샷 데이터 생성
*/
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

/* 
하나의 특정 청크 업로드가 성공했을 때, 
해당 조각 번호와 함께 갱신된 진행 상황을 알려줄 응답 객체를 만듦
*/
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
  // 업로드 세션 생성 및 조회
  http.post('/api/upload', async ({ request }) => {
    //클라이언트가 보낸 FormData에서 파일(file) 객체를 꺼냄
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

    // 이전에 멈췄거나 이미 진행 중인 동일한 파일이 있는지 체크하는 용도의 id
    const existingId = sessionByFingerprint.get(fileFingerprint);

    // 이어올리기 핵심 로직
    /* 
    만약 과거에 동일한 파일을 올리던 기록이 맵에 존재하면
    새 방을 파지 않고 기존 세션을 찾아내 상태를 업데이트한 후 기존 세션 데이터를 즉시 반환.
    */
    if (existingId) {
      const existing = sessions.get(existingId);
      if (existing) {
        //실패 상태였다면 다시 업로드 중으로 변경
        if (existing.status === 'failed') {
          existing.status = 'uploading';
        }

        syncSession(existing);
        return HttpResponse.json(buildPayload(existing));
      }
    }

    /* 
    이 파일 전용 청크 크기, 전체 청크 개수, 가상 네트워크 프로필 생성
    */
    const chunkSize = chooseChunkSize(file.size);
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
    const profile = createProfile(file.size);

    // 완전히 새로운 파일이므로 가상 서버에 등록할 신규 세션 객체를 초기화 생성.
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

    // 서버가 요청 받고 응답을 준비할 때까지 걸리는 가상의 통신 지연시간(70-180ms)
    await delay(70 + Math.round(Math.random() * 110));

    // MB당 지연 시간 값을 헤더에 담고, 최종 세션 정보를 JSON으로 담아 클라이언트에 응답.
    const headers = new Headers({
      'x-base-delay-ms-per-mb': String(session.baseDelayMsPerMb),
    });

    return HttpResponse.json(buildPayload(session), { headers });
  }),

  // 세션 전체 상태 조회
  http.get('/api/upload/:id/status', async ({ params }) => {
    const session = sessions.get(String(params.id));

    // URL파라미터로 들어온 세션 ID를 조회하고 없으면 404에러
    if (!session) {
      return sessionNotFound();
    }

    /* 상태를 한번 동기화해 준 뒤,
    약간의 딜레이(40-100ms)후에 청크 상태가 모두 담긴 상세 스냅샷 정보를 반환
    */
    syncSession(session);
    await delay(40 + Math.round(Math.random() * 60));
    return HttpResponse.json(buildStatusPayload(session));
  }),

  // 개별 청크 조각 업로드
  http.put(
    '/api/upload/:id/chunks/:chunkIndex',
    async ({ params, request }) => {
      //업로드할 세션 방이 실재하는지 먼저 확인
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

      // 청크 번호가 이 파일이 가질 수 있는 최대 조각 개수를 넘어선 범위 밖의 데이터라면 에러
      if (chunkIndex >= session.totalChunks) {
        return HttpResponse.json(
          { message: '청크 인덱스가 범위를 벗어났습니다.' },
          { status: 400 },
        );
      }

      //세션 상태가 일시정지, 완료 상태라면 청크를 받아선 안 되므로 409 상태코드를 뱉음
      if (session.status !== 'uploading') {
        return HttpResponse.json(
          { message: '업로드가 진행 중인 상태가 아닙니다.' },
          { status: 409 },
        );
      }

      // 요청에서 청크 데이터를 추출
      const formData = await request.formData();
      const chunk = formData.get('chunk');
      if (!(chunk instanceof Blob)) {
        return HttpResponse.json(
          { message: 'chunk 필드는 필수입니다.' },
          { status: 400 },
        );
      }

      //중복 업로드 패스. 만약 이미 성공적으로 업로드 완료했던 청크 번호가 또 들어오면 곧바로 성공 응답
      if (session.uploadedChunkIndices.includes(chunkIndex)) {
        syncSession(session);
        return HttpResponse.json(buildChunkPayload(session, chunkIndex));
      }

      //이 청크 번호에 대한 업로드 시도 횟수를 1 올림
      const nextAttempt = (session.chunkAttempts[chunkIndex] ?? 0) + 1;
      session.chunkAttempts[chunkIndex] = nextAttempt;

      /* 
      데이터 크기에 비례하는 가상 지연 시간 처리
      전송된 파일 조각의 메가바이트 단위 크기에 세션의  baseDelayMsPerMb 값을 곱해,
      파일 조각이 크면 클수록 서버 대기 시간이 길어지는 현상을 재현
      */
      const chunkSizeMb = chunk.size / MB;
      const simulatedDelayMs = Math.max(
        50,
        chunkSizeMb * session.baseDelayMsPerMb + Math.random() * 80,
      );
      await delay(Math.round(simulatedDelayMs));

      /* 네트워크 에러 시뮬레이션
    시도 횟수가 1-2회차이면서 확률(chunkFailureChance)에 걸려들었을 경우
    의도적으로 503 Service Unavailable 에러를 발생시켜 프론트가 재시도 로직을
    제대로 수행하는지 테스트할 수 있게 함
    */
      const shouldFail =
        nextAttempt <= 2 && Math.random() < session.chunkFailureChance;
      if (shouldFail) {
        return HttpResponse.json(
          { message: '청크 업로드 중 네트워크 오류가 발생했습니다.' },
          { status: 503 },
        );
      }

      /* 
      에러 확률을 뚫고 무사히 도착한 청크의 번호를 완료 배열(uploadedChunkIndices)에 추가, 
      순서대로 정렬한 뒤 전체 세션 달성도를 동기화
      */
      session.uploadedChunkIndices.push(chunkIndex);
      session.uploadedChunkIndices.sort((a, b) => a - b);
      syncSession(session);

      // 청크 업로드의 성공 스냅샷을 최종 클라이언트에 반환
      return HttpResponse.json(buildChunkPayload(session, chunkIndex));
    },
  ),

  // 업로드 일시 정지
  http.post('/api/upload/:id/pause', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    syncSession(session);
    //완료 상태가 아닐 때 세션 상태를 paused로 바꾸고
    if (session.status !== 'completed') {
      session.status = 'paused';
    }

    // 80ms 대기 후 성공 처리를 리턴함
    //이후부터는 청크 전송 시 409에러가 남
    await delay(80);
    return HttpResponse.json({ success: true, status: 'paused' });
  }),

  // 업로드 재개
  http.post('/api/upload/:id/resume', async ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) {
      return sessionNotFound();
    }

    syncSession(session);
    // 상태 다시 uploading으로 변경
    if (session.status !== 'completed') {
      session.status = 'uploading';
    }

    await delay(80);
    return HttpResponse.json({ success: true, status: 'uploading' });
  }),

  //업로드 취소/실패 처리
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
