import { create } from 'zustand';
import type { QueueFileInput, UploadQueueItem } from '../types/file.type';
import { uploadApi } from '../apis/upload.api';
import type {
  UploadControl,
  UploadStatusSnapshot,
} from '../types/upload-session.type';

const MB = 1024 * 1024; //메가바이트 단위 변환 상수
//파일 전체 업로드 실패 시 자동으로 다시 시도할 최대 횟수
const MAX_AUTO_RETRIES = 3;
// 파일이 잘린 개별 청크 조각 실패 시 내부 재시도할 최대 횟수
const CHUNK_MAX_RETRIES = 4;
// 청크 재시도 시 점진적으로 대기 시간을 늘릴 기본 단위시간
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

//지정된 시간동안 비동기 흐름을 일시 정지시키는 프로미스 기반 딜레이 헬퍼
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* 
현재 비동기 루프 안에서 돌고 있는 파일들의 '일시정지 요청 여부'와
'취소 요청 여부'플래그를 실시간으로 저장/추적하는 메모리 맵
리액트 상태 변화 리렌더링 사이클과 분리하여 즉각적인 흐름을 제어하기 위해 사용
*/
const controls = new Map<string, UploadControl>();

/* 특정 파일 ID에 매핑된 제어 객체(UploadControl)를 메모리에서 꺼내옴
만약 없으면 일시정지/취소 상태가 모두 false로 세팅된 순수 상태의 새 객체를 만들어 집어넣고 리턴
*/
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

//현재 메인으로 올라가던 파일의 ID가 인자로 들어온 id와 같다면,
//활성화된 파일 슬롯(activeUploadId)를 비워(undefined)주는 비우기 함수
const clearActiveUpload = (id: string) => {
  useUploadQueueStore.setState((state) =>
    state.activeUploadId === id ? { activeUploadId: undefined } : {},
  );
};

/* 
서버에서 넘겨받은 실제 전송 통계 현황(스냅샷)을 
프론트엔드 UI용 대기열 데이터 구조에 동기화 적용하는 함수
*/
const applySnapshot = (
  id: string,
  snapshot: UploadStatusSnapshot,
  speedMbps: number,
  errorMessage?: string,
) => {
  updateItem(id, (current) => {
    //남은 바이트 수를 연산한 뒤, 현재 전송 속도로 나누어 남은 예상 시간을 초 단위로 계산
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

  /* 다음 순번으로 대기 중인 파일이 있다면 가져와서 실제 파일 업로드 로직을 비동기로 실행시킴 */
  void runUpload(nextId);
};

//현재 실행되고 있는 파일(activeUploadId)이 이미 존재한다면,
//동시성 방지를 위해 아무것도 하지 않고 함수를 탈출(undefined)함
//동시 작업 개수를 1개로 제한하는 핵심 로직
const getNextPendingItemId = (): string | undefined => {
  const state = useUploadQueueStore.getState();

  if (state.activeUploadId) {
    return undefined;
  }

  //현재 대기열 목록 중 대기 상태인 가장 첫번째 파일을 찾아
  //그 녀석을 activeUploadId로 영입해 올린 뒤 ID를 반환
  const pendingItem = state.items.find((item) => item.status === 'pending');

  if (!pendingItem) return undefined;

  useUploadQueueStore.setState({ activeUploadId: pendingItem.id });
  return pendingItem.id;
};

/* 
업로드 과정 중 치명적인 에러(서버 통신 단절 등)을 감지했을 때 실행되는 실패 제어 회로
*/
const failUpload = async (id: string, message: string) => {
  const state = useUploadQueueStore.getState();
  const item = state.items.find((entry) => entry.id === id);
  if (!item) {
    clearActiveUpload(id);
    return;
  }

  /* 
  [지수 백오프 자동 재시도] 
  실패 횟수를 1 증가시킴. 만약 최대치 이하라면 2^시도횟수-1 공식에 의해
  1->2->4초 형태로 대기 시간을 유연하게 가중 가산함
  */
  const nextRetryCount = item.autoRetryCount + 1;
  if (nextRetryCount <= MAX_AUTO_RETRIES) {
    const backoffSeconds = 2 ** (nextRetryCount - 1);

    updateItem(id, (current) => ({
      ...current,
      //상태를 임시로 pending으로 원복해서 재시도 로직이 다시 돌아가도록 함
      status: 'pending',
      speedMbps: 0,
      etaSeconds: null,
      autoRetryCount: nextRetryCount,
      errorMessage: `${message} ${backoffSeconds}초 후 재시도합니다. (${nextRetryCount}/${MAX_AUTO_RETRIES})`,
    }));

    await wait(backoffSeconds * 1000);

    //대기가 끝난 시점에 사용자가 취소를 눌렀거나 상태가 유실되지 않았는지 재차 확인후
    //변함없이 대기 상태라면 업로드를 자동으로 즉시 재시작(runUplaod)함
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

  //지정된 3회의 재시도 기회를 모두 탕진한 경우 상태를 완전히 실패로 처리하고
  //업로드 세션을 정리(finalizeUpload)
  updateItem(id, (current) => ({
    ...current,
    status: 'failed',
    speedMbps: 0,
    etaSeconds: null,
    errorMessage: `${message} 자동 재시도 한도를 초과했습니다.`,
  }));

  finalizeUpload(id);
};

/* 
잘게 쪼개진 단 하나의 청크 데이터를 전송하는 함수.
*/
const uploadChunkWithRetry = async (
  id: string,
  serverId: string,
  chunkIndex: number,
  chunk: Blob,
): Promise<number> => {
  /* 
    최대 4번 루프를 돌며 API서버에 청크를 밀어넣음
    전송이 성공하면 소요시간을 구해 "현재 청크 크기 / 걸린시간" 연산으로
    최종 속도 단위인 Mbps값을 구해 리턴하고 함수 종료 
    */
  for (let attempt = 1; attempt <= CHUNK_MAX_RETRIES; attempt += 1) {
    try {
      const startedAt = Date.now();
      await uploadApi.uploadChunk(serverId, chunkIndex, chunk);
      //작업이 시작된 후로 시간이 얼마나 경과했는지 계산하는 식
      const elapsedSeconds = Math.max(0.001, (Date.now() - startedAt) / 1000);
      return chunk.size / elapsedSeconds / MB;
    } catch (error) {
      if (attempt === CHUNK_MAX_RETRIES) {
        throw error;
      }
      /* 
        청크 전송에 에러가 나면 다음 회차 백오프 대기 시간을 연산하여
        슬립(wait)한 뒤, 다시 위 for문으로 돌아가 재발송함.
        */
      const backoffMs = CHUNK_BACKOFF_BASE_MS * 2 ** (attempt - 1);
      updateItem(id, (current) => ({
        ...current,
        errorMessage: `청크 #${chunkIndex} 업로드 실패. ${Math.round(backoffMs / 1000)}초 후 재시도합니다.`,
      }));
      await wait(backoffMs);
    }
  }

  //루프 정상 탈출 못했을 경우를 대비한 폴백 에러 정의 코드
  throw new Error('청크 업로드 재시도가 모두 실패했습니다.');
};

/* 
[무한 루프 업로드 본진]
파일의 모든 조각이 정복되거나, 유저가 정지/취소를 하기 전까지 
while(true)문을 타고 무한히 순회하며 조각을 하나씩 처리
*/
const uploadRemainingChunks = async (id: string, serverId: string) => {
  while (true) {
    const state = useUploadQueueStore.getState();
    //현재 대기열에서 아이템 정보를 탐색,
    //도중에 트래킹에서 소멸된 데이터라면 즉시 루프를 강제 종료.
    const item = state.items.find((entry) => entry.id === id);
    const control = ensureControl(id);

    if (!item) {
      finalizeUpload(id);
      return;
    }

    /* 
    [중간 취소 차단막]
    유저가 취소 버튼을 누른게 확인되면, 백엔드에 취소 요청을 통보하고
    UI상태를 취소됨으로 업데이트한 뒤 무한 루프를 종료.
    */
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

    // 사용자가 일시정지를 눌렀을 경우 서버 상태 업데이트
    if (control.pauseRequested) {
      await uploadApi.pauseUpload(serverId);

      updateItem(id, (current) => ({
        ...current,
        status: 'paused',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      //일시정지 상태가 되면 현재파일의 업로드 루프를 종료하고 다음 순번 업로드를 시작
      finalizeUpload(id);
      return;
    }

    //일시정지 요청이 없다면 최신 서버 상태(snapshot)를 가져와서,
    //프론트엔드 스토어에 현재 진행 상황을 동기화함(applySnapshot)
    const snapshot = await uploadApi.getUploadStatus(serverId);
    applySnapshot(id, snapshot, item.speedMbps, undefined);

    //만약 서버 상태가 이미 completed(과거에 이미 다 올렸던 파일이거나 방금 완료됨)라면,
    //스토어 상태를 100%완료로 만들고 큐를 정리(finalizeUpload)하고 루프를 종료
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

    //서버가 가지고 있는 성공한 청크 인덱스 번호 배열을 탐색 속도가 빠른 Set으로 변환한 뒤,
    const uploadedSet = new Set(snapshot.uploadedChunkIndices);
    //전체 청크 개수만큼의 가상 배열을 만든 뒤, find문을 돌려 서버가 아직 가지고 있지 않은
    //가장 첫 번째 청크 번호를 찾아내 nextChunkIndex에 할당
    const nextChunkIndex = Array.from(
      { length: snapshot.totalChunks },
      (_, idx) => idx,
    ).find((idx) => !uploadedSet.has(idx));

    //만약 더 이상 안 올라간 청크 번호를 찾지 못했다면(모든 조각이 다 올라갔다면)
    //completed 상태로 만들고 progress를 100%로 업데이트하고 큐를 정리(finalizeUpload)하고 루프를 종료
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

    /* 
    [바이너리 파일 분할 처리]
    새로 올릴 청크의 시작 바이트 위치(start)와 끝 바이트 위치(end)를 계산한 뒤,
    File객체의 slice메서드를 사용해 전체 파일에서 현재 전송할 특정 조각(chunk)데이터만 잘라냄
    */
    const start = nextChunkIndex * snapshot.chunkSize;
    const end = Math.min(item.file.size, start + snapshot.chunkSize);
    const chunk = item.file.slice(start, end);

    /* 
    네트워크 에러 시 재시도 로직이 내장된 uploadChunkWithRetry함수를 호출해
    방금 잘라낸 파일 조각을 서버에 전송하고, 계산된 현재 전송 속도를 반환받는다.
    */
    const speedMbps = await uploadChunkWithRetry(
      id,
      serverId,
      nextChunkIndex,
      chunk,
    );

    //한 조각을 올린 후 다시 최신 서버 상태를 불러와 프론트엔드 UI진행도를 부드럽게 갱신해주며 루프 주기를 끝냄
    const refreshed = await uploadApi.getUploadStatus(serverId);
    applySnapshot(id, refreshed, speedMbps, undefined);
  }
};

/* 
[단일 파일 업로드 시작 및 초기와 오케스트레이션]
인자로 받은 큐의 아이템 ID를 통해 현재 업로드할 파일의 상세 정보를 스토어에서 검색.
*/
const runUpload = async (id: string) => {
  const state = useUploadQueueStore.getState();
  const item = state.items.find((entry) => entry.id === id);

  //올릴 파일이 없거나 대기중이 아니라면 현재 활성화된 업로드 표시를 지우고 다음 대기 파일로 넘어감
  if (!item || item.status !== 'pending') {
    clearActiveUpload(id);
    startNextUpload();
    return;
  }

  //이 파일 제어를 위한 컨트롤러 인스턴스를 받아서 일시정지 및 취소 플래그를 초기화
  const control = ensureControl(id);
  control.pauseRequested = false;
  control.cancelRequested = false;

  try {
    //과거에 업로드를 시도해서 받았던 서버 세션 ID가 있는지 확인
    let serverId = item.serverId;

    //기존에 발급받은 서버 세션 ID가 있다면(이어올리기 상황), 서버에 이 방 번호 업로드 다시 재개할게 라고 신호를 보냄
    if (serverId) {
      await uploadApi.resumeUpload(serverId);
    } else {
      //처음 올리는 파일이라면 서버의 생성 API를 호출하여 새로운 업로드 세션을 시작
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

    //스토어 상태를 최종적으로 업로드중으로 변경하고 총 시도 횟수를 1로 늘린 뒤 에러메시지를 지움
    updateItem(id, (current) => ({
      ...current,
      serverId,
      totalAttempts: current.totalAttempts + 1,
      status: 'uploading',
      speedMbps: 0,
      etaSeconds: null,
      errorMessage: undefined,
    }));

    //준비가 끝났으므로 남은 조각들을 연속해서 올리는 핵심 루프 함수 호출
    await uploadRemainingChunks(id, serverId);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : '알 수 없는 업로드 오류가 발생했습니다.';
    await failUpload(id, message);
  }
};

/* 
파일 하나의 작업(성공, 일시정지 등)이 끝났을 때 거치는 공통 함수.
메모리에서 컨트롤러를 삭제하고, 현재 활성화된 업로드ID를 비운 뒤,
대기열에 남은 다음 파일로 업로드를 자동으로 시작시킴
*/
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

    //일시정지할 대상 파일을 스토어에서 검색하고 없으면 무시
    if (!item) {
      return;
    }

    //만약 이 파일이 아직 전송을 시작도 안 한 순수 대기상태였다면,
    //네트워크 요청을 취소할 필요가 없으므로 즉시 상태만 paused로 변경
    if (item.status === 'pending') {
      updateItem(id, (current) => ({
        ...current,
        status: 'paused',
        errorMessage: undefined,
      }));

      //이 대기 파일이 마침 현재 활성화된 순서였다면 활성화 상태를 풀고
      //다음 대기 중인 파일로 순서를 토스.
      if (useUploadQueueStore.getState().activeUploadId === id) {
        clearActiveUpload(id);
        startNextUpload();
      }

      return;
    }

    //만약 이미 실제로 업로드중인 파일이라면
    //컨트롤러 객체의 paseRequested플래그를 true로 바꿈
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

    //현재 업로드중인 상태가 아니라면(대기 중이거나 일시정지 중)
    //네트워크 가로채기 없이 즉시 프론트엔드 상태를 cancelled로 변경
    if (target.status !== 'uploading') {
      updateItem(id, (current) => ({
        ...current,
        status: 'cancelled',
        speedMbps: 0,
        etaSeconds: null,
        errorMessage: undefined,
      }));

      //만약 기존에 발급받아 서버에 올리고 있던 세션 ID가 있다면, 서버에도 취소 요청을 보내어 세션을 정리
      if (target.serverId) {
        try {
          await uploadApi.cancelUpload(target.serverId);
        } catch {
          /*  */
        }
      }

      //만약 이 파일이 마침 현재 활성화된 순서였다면 활성화 상태를 풀고
      //다음 대기 중인 파일로 순서를 토스.
      if (useUploadQueueStore.getState().activeUploadId === id) {
        clearActiveUpload(id);
      }

      startNextUpload();
    }
  },

  cancelAll: async () => {
    const state = useUploadQueueStore.getState();
    /* 
  큐에 쌓인 전체 리스트를 돌면서 이미 완료되었거나 취소된 파일을 제외한
  모든 파일에 '취소 플래그'를 심어 전송 루프를 강제 종료시키고, UI상태를 cancelled로 업데이트함
  */
    state.items.forEach((item) => {
      if (item.status === 'completed' || item.status === 'cancelled') {
        return;
      }

      const control = ensureControl(item.id);
      control.cancelRequested = true;
    });

    //활성화된 업로드 ID를 비우고, 모든 아이템의 상태를 cancelled로 업데이트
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

    //만약 기존에 발급받아 서버에 올리고 있던 세션 ID가 있다면, 서버에도 취소 요청을 보내어 세션을 정리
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
