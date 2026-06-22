import React, {
  useState,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
} from 'react';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';
import type { FileSystemMap, FileNode, NodeType } from '../types';
import './Board.css';

/* 
TODO: 
- 드래그앤드롭 폴더/파일 이동
*/

// 외부에 노출할 뷰 및 정렬 타입 정의
export type ViewMode = 'list' | 'grid';
export type SortField = 'name' | 'size' | 'modifiedAt';
export type SortOrder = 'asc' | 'desc';

interface BoardProps {
  fileSystem: FileSystemMap;
  currentFolderId: string;
  onSelectFolder: (id: string) => void;

  // StatusBox와 공유하기 위해 상위에서 주입받는 필터 및 선택 상태들
  viewMode: ViewMode;
  searchQuery: string;
  filterType: string;
  sortBy: SortField;
  sortOrder: SortOrder;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
}

const GRID_GAP = 16;
const GRID_MIN_CARD_WIDTH = 220;
const LIST_MIN_SCROLL_WIDTH = 1200;

const formatSize = (bytes: number, type: NodeType): string => {
  if (type === 'folder') return '';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const formatDate = (isoString: string) => isoString.split('T')[0];

const getIcon = (type: string) => {
  if (type === 'folder') return '📁';
  if (type === 'image') return '🖼️';
  if (type === 'video') return '🎬';
  if (type === 'document') return '📄';
  return '📦';
};

interface BoardRowData {
  viewMode: ViewMode;
  processedItems: FileNode[];
  gridRows: (FileNode | null)[][];
  gridColumns: number;
  selectedIds: string[];
  onItemClick: (id: string, index: number, e: React.MouseEvent) => void;
  onItemDoubleClick: (item: FileNode) => void;
}

const BoardRow = React.memo(
  ({ index, style, data }: ListChildComponentProps<BoardRowData>) => {
    const {
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIds,
      onItemClick,
      onItemDoubleClick,
    } = data;

    if (viewMode === 'list') {
      const item = processedItems[index];
      if (!item) return null;
      const isSelected = selectedIds.includes(item.id);

      return (
        <div
          style={style}
          className={`list-row-container board-item-clickable hover:bg-gray-50 ${isSelected ? 'selected' : ''}`}
          onClick={(e) => onItemClick(item.id, index, e)}
          onDoubleClick={() => onItemDoubleClick(item)}
        >
          <div className='list-cell-name'>
            <span>{getIcon(item.type)}</span>
            <span>{item.name}</span>
          </div>
          <div className='list-cell-type'>{item.type.toUpperCase()}</div>
          <div className='list-cell-size'>
            {formatSize(item.size, item.type)}
          </div>
          <div className='list-cell-date'>{formatDate(item.modifiedAt)}</div>
        </div>
      );
    } else {
      const rowItems = gridRows[index];
      if (!rowItems) return null;

      return (
        <div style={style} className='grid-row-container'>
          {rowItems.map((item, idx) => {
            if (!item)
              return <div key={`empty-${idx}`} className='grid-card-empty' />;
            const isSelected = selectedIds.includes(item.id);

            return (
              <div
                key={item.id}
                className={`grid-card board-item-clickable ${isSelected ? 'selected' : ''}`}
                onClick={(e) =>
                  onItemClick(item.id, index * gridColumns + idx, e)
                }
                onDoubleClick={() => onItemDoubleClick(item)}
              >
                <div className='grid-card-icon'>{getIcon(item.type)}</div>
                <div className='grid-card-name' title={item.name}>
                  {item.name}
                </div>
                <div className='grid-card-size'>
                  {formatSize(item.size, item.type)}
                </div>
              </div>
            );
          })}
        </div>
      );
    }
  },
);

BoardRow.displayName = 'BoardRow';

export const Board: React.FC<BoardProps> = ({
  fileSystem,
  currentFolderId,
  onSelectFolder,
  viewMode,
  searchQuery,
  filterType,
  sortBy,
  sortOrder,
  selectedIds,
  setSelectedIds,
}) => {
  const lastSelectedIdRef = useRef<string | null>(null);
  const boardContentRef = useRef<HTMLDivElement | null>(null);

  // 폴더 위치가 바뀌면 선택 기록 리셋
  useEffect(() => {
    setSelectedIds([]);
    lastSelectedIdRef.current = null;
  }, [currentFolderId, setSelectedIds]);

  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const measureBoard = () => {
      const wrapper = boardContentRef.current;
      if (!wrapper) return;

      setDimensions({
        width: wrapper.clientWidth,
        height: wrapper.clientHeight,
      });
    };

    measureBoard();

    const resizeObserver = new ResizeObserver(measureBoard);
    if (boardContentRef.current) {
      resizeObserver.observe(boardContentRef.current);
    }

    return () => resizeObserver.disconnect();
  }, []);

  const gridColumns = useMemo(() => {
    if (viewMode !== 'grid') return 5;

    const availableWidth = Math.max(320, dimensions.width - 32);
    const columns = Math.floor(
      (availableWidth + GRID_GAP) / (GRID_MIN_CARD_WIDTH + GRID_GAP),
    );

    return Math.max(1, columns);
  }, [dimensions.width, viewMode]);

  // 대용량 데이터 필터/정렬 프로세싱
  const processedItems = useMemo(() => {
    const currentFolder = fileSystem[currentFolderId];
    if (!currentFolder || !currentFolder.childrenIds) return [];

    let items = currentFolder.childrenIds
      .map((id) => fileSystem[id])
      .filter(Boolean);

    if (searchQuery?.trim() !== '') {
      const query = searchQuery.toLowerCase();
      items = items.filter((item) => item.name.toLowerCase().includes(query));
    }

    if (filterType !== 'all') {
      items = items.filter((item) => item.type === filterType);
    }

    items.sort((a, b) => {
      if (a.type === 'folder' && b.type !== 'folder') return -1;
      if (a.type !== 'folder' && b.type === 'folder') return 1;

      let compare = 0;
      if (sortBy === 'name') compare = a.name.localeCompare(b.name);
      else if (sortBy === 'size') compare = a.size - b.size;
      else if (sortBy === 'modifiedAt')
        compare =
          new Date(a.modifiedAt).getTime() - new Date(b.modifiedAt).getTime();

      return sortOrder === 'asc' ? compare : -compare;
    });

    return items;
  }, [fileSystem, currentFolderId, searchQuery, filterType, sortBy, sortOrder]);

  const gridRows = useMemo(() => {
    if (viewMode !== 'grid') return [];
    const rows: (FileNode | null)[][] = [];

    for (let i = 0; i < processedItems.length; i += gridColumns) {
      const chunk: (FileNode | null)[] = processedItems.slice(
        i,
        i + gridColumns,
      );
      while (chunk.length < gridColumns) {
        chunk.push(null);
      }
      rows.push(chunk);
    }
    return rows;
  }, [processedItems, viewMode, gridColumns]);

  const handleItemClick = useCallback(
    (id: string, index: number, e: React.MouseEvent) => {
      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
        lastSelectedIdRef.current = id;
        return;
      }

      if (e.shiftKey && lastSelectedIdRef.current) {
        const pivotIndex = processedItems.findIndex(
          (item) => item.id === lastSelectedIdRef.current,
        );
        if (pivotIndex !== -1) {
          const start = Math.min(pivotIndex, index);
          const end = Math.max(pivotIndex, index);
          const rangeIds = processedItems
            .slice(start, end + 1)
            .map((item) => item.id);
          setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
          return;
        }
      }

      setSelectedIds([id]);
      lastSelectedIdRef.current = id;
    },
    [processedItems, setSelectedIds],
  );

  const handleItemDoubleClick = useCallback(
    (item: FileNode) => {
      if (item.type === 'folder') {
        onSelectFolder(item.id);
      }
    },
    [onSelectFolder],
  );

  const listData = useMemo<BoardRowData>(
    () => ({
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIds,
      onItemClick: handleItemClick,
      onItemDoubleClick: handleItemDoubleClick,
    }),
    [
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIds,
      handleItemClick,
      handleItemDoubleClick,
    ],
  );

  return (
    <div className='board-container'>
      <div className='board-content-wrapper' ref={boardContentRef}>
        <FixedSizeList
          height={Math.max(0, dimensions.height)}
          width={
            viewMode === 'list'
              ? Math.max(dimensions.width, LIST_MIN_SCROLL_WIDTH)
              : Math.max(0, dimensions.width)
          }
          itemCount={
            viewMode === 'list' ? processedItems.length : gridRows.length
          }
          itemSize={viewMode === 'list' ? 40 : 132}
          itemData={listData}
        >
          {BoardRow}
        </FixedSizeList>
      </div>
    </div>
  );
};

export default Board;
