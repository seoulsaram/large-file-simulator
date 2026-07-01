import { delay, http, HttpResponse } from 'msw';

//localStorage에 임시 보존용 키 이름
const STORAGE_KEY = 'task3-upload-sessions';

//localStorage에 기록될 개별 파일 업로드 진행 정보의 타입
interface StoredUploadSession {
  uploadId: string; //세션 고유 식별자 아이디
  fileName: string;
  sizeBytes: number; //파일 전체 크기
  chunkSizeBytes: number; //청크 하나당 크기
  chunkCount: number; //전체 조각 수
  uploadedChunkIndexes: number[]; //업로드 완료된 조각의 인덱스 번호 배열
  completed: boolean; //업로드 완료 여부
}

//여러 개의 파일 업로드 세션을 ID 기준 해시맵 구조({ [uploadId]: 세션정보 })로 관리하기 위한 저장소 타입
interface SessionStore {
  sessions: Record<string, StoredUploadSession>;
}

/* 
저장소 로드 함수
로컬스토리지에서 현재까지의 업로드 기록을 문자열로 읽어와 JSON객체로 파싱.
*/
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

/* 
저장소 보존 함수
가공 및 업데이트된 업로드 세션 데이터(store)를 JSON문자열로 변환,
로컬스토리지에 영구 갱신
*/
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
  //업로드 시작/초기화
  //사용자가 파일을 본격적으로 쪼개 올리기 전, '이 파일 올릴건데 준비해줘' 하고 요청하는 api
  http.post('/api/upload/init', async ({ request }) => {
    const body = (await request.json()) as {
      fileName: string;
      sizeBytes: number;
      chunkSizeBytes: number;
      chunkCount: number;
    };

    //로컬스토리지 데이터 불러옴
    const store = readStore();

    /* 
    기존에 올리다 중단된 파일이 있는지 검사
    */
    const existingSession = Object.values(store.sessions).find(
      (session) =>
        session.fileName === body.fileName &&
        session.sizeBytes === body.sizeBytes &&
        session.chunkSizeBytes === body.chunkSizeBytes,
    );

    /* 
    기존에 올리던 파일이 발견되면, 새로 ID를 발급하지 않고
    기존에 쓰던 uploadId와 업로드 완료된 청크 인덱스 배열(uploadedChunkIndexes)을 그대로 리턴
    */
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

  /* 청크 업로드 */
  http.post('/api/upload/chunk', async ({ request }) => {
    const body = (await request.json()) as {
      uploadId: string;
      chunkIndex: number;
      chunkSizeBytes: number;
      chunkCount: number;
    };

    //실제 서버에 전송하는 느낌을 주기 위해 delay 함수를 써서 무작위로 0.1초 ~ 0.5초 사이의 통신 지연을 인위적으로 발생
    await delay(randomInt(100, 500));

    //네트워크 불안정 에러 시뮬레이션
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

    //보낸 조각 번호(chunkIndex)가 이미 성공한 기록에 없다면 내역 배열에 밀어 넣고 보기 편하게 오름차순 정렬
    if (!session.uploadedChunkIndexes.includes(body.chunkIndex)) {
      session.uploadedChunkIndexes.push(body.chunkIndex);
      session.uploadedChunkIndexes.sort((a, b) => a - b);
    }

    //성공한 조각 개수가 전체 약속된 개수(chunkCount)에 도달하면 이 세션은 완료(completed = true)된 것으로 상태를 바꾼 뒤 저장소에 덤프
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

  //특정 세션 상태 조회
  //새로고침이 일어나거나 앱이 튕겼을 때 URL파라미터로 주입된 :uploadId를 기반으로
  //현 시점까지 서버(localStorage)에 어디까지 올라갔었는지 진행 상태만 조회하는 api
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

  //업로드 마감/확정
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
