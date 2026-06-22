import { useMemo, useState } from 'react';
import './App.css';
import Board from './components/Board';
import type { SortField, SortOrder, ViewMode } from './components/Board';
import Sidebar from './components/Sidebar';
// import StatusBoard from './components/StatusBoard';
import { generateMockFileSystem } from './utils/mockfileGenerator';
import BreadCrumbNav from './components/BreadcrumbNav';

function App() {
  // 1. 대용량 Mock 데이터 생성
  const mockFileSystem = useMemo(() => generateMockFileSystem(10000), []);

  // 2. 현재 선택된 폴더 상태 관리 (기본값 root)
  const [currentFolderId, setCurrentFolderId] = useState<string>('root');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  console.log(
    setViewMode,
    setSearchQuery,
    setFilterType,
    setSortBy,
    setSortOrder,
    setSelectedIds,
  );

  return (
    <main className='app'>
      <h1>대용량 파일 목록 UI</h1>
      <section className='section status-board'>{/* StatusBoard */}</section>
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
