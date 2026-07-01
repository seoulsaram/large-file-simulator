# 대량 파일업로드 시뮬레이터

## 개요

대용량 파일 처리, 스토리지 UI/UX, 안정적인 업로드 아키텍처를 구현한 시뮬레이터.

## 백엔드 모킹 도구는 MSW를 사용함

- **Official Docs**: https://mswjs.io

### 1. 멀티 파일 업로드 큐 시스템

React + TypeScript + Zustand + MSW 기반으로 구현한 업로드 큐 웹페이지.

### 2. 대용량 파일 목록 UI

대규모 파일 및 폴더 데이터를 브라우저 환경에서 성능 저하 없이 부드럽게 렌더링하고, 다중 선택 및 드래그 앤 드롭 이동을 제어하는 고성능 파일 탐색기.

### 3. 설계 문서

React + TypeScript + Zustand + MSW 기반으로 구현한 대용량 파일 청크 분할 업로드 시스템.

## 로컬 실행 방법

```bash
# 의존성 설치
make install

# task1
make run1

# task2
make run2

# task3
make run3
```
