import type { NodeType, FileSystemMap } from '../types';

export interface FlatNode {
  id: string;
  name: string;
  type: NodeType;
  depth: number;
  isExpanded: boolean;
  hasChildren: boolean;
}

export const flattenTree = (
  nodeId: string,
  fileSystem: FileSystemMap,
  expandedIds: string[],
  depth = 0,
  result: FlatNode[] = [],
): FlatNode[] => {
  const node = fileSystem[nodeId];
  if (!node) return result;

  const isExpanded = expandedIds.includes(nodeId);
  const hasChildren = !!(node.childrenIds && node.childrenIds.length > 0);

  // 1. 현재 노드를 리스트에 추가 (루트 폴더도 표시하기 위함)
  result.push({
    id: node.id,
    name: node.name,
    type: node.type,
    depth,
    isExpanded,
    hasChildren,
  });

  // 2. 폴더가 펼쳐져 있고 자식이 있다면, 자식 노드들을 재귀적으로 추가
  if (node.type === 'folder' && isExpanded && node.childrenIds) {
    // 폴더가 먼저 나오고 파일이 나중에 나오도록 정렬
    const sortedChildrenIds = [...node.childrenIds].sort((a, b) => {
      const isFolderA = fileSystem[a].type === 'folder' ? 1 : 0;
      const isFolderB = fileSystem[b].type === 'folder' ? 1 : 0;
      return isFolderB - isFolderA; // 폴더 우선
    });

    for (const childId of sortedChildrenIds) {
      flattenTree(childId, fileSystem, expandedIds, depth + 1, result);
    }
  }

  return result;
};
