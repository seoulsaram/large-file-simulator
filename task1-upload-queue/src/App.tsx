import { useState, useRef, useEffect } from 'react';
import { useUploadQueueStore } from './store/uploadQueueStore';
import type { QueueFileInput } from './types/file.type';
import { readAllDirectoryEntries } from './utils/file.utils';

/* 
여러 개의 파일을 순차적으로 업로드하는 업로드 큐 시스템(UI + 로직)을 구현합니다.

요구사항
-여러 파일 선택 가능 ✅
-드래그앤 드롭으로 파일 업로드 가능 ✅
-폴더 업로드 처리 가능 (폴더 내 파일을 모두 대기열에 추가) ✅
-대기열 UI 표시 (이름, 크기, 상태)
-상태 종류: pending, uploading, paused, completed, failed, cancelled

업로드처리
-한 번에 하나씩 순차 업로드
-진행률, 속도(MB/s), 예상 시간 표시
-자동으로 다음 파일 업로드
-개별 취소 & 전체 취소
-개별 일시정지 / 재개
-네트워크 오류 발생 시 자동 재시도(최대 3회)

*/
function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const items = useUploadQueueStore((state) => state.items);
  const enqueueFiles = useUploadQueueStore((state) => state.enqueueFiles);

  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '');
    folderInputRef.current?.setAttribute('directory', '');
  }, []);

  const normalizeFileSelection = (files: FileList | File[]) =>
    Array.from(files).map((file) => {
      return {
        file,
        sourcePath: file.webkitRelativePath || file.name,
      };
    });

  const onFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    enqueueFiles(normalizeFileSelection(files));
    event.target.value = '';
  };

  const readFileEntry = (
    entry: FileSystemFileEntry,
  ): Promise<QueueFileInput[]> => {
    return new Promise((resolve, reject) => {
      entry.file(
        (file) => {
          resolve([
            {
              file,
              sourcePath: entry.fullPath.replace(/^\//, ''),
            },
          ]);
        },
        (error) => reject(error),
      );
    });
  };

  const readDirectoryEntry = async (entry: FileSystemDirectoryEntry) => {
    const children = await readAllDirectoryEntries(entry.createReader());
    const collected = await Promise.all(children.map(processEntry));
    return collected.flat();
  };

  const processEntry = async (
    entry: FileSystemEntry,
  ): Promise<QueueFileInput[]> => {
    if (entry.isFile) {
      return readFileEntry(entry as FileSystemFileEntry);
    }

    return readDirectoryEntry(entry as FileSystemDirectoryEntry);
  };

  const extractDroppedFiles = async (items: DataTransferItemList | null) => {
    if (!items || items.length === 0) {
      alert('파일이 없습니다. 다시 시도해주세요.');
      return [];
    }

    const collected = await Promise.all(
      Array.from(items).map(async (item) => {
        const entry = item.webkitGetAsEntry?.();
        if (entry) {
          return processEntry(entry);
        }

        // webkitGetAsEntry 지원하지 않는 브라우저 대응
        const file = item.getAsFile();
        if (!file) {
          return [];
        }

        return [
          {
            file,
            sourcePath: file.name,
          },
        ];
      }),
    );

    const flattened = collected.flat();
    return flattened.length > 0 ? flattened : [];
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
            <strong>0{/* 파일 갯수 */}</strong>
            <span>진행 중</span>
          </article>
          <article>
            <strong>0{/* 파일 갯수 */}</strong>
            <span>완료</span>
          </article>
          <article>
            <strong>0{/* 파일 갯수 */}</strong>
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
          <button type='button' className='cancel'>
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
      </section>

      <section className='section'>
        <h2>업로드 목록</h2>
      </section>
    </main>
  );
}

export default App;
