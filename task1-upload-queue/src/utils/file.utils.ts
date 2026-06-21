import type { QueueFileInput } from '../types/file.type';

export const readAllDirectoryEntries = async (
  reader: FileSystemDirectoryReader,
): Promise<FileSystemEntry[]> => {
  const entries: FileSystemEntry[] = [];

  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });

    // 더는 읽을 항목이 없으면 종료
    if (batch.length === 0) {
      return entries;
    }

    entries.push(...batch);
  }
};

export const readFileEntry = (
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

export const readDirectoryEntry = async (entry: FileSystemDirectoryEntry) => {
  const children = await readAllDirectoryEntries(entry.createReader());
  const collected = await Promise.all(children.map(processEntry));
  return collected.flat();
};

export const processEntry = async (
  entry: FileSystemEntry,
): Promise<QueueFileInput[]> => {
  if (entry.isFile) {
    return readFileEntry(entry as FileSystemFileEntry);
  }

  return readDirectoryEntry(entry as FileSystemDirectoryEntry);
};

export const normalizeFileSelection = (files: FileList | File[]) =>
  Array.from(files).map((file) => {
    return {
      file,
      sourcePath: file.webkitRelativePath || file.name,
    };
  });

export const extractDroppedFiles = async (
  items: DataTransferItemList | null,
) => {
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

export const createMockFile = (sizeMb: number, name: string) =>
  new File([new ArrayBuffer(sizeMb * 1024 * 1024)], name, {
    type: 'application/octet-stream',
  });
