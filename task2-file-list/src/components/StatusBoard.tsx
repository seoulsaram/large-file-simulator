import type { SortField, SortOrder, ViewMode } from './Board';
import './StatusBoard.css';

interface StatusBoardProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  filterType: string;
  onFilterTypeChange: (value: string) => void;
  sortBy: SortField;
  onSortByChange: (field: SortField) => void;
  sortOrder: SortOrder;
  onSortOrderChange: (order: SortOrder) => void;
  selectedCount: number;
  totalCount: number;
  selectedSize: number;
  totalSize: number;
}

const formatSize = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

export default function StatusBoard({
  viewMode,
  onViewModeChange,
  searchQuery,
  onSearchQueryChange,
  filterType,
  onFilterTypeChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onSortOrderChange,
  selectedCount,
  totalCount,
  selectedSize,
  totalSize,
}: StatusBoardProps) {
  return (
    <div className='status-board-container'>
      {/* 상단 컨트롤 영역 */}
      <div className='status-controls-toolbar'>
        <div className='control-group left'>
          {/* 뷰 토글 세그먼트 */}
          <div className='view-toggle-group'>
            <button
              type='button'
              className={`toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => onViewModeChange('list')}
            >
              ☰ 리스트
            </button>
            <button
              type='button'
              className={`toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => onViewModeChange('grid')}
            >
              ⣿ 그리드
            </button>
          </div>

          <div className='search-wrapper'>
            <input
              type='text'
              className='search-field'
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder='현재 위치에서 검색...'
            />
          </div>
        </div>

        <div className='control-group right'>
          <div className='select-wrapper'>
            <span className='select-label'>필터</span>
            <select
              className='styled-select'
              value={filterType}
              onChange={(e) => onFilterTypeChange(e.target.value)}
            >
              <option value='all'>모든 파일</option>
              <option value='folder'>폴더</option>
              <option value='image'>이미지</option>
              <option value='document'>문서</option>
              <option value='video'>동영상</option>
              <option value='archive'>압축파일</option>
            </select>
          </div>

          <div className='select-wrapper'>
            <span className='select-label'>정렬</span>
            <select
              className='styled-select'
              value={sortBy}
              onChange={(e) => onSortByChange(e.target.value as SortField)}
            >
              <option value='name'>이름</option>
              <option value='size'>크기</option>
              <option value='modifiedAt'>수정일</option>
            </select>
          </div>

          <div className='select-wrapper'>
            <span className='select-label'>순서</span>
            <select
              className='styled-select'
              value={sortOrder}
              onChange={(e) => onSortOrderChange(e.target.value as SortOrder)}
            >
              <option value='asc'>오름차순</option>
              <option value='desc'>내림차순</option>
            </select>
          </div>
        </div>
      </div>

      {/* 하단 메타 데이터 요약 바 */}
      <div className='status-summary-bar'>
        <div className='summary-item'>
          현재 폴더 항목: <strong className='highlight'>{totalCount}</strong>개
          <span className='size-dim'>(총 {formatSize(totalSize)})</span>
        </div>

        {selectedCount > 0 && (
          <div className='summary-item selection-info animate-fade-in'>
            <span className='divider'>|</span>
            선택됨: <strong className='blue-highlight'>{selectedCount}</strong>
            개 항목
            <span className='size-dim'>
              (선택 크기: {formatSize(selectedSize)})
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
