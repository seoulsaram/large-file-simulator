export type NodeType = 'folder' | 'image' | 'document' | 'video' | 'archive';

export interface FileNode {
  id: string;
  name: string;
  type: NodeType;
  size: number; // 바이트 단위 (폴더의 경우 하위 파일 크기의 합산 혹은 0)
  modifiedAt: string; // ISO String (정렬용)
  parentId: string | null; // 부모 폴더 ID (최상위는 null)
  childrenIds?: string[]; // 폴더 타입일 경우에만 하위 노드의 ID 배열 보유
}

// 전체 파일 시스템을 ID 기반으로 빠르게 조회하기 위한 Map 타입
export type FileSystemMap = Record<string, FileNode>;

// UI 상태 관리를 위한 선택 및 확장 상태 타입
export interface UIState {
  selectedIds: string[]; // 다중 선택된 노드 ID들
  expandedIds: string[]; // 트리에서 펼쳐진 폴더 ID들
  currentFolderId: string; // 현재 보드에 열려있는 폴더 ID
}
