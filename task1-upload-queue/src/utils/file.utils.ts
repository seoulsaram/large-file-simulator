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
