import { useEffect, useMemo, useState } from 'react';
import './App.css';
import type { MockUploadFile, UploadStatus } from './types';
import {
  formatBytes,
  formatDuration,
  summarizeUploads,
} from './utils/mockfileGenerator';
import { useUploadStore } from './store/upload.store';
import { runAllTests } from './utils/testScenarios';

function App() {
  const [testRunning, setTestRunning] = useState(false);

  const files = useUploadStore((state) => state.files);
  const isSimulationRunning = useUploadStore(
    (state) => state.isSimulationRunning,
  );
  const generateMockFiles = useUploadStore((state) => state.generateMockFiles);
  const startSimulation = useUploadStore((state) => state.startSimulation);
  const pauseSimulation = useUploadStore((state) => state.pauseSimulation);
  const resumeSimulation = useUploadStore((state) => state.resumeSimulation);
  const resetSimulation = useUploadStore((state) => state.resetSimulation);
  const startFile = useUploadStore((state) => state.startFile);
  const pauseFile = useUploadStore((state) => state.pauseFile);
  const resumeFile = useUploadStore((state) => state.resumeFile);
  const retryFailedChunks = useUploadStore((state) => state.retryFailedChunks);
  const resumePersistedUploads = useUploadStore(
    (state) => state.resumePersistedUploads,
  );

  useEffect(() => {
    void resumePersistedUploads();
  }, [resumePersistedUploads]);

  const handleRunTests = async (): Promise<void> => {
    setTestRunning(true);
    try {
      await runAllTests();
    } finally {
      setTestRunning(false);
    }
  };

  const summary = useMemo(() => summarizeUploads(files), [files]);

  const statusCount = useMemo(() => {
    return files.reduce<Record<UploadStatus, number>>(
      (accumulator, item) => {
        accumulator[item.status] += 1;
        return accumulator;
      },
      {
        pending: 0,
        uploading: 0,
        paused: 0,
        failed: 0,
        completed: 0,
      },
    );
  }, [files]);

  const uploadedRate =
    summary.totalChunks === 0
      ? 0
      : Math.round((summary.uploadedChunks / summary.totalChunks) * 100);

  const hasFiles = files.length > 0;
  const hasPausedFiles = files.some((file) => file.status === 'paused');
  const hasRunnableFiles = files.some(
    (file) => file.status === 'pending' || file.status === 'failed',
  );

  return (
    <main className='app'>
      <h1>청크 기반 대용량 업로드 (Resumable Upload)</h1>

      <section className='control-strip'>
        <button
          className='control-btn primary'
          onClick={() => generateMockFiles(30)}
          type='button'
        >
          Mock 파일 생성
        </button>
        <button
          className='control-btn'
          onClick={() => {
            void startSimulation();
          }}
          disabled={!hasFiles || isSimulationRunning || !hasRunnableFiles}
          type='button'
        >
          기능 시뮬레이트 시작
        </button>
        <button
          className='control-btn'
          onClick={pauseSimulation}
          disabled={!isSimulationRunning}
          type='button'
        >
          업로드 중단
        </button>
        <button
          className='control-btn'
          onClick={() => {
            void resumeSimulation();
          }}
          disabled={!hasPausedFiles}
          type='button'
        >
          업로드 재개
        </button>
        <button
          className='control-btn danger'
          onClick={resetSimulation}
          disabled={!hasFiles}
          type='button'
        >
          초기화
        </button>
        <button
          className='control-btn'
          onClick={() => {
            void handleRunTests();
          }}
          disabled={testRunning}
          type='button'
          title='권장 테스트 시나리오 실행 (50MB, 100MB, 200MB) - 콘솔에서 결과 확인'
        >
          {testRunning ? '테스트 실행 중...' : '📋 테스트 시나리오'}
        </button>
      </section>

      <section className='summary-grid'>
        <article className='summary-card'>
          <h2>전체 파일</h2>
          <strong>{summary.totalFiles.toLocaleString()} 개</strong>
        </article>
        <article className='summary-card'>
          <h2>전체 크기</h2>
          <strong>{formatBytes(summary.totalBytes)}</strong>
        </article>
        <article className='summary-card'>
          <h2>업로드된 청크</h2>
          <strong>
            {summary.uploadedChunks.toLocaleString()} /{' '}
            {summary.totalChunks.toLocaleString()}
          </strong>
        </article>
        <article className='summary-card'>
          <h2>전체 진행률</h2>
          <strong>{uploadedRate}%</strong>
        </article>
      </section>

      <section className='status-strip'>
        <span>업로드 중 {statusCount.uploading}</span>
        <span>대기 중 {statusCount.pending}</span>
        <span>일시 중지 {statusCount.paused}</span>
        <span>실패 {statusCount.failed}</span>
        <span>완료 {statusCount.completed}</span>
      </section>

      <section className='table-wrap'>
        <div className='table-head'>
          <span>파일</span>
          <span>유형</span>
          <span>크기</span>
          <span>청크</span>
          <span>상태</span>
          <span>속도</span>
          <span>예상 시간</span>
          <span>진행률</span>
          <span>제어</span>
        </div>

        <div className='table-body'>
          {files.map((item) => (
            <FileRow
              key={item.id}
              item={item}
              onStart={() => {
                void startFile(item.id);
              }}
              onPause={() => pauseFile(item.id)}
              onResume={() => {
                void resumeFile(item.id);
              }}
              onRetry={() => {
                void retryFailedChunks(item.id);
              }}
            />
          ))}
          {files.length === 0 && (
            <div className='empty-state'>
              상단의 "Mock 파일 생성" 버튼을 눌러 시뮬레이션 대상을 만드세요.
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

interface FileRowProps {
  item: MockUploadFile;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
}

const FileRow = ({
  item,
  onStart,
  onPause,
  onResume,
  onRetry,
}: FileRowProps) => {
  const uploadedChunks = item.uploadedChunkIndexes.length;
  const progress = Math.round((uploadedChunks / item.chunkCount) * 100);

  return (
    <article className='table-row'>
      <span className='file-name' title={item.name}>
        {item.name}
      </span>
      <span className='type-badge'>{item.type}</span>
      <span>{formatBytes(item.sizeBytes)}</span>
      <span>
        {uploadedChunks}/{item.chunkCount}
      </span>
      <span className={`status ${item.status}`}>{item.status}</span>
      <span>
        {item.speedBytesPerSec
          ? `${formatBytes(item.speedBytesPerSec)}/s`
          : '-'}
      </span>
      <span>{formatDuration(item.estimatedSecondsRemaining)}</span>
      <span>
        <div className='progress'>
          <div className='progress-fill' style={{ width: `${progress}%` }} />
        </div>
        <small>{progress}%</small>
      </span>
      <span className='file-controls'>
        {item.status === 'pending' && (
          <button className='file-btn start' onClick={onStart} type='button'>
            시작
          </button>
        )}
        {item.status === 'failed' && (
          <div className='retry-container'>
            <button className='file-btn start' onClick={onStart} type='button'>
              처음부터
            </button>
            {item.failedChunkIndexes.length > 0 && (
              <button
                className='file-btn retry'
                onClick={onRetry}
                type='button'
              >
                재시도 ({item.failedChunkIndexes.length})
              </button>
            )}
          </div>
        )}
        {item.status === 'uploading' && (
          <button className='file-btn pause' onClick={onPause} type='button'>
            중단
          </button>
        )}
        {item.status === 'paused' && (
          <button className='file-btn resume' onClick={onResume} type='button'>
            재개
          </button>
        )}
      </span>
    </article>
  );
};

export default App;
