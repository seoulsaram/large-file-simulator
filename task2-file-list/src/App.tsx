import { useCallback, useMemo, useState } from 'react';
import './App.css';
import Board from './components/Board';
import type { SortField, SortOrder, ViewMode } from './components/Board';
import Sidebar from './components/Sidebar';
import StatusBoard from './components/StatusBoard';
import { generateMockFileSystem } from './utils/mockfileGenerator';
import BreadCrumbNav from './components/BreadcrumbNav';
import type { FileSystemMap } from './types';

const ROOT_ID = 'root';
const MOVE_DELAY_MS = 200;

const cloneFileSystem = (source: FileSystemMap): FileSystemMap => {
  const next: FileSystemMap = {};

  for (const id of Object.keys(source)) {
    const node = source[id];
    next[id] = {
      ...node,
      childrenIds: node.childrenIds ? [...node.childrenIds] : undefined,
    };
  }

  return next;
};

const collectDescendantIds = (
  fileSystem: FileSystemMap,
  nodeId: string,
): Set<string> => {
  const descendants = new Set<string>();
  const stack = [...(fileSystem[nodeId]?.childrenIds ?? [])];

  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || descendants.has(id)) {
      continue;
    }

    descendants.add(id);
    const node = fileSystem[id];
    if (node?.childrenIds?.length) {
      stack.push(...node.childrenIds);
    }
  }

  return descendants;
};

const compactMoveIds = (fileSystem: FileSystemMap, ids: string[]): string[] => {
  const uniqueIds = Array.from(new Set(ids));

  return uniqueIds.filter((id) => {
    let currentParentId = fileSystem[id]?.parentId;
    while (currentParentId) {
      if (uniqueIds.includes(currentParentId)) {
        return false;
      }

      currentParentId = fileSystem[currentParentId]?.parentId ?? null;
    }

    return true;
  });
};

const recalculateFolderSizes = (
  fileSystem: FileSystemMap,
  nodeId = ROOT_ID,
): number => {
  const node = fileSystem[nodeId];
  if (!node) {
    return 0;
  }

  if (node.type !== 'folder') {
    return node.size;
  }

  const children = node.childrenIds ?? [];
  const total = children.reduce(
    (accumulator, childId) =>
      accumulator + recalculateFolderSizes(fileSystem, childId),
    0,
  );

  node.size = total;
  return total;
};

function App() {
  const [fileSystem, setFileSystem] = useState<FileSystemMap>(() =>
    generateMockFileSystem(10000),
  );

  // 현재 선택된 폴더 상태 관리 (기본값 root)
  const [currentFolderId, setCurrentFolderId] = useState<string>('root');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // 현재 폴더에 들어있는 전체 항목 리스트 추출
  const currentFolderItems = useMemo(() => {
    const currentFolder = fileSystem[currentFolderId];
    if (!currentFolder || !currentFolder.childrenIds) return [];
    return currentFolder.childrenIds
      .map((id) => fileSystem[id])
      .filter(Boolean);
  }, [fileSystem, currentFolderId]);

  // 현재 폴더의 총 용량 계산
  const totalCount = currentFolderItems.length;
  const totalSize = fileSystem[currentFolderId]?.size ?? 0;

  const selectedCount = selectedIds.length;
  const selectedSize = useMemo(() => {
    const visited = new Set<string>();
    const stack = [...selectedIds];
    let total = 0;

    while (stack.length > 0) {
      const id = stack.pop();
      if (!id || visited.has(id)) {
        continue;
      }

      visited.add(id);

      const targetItem = fileSystem[id];
      if (!targetItem) {
        continue;
      }

      if (targetItem.type === 'folder' && targetItem.childrenIds?.length) {
        stack.push(...targetItem.childrenIds);
        continue;
      }

      total += targetItem.size;
    }

    return total;
  }, [selectedIds, fileSystem]);

  const handleMoveItems = useCallback(
    (itemIds: string[], targetFolderId: string) => {
      window.setTimeout(() => {
        setFileSystem((prev) => {
          const targetFolder = prev[targetFolderId];
          if (!targetFolder || targetFolder.type !== 'folder') {
            return prev;
          }

          const candidateIds = itemIds.filter((id) => {
            const node = prev[id];
            return !!node && id !== ROOT_ID && id !== targetFolderId;
          });

          if (candidateIds.length === 0) {
            return prev;
          }

          const moveIds = compactMoveIds(prev, candidateIds);
          if (moveIds.length === 0) {
            return prev;
          }

          const invalidTarget = moveIds.some((id) => {
            if (id === targetFolderId) {
              return true;
            }

            const node = prev[id];
            if (!node || node.type !== 'folder') {
              return false;
            }

            return collectDescendantIds(prev, id).has(targetFolderId);
          });

          if (invalidTarget) {
            return prev;
          }

          const next = cloneFileSystem(prev);
          let changed = false;

          for (const id of moveIds) {
            const node = next[id];
            if (!node) {
              continue;
            }

            const currentParentId = node.parentId;
            if (currentParentId === targetFolderId) {
              continue;
            }

            if (currentParentId) {
              const currentParent = next[currentParentId];
              if (currentParent?.childrenIds) {
                currentParent.childrenIds = currentParent.childrenIds.filter(
                  (childId) => childId !== id,
                );
              }
            }

            node.parentId = targetFolderId;

            if (!next[targetFolderId].childrenIds) {
              next[targetFolderId].childrenIds = [];
            }

            if (!next[targetFolderId].childrenIds?.includes(id)) {
              next[targetFolderId].childrenIds?.push(id);
            }

            changed = true;
          }

          if (!changed) {
            return prev;
          }

          recalculateFolderSizes(next);
          return next;
        });
      }, MOVE_DELAY_MS);
    },
    [],
  );

  return (
    <main className='app'>
      <h1>대용량 파일 목록 UI</h1>
      <section className='section status-board'>
        {' '}
        <StatusBoard
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          filterType={filterType}
          onFilterTypeChange={setFilterType}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOrder={sortOrder}
          onSortOrderChange={setSortOrder}
          selectedCount={selectedCount}
          totalCount={totalCount}
          selectedSize={selectedSize}
          totalSize={totalSize}
        />
      </section>
      <section className='section main-content'>
        <Sidebar
          fileSystem={fileSystem}
          currentFolderId={currentFolderId}
          onSelectFolder={setCurrentFolderId}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          onMoveItems={handleMoveItems}
        />
        <div className='content-area'>
          <BreadCrumbNav
            fileSystem={fileSystem}
            currentFolderId={currentFolderId}
            onSelectFolder={setCurrentFolderId}
          />
          <Board
            fileSystem={fileSystem}
            currentFolderId={currentFolderId}
            onSelectFolder={setCurrentFolderId}
            viewMode={viewMode}
            searchQuery={searchQuery}
            filterType={filterType}
            sortBy={sortBy}
            sortOrder={sortOrder}
            selectedIds={selectedIds}
            setSelectedIds={setSelectedIds}
            onMoveItems={handleMoveItems}
          />
        </div>
      </section>
    </main>
  );
}

export default App;
