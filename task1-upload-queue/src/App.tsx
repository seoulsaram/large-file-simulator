import { useState, useRef, useEffect } from 'react';
import { useUploadQueueStore } from './store/uploadQueueStore';
import {
  extractDroppedFiles,
  normalizeFileSelection,
} from './utils/file.utils';
import {
  formatDuration,
  formatSpeed,
  formatStatus,
} from './utils/format.utils';

/* 
여러 개의 파일을 순차적으로 업로드하는 업로드 큐 시스템(UI + 로직)을 구현합니다.

요구사항
-대기열 UI 표시 (이름, 크기, 상태)
- 진행률, 속도, 예상시간 표시

*/
function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const items = useUploadQueueStore((state) => state.items);
  const enqueueFiles = useUploadQueueStore((state) => state.enqueueFiles);
  const pauseItem = useUploadQueueStore((state) => state.pauseItem);
  const resumeItem = useUploadQueueStore((state) => state.resumeItem);
  const cancelItem = useUploadQueueStore((state) => state.cancelItem);
  const cancelAll = useUploadQueueStore((state) => state.cancelAll);
  const retryItem = useUploadQueueStore((state) => state.retryItem);

  const pendingCount = items.filter((item) => item.status === 'pending').length;
  const uploadingCount = items.filter(
    (item) => item.status === 'uploading',
  ).length;
  const completedCount = items.filter(
    (item) => item.status === 'completed',
  ).length;
  const failedCount = items.filter((item) => item.status === 'failed').length;

  useEffect(() => {
    // 폴더 선택을 위한 input 속성 설정
    folderInputRef.current?.setAttribute('webkitdirectory', '');
    folderInputRef.current?.setAttribute('directory', '');
  }, []);

  const onFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    enqueueFiles(normalizeFileSelection(files));
    event.target.value = '';
  };

  const onDrop = async (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = await extractDroppedFiles(event.dataTransfer.items);

    if (dropped.length > 0) {
      enqueueFiles(dropped);
    }
  };

  return (
    <main className='p-8 flex flex-col gap-4'>
      <h1>업로드 큐 시스템</h1>

      {/* 업로드 상태 대시보드 */}
      <section className='section'>
        <h2>업로드 상태</h2>

        <div className='dashboard'>
          <article>
            <strong>{items.length}</strong>
            <span>전체 파일</span>
          </article>
          <article>
            <strong>{uploadingCount}</strong>
            <span>진행 중</span>
          </article>
          <article>
            <strong>{completedCount}</strong>
            <span>완료</span>
          </article>
          <article>
            <strong>{pendingCount}</strong>
            <span>대기 중</span>
          </article>
          <article>
            <strong>{failedCount}</strong>
            <span>실패</span>
          </article>
        </div>
      </section>

      {/* 파일 업로드 섹션 */}
      <section
        className={`section ${isDragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
            return;
          }

          setIsDragging(false);
        }}
        onDrop={(e) => {
          void onDrop(e);
        }}
      >
        <h2>파일 또는 폴더 선택하기</h2>
        <span>파일을 선택하거나 드래그 앤 드롭으로 업로드할 수 있습니다.</span>

        <div className='upload-area'>
          <button
            type='button'
            className='file-select'
            onClick={() => fileInputRef.current?.click()}
          >
            파일 선택
          </button>
          <button
            type='button'
            className='folder-select'
            onClick={() => folderInputRef.current?.click()}
          >
            폴더 선택
          </button>
          <button
            type='button'
            className='cancel'
            onClick={() => void cancelAll()}
          >
            전체 취소
          </button>
        </div>

        <input
          ref={fileInputRef}
          type='file'
          hidden
          multiple
          onChange={onFileChange}
        />
        <input
          ref={folderInputRef}
          type='file'
          hidden
          multiple
          onChange={onFileChange}
        />
      </section>

      {/* 대기열 표시 */}
      <section className='section'>
        <h2>대기 목록</h2>
        <article>
          {items
            .filter((item) => item.status === 'pending')
            .map((item) => (
              <div key={item.id}>
                <span>{item.file.name}</span>
                <span>{item.status}</span>
              </div>
            ))}
        </article>
      </section>

      <section className='section'>
        <h2>업로드 목록</h2>
        <article className='mt-4 flex flex-col gap-2'>
          {items.length === 0 ? (
            <div>업로드한 내역이 없습니다.</div>
          ) : (
            items.map((item) => (
              <div key={item.id} className={`queue-item`}>
                <div className='flex items-center gap-3 flex-wrap'>
                  <span className='name'>{item.file.name}</span>
                  <span className={`status-badge badge-${item.status}`}>
                    {formatStatus(item.status)}
                  </span>
                </div>
                <span className='path'>경로 : {item.sourcePath}</span>

                <div className='metadata flex items-center gap-3'>
                  <span>진행률 : {item.progress}%</span>
                  <span>
                    속도 :{' '}
                    {item.status === 'uploading'
                      ? formatSpeed(item.speedMbps)
                      : '--'}
                  </span>
                  <span>예상 시간 : {formatDuration(item.etaSeconds)}</span>
                </div>

                <div className='queue-item-actions'>
                  {item.status === 'pending' || item.status === 'uploading' ? (
                    <button
                      type='button'
                      className='stop'
                      onClick={() => pauseItem(item.id)}
                    >
                      일시정지
                    </button>
                  ) : null}
                  {item.status === 'paused' ? (
                    <button
                      type='button'
                      className='resume'
                      onClick={() => resumeItem(item.id)}
                    >
                      재개
                    </button>
                  ) : null}
                  {item.status === 'failed' ? (
                    <button
                      type='button'
                      className='retry'
                      onClick={() => void retryItem(item.id)}
                    >
                      수동 재시도
                    </button>
                  ) : null}
                  {item.status !== 'completed' &&
                  item.status !== 'cancelled' ? (
                    <button
                      type='button'
                      className='cancel'
                      onClick={() => void cancelItem(item.id)}
                    >
                      취소
                    </button>
                  ) : null}
                </div>

                {item.errorMessage ? (
                  <div className='error-message'>{item.errorMessage}</div>
                ) : null}
              </div>
            ))
          )}
        </article>
      </section>
    </main>
  );
}

export default App;
