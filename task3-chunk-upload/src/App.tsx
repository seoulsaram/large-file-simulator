import { useMemo } from 'react';
import './App.css';
import type { MockUploadFile, UploadStatus } from './types';
import {
  formatBytes,
  formatDuration,
  generateMockUploadFiles,
  summarizeUploads,
} from './utils/mockfileGenerator';

function App() {
  const mockFiles = useMemo(() => generateMockUploadFiles(80), []);

  const summary = useMemo(() => summarizeUploads(mockFiles), [mockFiles]);

  const statusCount = useMemo(() => {
    return mockFiles.reduce<Record<UploadStatus, number>>(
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
  }, [mockFiles]);

  const uploadedRate =
    summary.totalChunks === 0
      ? 0
      : Math.round((summary.uploadedChunks / summary.totalChunks) * 100);

  return (
    <main className='app'>
      <h1>Task 3: Chunk Upload Mock Viewer</h1>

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
        </div>

        <div className='table-body'>
          {mockFiles.map((item) => (
            <FileRow key={item.id} item={item} />
          ))}
        </div>
      </section>
    </main>
  );
}

const FileRow = ({ item }: { item: MockUploadFile }) => {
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
    </article>
  );
};

export default App;
