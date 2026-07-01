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
//파일 이동 시 발생시킬 미세한 지연. 드래그앤 드롭 비동기 처리 흉내용
const MOVE_DELAY_MS = 200;

/* 
시스템 객체 깊은 복사 함수.
기존 데이터(source)의 모든 노드를 순쇠하며 복사하되,
내부의 배열(childrenIds)까지 새 배열로 복사([...node.childrenIds])해
완전히 새로운 메모리 주소를 가진 객체(next)를 반환.
*/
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

/* 
특정 폴더(nodeId)안에 포함된 모든 하위 후손들의 ID를 추적해 Set집합으로 모아줌
성능을 위해 재귀함수 대신 스택과 반복문(while)을 활용한 DFS(깊이 우선 탐색)방식.
이미 확인한 id는 중복 처리를 방지(descendants.has(id))한다
*/
const collectDescendantIds = (
  fileSystem: FileSystemMap,
  nodeId: string,
): Set<string> => {
  const descendants = new Set<string>();
  //해당 노드의 childrenIds를 스택에 넣고
  const stack = [...(fileSystem[nodeId]?.childrenIds ?? [])];

  while (stack.length > 0) {
    const id = stack.pop();
    //이미 확인한 id거나, 존재하지 않는 id라면 무시
    if (!id || descendants.has(id)) {
      continue;
    }

    descendants.add(id);
    //현재 노드(child)의 childrenIds를 스택에 넣어 다음 반복에서 확인하도록 함
    const node = fileSystem[id];
    //만약 현재 노드가 폴더이고, 하위 childrenIds가 존재한다면 스택에 추가
    if (node?.childrenIds?.length) {
      stack.push(...node.childrenIds);
    }
  }

  //인자로 받은 nodeId의 모든 후손 ID를 Set으로 반환
  return descendants;
};

/* 
동시에 여러개를 이동할 때, 중복되거나 불필요한 상하관계 이동 대상을 걸러주는 함수
폴더A와 그 안에 있는 파일B를 동시에 선택해 다른 곳으로 이동하려 할 때,
부모인 폴더A만 이동하면 자식인 파일B는 자동으로 이동되므로, 파일B는 이동 대상에서 지워줌.
*/
const compactMoveIds = (fileSystem: FileSystemMap, ids: string[]): string[] => {
  const uniqueIds = Array.from(new Set(ids));

  return uniqueIds.filter((id) => {
    let currentParentId = fileSystem[id]?.parentId;
    while (currentParentId) {
      //이동하려는 대상 중 상위 폴더가 이미 이동 대상이라면, 현재 노드는 이동 대상에서 제외
      //즉, 상위 폴더가 이동되면 하위 노드는 자동으로 이동되므로 중복 이동 방지
      if (uniqueIds.includes(currentParentId)) {
        return false;
      }

      currentParentId = fileSystem[currentParentId]?.parentId ?? null;
    }

    return true;
  });
};

/* 
파일이 이동된 후, 모든 폴더의 누적 요량(size)를 하위 노드들으 기반으로 다시 계산.
재귀적으로 가장 밑바닥에 있는 파일들의 용량을 더해 올라와서 부모 폴더의 node.size속성을 변경
*/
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
    generateMockFileSystem(1000),
  );

  // 현재 선택된 폴더 상태 관리 (기본값 root) Board에 보여지고 있는 폴더.
  const [currentFolderId, setCurrentFolderId] = useState<string>('root');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  //현재 선택된 폴더/파일의 ID 배열 상태 관리. Sidebar와 Board에서 공유됨
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // 현재 폴더에 들어있는 전체 항목 리스트 추출
  const currentFolderItems = useMemo(() => {
    const currentFolder = fileSystem[currentFolderId];
    if (!currentFolder || !currentFolder.childrenIds) return [];
    return currentFolder.childrenIds
      .map((id) => fileSystem[id])
      .filter(Boolean); //혹시 null,undefined인 경우를 걸러내기 위해 filter(Boolean) 사용
  }, [fileSystem, currentFolderId]);

  // 현재 폴더의 총 용량 계산. StatusBoard에 보여주는 용도
  const totalCount = currentFolderItems.length;
  const totalSize = fileSystem[currentFolderId]?.size ?? 0;

  const selectedCount = selectedIds.length;

  /* 
  현재 사용자가 선택한 대상들의 용량 총합을 구함
  selectedIds, fileSystem이 변경될 때마다 useMemo로 재계산
  */
  const selectedSize = useMemo(() => {
    const visited = new Set<string>();
    const stack = [...selectedIds];
    let total = 0;

    while (stack.length > 0) {
      const id = stack.pop();
      if (!id || visited.has(id)) {
        continue;
      }
      //중복 계산 방지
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

  /* 
  아이템들(itemIds)을 특정 목적지 폴더(targetFolderId)로 이동시키는 함수.
  자식 컴포넌트들에게 props로 전달되므로 불필요한 재렌더링 방지를 위해 useCallback사용
  */
  /* 
 디팬던시에 fileSystem이 들어가면, fileSystem이 변경될 때마다 handleMoveItems가 새로 생성되어
 Sidebar와 Board가 불필요하게 재렌더링됨. 따라서 fileSystem을 디팬던시에서 제거하고,
 setFileSystem의 콜백 함수 내부에서 fileSystem을 참조하도록 변경.
 */
  const handleMoveItems = useCallback(
    (itemIds: string[], targetFolderId: string) => {
      //window.setTimeout을 통해 MOVE_DELAY_MS만큼 뒤에 비동기적으로 실제 상태 업데이트
      window.setTimeout(() => {
        setFileSystem((prev) => {
          const targetFolder = prev[targetFolderId];
          /* 예외처리 1. 대상 폴더가 존재하지 않거나 폴더가 아닌 경우 아무 작업도 수행하지 않음 */
          if (!targetFolder || targetFolder.type !== 'folder') {
            return prev;
          }

          /* 예외처리 2. 이동할 대상들 중 유효한 노드만 필터.
          루트 폴더는 이동할 수 없고, 자기 자신 폴더 안으로 자기를 이동하는 것도 불가하므로 제외시킴
           */
          const candidateIds = itemIds.filter((id) => {
            const node = prev[id];
            return !!node && id !== ROOT_ID && id !== targetFolderId;
          });

          if (candidateIds.length === 0) {
            return prev;
          }

          //유효한 이동 대상들만 추출
          const moveIds = compactMoveIds(prev, candidateIds);
          if (moveIds.length === 0) {
            return prev;
          }

          /* 
          예외처리 3. 부모 폴더를 자기 자신의 하위 폴더 내부로 이동시키는 모순 상황 방지
          */
          const invalidTarget = moveIds.some((id) => {
            /* 이동할 대상(id)의 하위 후손 목록(collectDescendantIds)중에
               목적지 폴더(targetFolderId)가 포함되어 있따면,
               이는 '나를 내 자식 속으로 넣겠다'는 뜻이 되므로 트리구조가 깨짐. 
               이 경우 작업 취소
            */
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

          /* 
          검증이 끝났으므로 데이터 조작 시작.
          cloneFileSystem으로 새 객체 next를 만듦
          */
          const next = cloneFileSystem(prev);
          let changed = false;

          /* 이동할 아이템들을 하나씩 순회하며, 이미 그 폴더에 위치해 있다면 건너뜀 */
          for (const id of moveIds) {
            const node = next[id];
            if (!node) {
              continue;
            }

            const currentParentId = node.parentId;
            if (currentParentId === targetFolderId) {
              continue;
            }

            //기존 부모 노드와의 연결을 끊어줌 (기존 부모의 자식배열 내에서 내 ID를 제거)
            if (currentParentId) {
              const currentParent = next[currentParentId];
              if (currentParent?.childrenIds) {
                currentParent.childrenIds = currentParent.childrenIds.filter(
                  (childId) => childId !== id,
                );
              }
            }

            node.parentId = targetFolderId;

            //목적지 폴더의 자식 배열이 없으면 초기화
            if (!next[targetFolderId].childrenIds) {
              next[targetFolderId].childrenIds = [];
            }

            //목적지 폴더의 자식 배열에 현재 노드 ID가 없으면 추가
            if (!next[targetFolderId].childrenIds?.includes(id)) {
              next[targetFolderId].childrenIds?.push(id);
            }

            changed = true;
          }

          if (!changed) {
            return prev;
          }

          //변경사항이 있는 경우 폴더 크기 재계산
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
