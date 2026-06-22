import type { FileNode, FileSystemMap, NodeType } from '../types';

// FILE_TYPES 타입을 명확히 제한하여 아래 반복문에서의 불필요한 타입 단언(as)을 제거합니다.
const FILE_TYPES: Exclude<NodeType, 'folder'>[] = [
  'image',
  'document',
  'video',
  'archive',
];

const EXTENSIONS: Record<Exclude<NodeType, 'folder'>, string[]> = {
  image: ['jpg', 'png', 'gif', 'webp'],
  document: ['pdf', 'docx', 'xlsx', 'txt'],
  video: ['mp4', 'mkv', 'avi'],
  archive: ['zip', 'rar', '7z'],
};

// 랜덤 데이터 헬퍼 함수들
const getRandomElem = <T>(arr: T[]): T =>
  arr[Math.floor(Math.random() * arr.length)];
const getRandomSize = (): number =>
  Math.floor(Math.random() * 1024 * 1024 * 100); // 최대 100MB
const getRandomDate = (): string => {
  const start = new Date(2025, 0, 1).getTime();
  const end = new Date().getTime();
  return new Date(start + Math.random() * (end - start)).toISOString();
};

export const generateMockFileSystem = (totalCount = 5050): FileSystemMap => {
  const fileSystem: FileSystemMap = {};

  // 1. 최상위 루트 폴더 생성
  fileSystem['root'] = {
    id: 'root',
    name: '내 드라이브',
    type: 'folder',
    size: 0,
    modifiedAt: getRandomDate(),
    parentId: null,
    childrenIds: [],
  };

  // Depth별 폴더를 추적하기 위한 배열 (3~4 Depth 보장용)
  const foldersByDepth: string[][] = [['root'], [], [], []];
  let currentIdCounter = 1;

  // 2. 폴더 생성 (전체 아이템의 약 10%를 폴더로 구성 -> 약 500개)
  const totalFolders = Math.floor(totalCount * 0.1);

  for (let i = 0; i < totalFolders; i++) {
    const id = `folder_${currentIdCounter++}`;
    // 1~3 depth 중 랜덤하게 부모 선택 (결과적으로 2~4 depth 형성)
    const depth = Math.floor(Math.random() * 3) + 1;
    const parentId = getRandomElem(foldersByDepth[depth - 1]);

    const folderNode: FileNode = {
      id,
      name: `새 폴더_${id.split('_')[1]}`,
      type: 'folder',
      size: 0,
      modifiedAt: getRandomDate(),
      parentId,
      childrenIds: [],
    };

    fileSystem[id] = folderNode;

    const parentNode = fileSystem[parentId];
    if (parentNode) {
      if (!parentNode.childrenIds) {
        parentNode.childrenIds = [];
      }
      parentNode.childrenIds.push(id);
    }

    foldersByDepth[depth].push(id);
  }

  // 모든 폴더 리스트 합치기 (파일을 분배할 대상)
  const allFolderIds = Object.keys(fileSystem);

  // 3. 파일 생성 (나머지 90% 채우기)
  const totalFiles = totalCount - totalFolders - 1; // 루트 제외
  const createdFileIds: string[] = [];
  for (let i = 0; i < totalFiles; i++) {
    const id = `file_${currentIdCounter++}`;
    const parentId = getRandomElem(allFolderIds);
    const type = getRandomElem(FILE_TYPES);
    const ext = getRandomElem(EXTENSIONS[type]); // 타입 최적화로 'as' 단언 제거

    const fileNode: FileNode = {
      id,
      name: `데이터_파일_${id.split('_')[1]}.${ext}`,
      type,
      size: getRandomSize(),
      modifiedAt: getRandomDate(),
      parentId,
    };

    fileSystem[id] = fileNode;
    createdFileIds.push(id);

    const parentNode = fileSystem[parentId];
    if (parentNode) {
      if (!parentNode.childrenIds) {
        parentNode.childrenIds = [];
      }
      parentNode.childrenIds.push(id);
    }
  }

  for (const fileId of createdFileIds) {
    const node = fileSystem[fileId];
    if (!node || node.type === 'folder' || node.size <= 0) {
      continue;
    }

    let currentParentId = node.parentId;
    while (currentParentId) {
      const parentFolder = fileSystem[currentParentId];
      if (!parentFolder) {
        break;
      }

      parentFolder.size += node.size;
      currentParentId = parentFolder.parentId;
    }
  }

  return fileSystem;
};
