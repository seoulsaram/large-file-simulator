![screenshot](public/screenshot.png)

# Task 3: 청크 기반 대용량 업로드 (Resumable Upload)

React + TypeScript + Zustand + MSW 기반으로 구현한 대용량 파일 청크 분할 업로드 시스템입니다.

## 구현 범위

- 파일을 5MB 단위 청크로 자동 분할
- 최대 3개 청크 동시 업로드 (슬라이딩 윈도우)
- 파일별 개별 제어: 시작, 일시정지, 재개
- 상태 표시: pending, uploading, paused, completed, failed
- 일부 청크 실패 시에도 나머지 청크는 계속 진행
- 실패한 청크만 선택적 재시도 (exponential backoff: 1초, 2초, 4초)
- localStorage 기반 상태 저장/복구 (새로고침 후 업로드 재개)
- 업로드 속도(MB/s), 예상 시간(ETA), 진행률(%) 실시간 표시
- 권장 테스트 시나리오: 50MB (10청크), 100MB (20청크), 200MB (40청크)

## 기술 선택

- React + TypeScript: UI와 상태 전이의 타입 안정성 확보
- Zustand: 복잡한 업로드 상태 트리 및 비동기 액션 관리
- MSW: 브라우저 네트워크 계층에서 업로드 API 모킹 및 localStorage 기반 세션 관리
- localStorage: 저장소 (MSW 세션 + UI 상태)로 새로고침 후에도 복구 가능하도록 설계

## 🔍 문제 분석 (Problem Analysis)

1. 일부 청크 실패 후 전체 중단 방지 문제:
   초기 구현에서 하나의 청크 실패 시 전체 파일 업로드가 중단되어 사용자 경험을 해쳤습니다.
   해결: 개별 청크의 재시도(uploadChunkWithRetry)와 파일 레벨의 진행(runUploadForFile)을 분리하여, 일부 청크 실패는 failedChunkIndexes 배열에 기록만 하고 다른 청크들은 계속 처리되도록 구조화했습니다.

2. 일시정지 후 상태 덮어쓰기 문제:
   청크 업로드 응답 콜백에서 상태를 set()할 때 일시정지 상태를 무시하고 덮어쓰는 버그가 발생했습니다.
   해결: 상태 변경 전에 현재 파일의 일시정지 여부를 먼저 확인(getById 조회)한 후, 일시정지 중이면 상태 변경을 건너뛰고 일시정지 상태를 유지하는 조건부 로직을 적용했습니다.

3. 새로고침 후 업로드 상태 손실 문제:
   MSW 핸들러의 localStorage 세션 데이터는 유지되지만, React 컴포넌트의 UI 상태(files 배열, 업로드 진행도 등)는 새로고침 시 초기화되어 진행 중인 업로드 정보가 모두 사라지는 문제가 있었습니다.
   해결: store.subscribe()로 상태 변화를 감시하여 'task3-upload-ui-state' 키에 주기적으로 저장하고, 앱 시작 시 resumePersistedUploads()에서 localStorage를 읽어 상태를 복구하도록 구현했습니다.

## 실행 방법

```bash
npm install

# 개발 모드 실행
npm run dev

# 빌드 결과물 실행
npm run preview
```

루트에서 실행한다면 다음 명령도 사용할 수 있습니다.

```bash
make install
make run3
```

## 개선 여지

- 실제 File/Blob 청크 분할 및 바이너리 데이터 전송 구현
- 업로드 로그 패널 추가 (청크별 업로드 기록 표시)
- Vitest 기반 단위 테스트 추가
- 브라우저 저장소 초과 시 IndexedDB 마이그레이션

## 사용 도구

- GitHub Copilot GPT-5.4
