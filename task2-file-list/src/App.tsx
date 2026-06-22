import { useMemo, useState } from 'react';
import './App.css';
import Board from './components/Board';
import type { SortField, SortOrder, ViewMode } from './components/Board';
import Sidebar from './components/Sidebar';
import StatusBoard from './components/StatusBoard';
import { generateMockFileSystem } from './utils/mockfileGenerator';
import BreadCrumbNav from './components/BreadcrumbNav';

function App() {
  // 대용량 Mock 데이터 생성
  const mockFileSystem = useMemo(() => generateMockFileSystem(10000), []);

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
    const currentFolder = mockFileSystem[currentFolderId];
    if (!currentFolder || !currentFolder.childrenIds) return [];
    return currentFolder.childrenIds
      .map((id) => mockFileSystem[id])
      .filter(Boolean);
  }, [mockFileSystem, currentFolderId]);

  // 현재 폴더의 총 용량 계산
  const totalCount = currentFolderItems.length;
  const totalSize = mockFileSystem[currentFolderId]?.size ?? 0;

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

      const targetItem = mockFileSystem[id];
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
  }, [selectedIds, mockFileSystem]);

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
          fileSystem={mockFileSystem}
          currentFolderId={currentFolderId}
          onSelectFolder={setCurrentFolderId}
        />
        <div className='content-area'>
          <BreadCrumbNav
            fileSystem={mockFileSystem}
            currentFolderId={currentFolderId}
            onSelectFolder={setCurrentFolderId}
          />
          <Board
            fileSystem={mockFileSystem}
            currentFolderId={currentFolderId}
            onSelectFolder={setCurrentFolderId}
            viewMode={viewMode}
            searchQuery={searchQuery}
            filterType={filterType}
            sortBy={sortBy}
            sortOrder={sortOrder}
            selectedIds={selectedIds}
            setSelectedIds={setSelectedIds}
          />
        </div>
      </section>
    </main>
  );
}

export default App;
