![screenshot](public/screenshot.png)

# Task 1: 멀티 파일 업로드 큐 시스템

React + TypeScript + Zustand + MSW 기반으로 구현한 업로드 큐 웹페이지입니다.

## 구현 범위

- 다중 파일 선택
- 폴더 선택 및 폴더 드래그앤드롭
- 순차 업로드 큐
- 상태 표시: pending, uploading, paused, completed, failed, cancelled
- 개별 취소 / 전체 취소
- 개별 일시정지 / 재개
- 진행률, 속도, 예상 시간 표시
- 네트워크 오류 시 exponential backoff 자동 재시도: 1초, 2초, 4초
- 3회 초과 실패 시 failed 상태 전환
- MSW 기반 Mock API

## 기술 선택

- React + TypeScript: UI와 상태 전이의 타입 안정성 확보
- Zustand: 업로드 큐의 단일 상태 저장소 구성
- MSW: 브라우저 네트워크 계층에서 업로드 API를 모킹
- Vite: 로컬 개발 및 빌드 환경

## 🔍 문제 분석 (Problem Analysis)

- 과제: 순차 업로드 비동기 루프를 돌리면서 실시간 수치(속도, ETA) 표시와 사용자의 제어(일시정지, 취소)를 매끄럽게 연결하는 구조가 필요했습니다.
- UI 뚝딱거림 해결: 기존에는 UI 갱신 주기(2.5초)가 길어 전송 속도 대비 파일이 너무 빨리 올라가 중간 과정 없이 완료로 건너뛰는 현상이 있어, 주기를 0.2초로 줄이고 시작 즉시 초기 수치를 선반영해 공백을 없앴습니다.
- 제어 신호 동기화: React 상태 반영 지연으로 인해 일시정지/취소 신호를 루프가 놓치는 문제를 막고자, 스토어 외부에 독립된 'Control Map'을 두어 0ms 지연의 즉각적인 인터셉트 채널을 구현했습니다.

## 알고리즘 및 제어 패턴: 비동기 루프 & 제어 맵(Control Map)

순차 처리 큐: startNextUpload -> getNextPendingItemId 구조를 통해 멀티 스레드가 아닌, 하나의 '활성화된 업로드 ID(activeUploadId)'만 유지하며 순차적으로 파일을 처리합니다.

지수 백오프 (Exponential Backoff): 업로드 실패 시 2 (retryCount - 1) 알고리즘을 적용하여 네트워크 과부하를 방지하며 최대 3회 자동 재시도하도록 설계했습니다.

Non-Reactive Control Map: 일시정지/취소 요청은 Zustand 스토어에 매번 반영하면 불필요한 전체 리렌더링을 유발할 수 있으므로, 싱글톤 Map<string, UploadControl> 객체를 활용해 비동기 while 루프와 통신하는 사이드 채널을 구축했습니다.

## 실행 방법

```bash
npm install

# 개발 모드로 실행
npm run dev

# 빌드 결과물 실행
npm run preview
```

루트에서 실행한다면 다음 명령도 사용할 수 있습니다.

```bash
make install
make run1
```

## 개선 여지

- 브라우저 새로고침 시 상태 유지 & 다운로드 재개 되도록 기능 개선
- Vitest 기반 상태 전이 테스트 추가

## 사용 도구

- GitHub Copilot GPT-5.4
