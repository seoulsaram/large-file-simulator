import React, {
  useState,
  useMemo,
  useEffect,
  useDeferredValue,
  useLayoutEffect,
  useRef,
  useCallback,
} from 'react';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';
import type { FileSystemMap, FileNode, NodeType } from '../types';
import './Board.css';

// 외부에 노출할 뷰 및 정렬 타입 정의
export type ViewMode = 'list' | 'grid';
export type SortField = 'name' | 'size' | 'modifiedAt';
export type SortOrder = 'asc' | 'desc';

interface BoardProps {
  fileSystem: FileSystemMap;
  currentFolderId: string;
  onSelectFolder: (id: string) => void;
  onMoveItems: (itemIds: string[], targetFolderId: string) => void;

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
  selectedIdSet: Set<string>;
  draggingIdSet: Set<string>;
  dropTargetId: string | null;
  onItemClick: (id: string, index: number, e: React.MouseEvent) => void;
  onItemDoubleClick: (item: FileNode) => void;
  onDragStart: (id: string, e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver: (targetId: string, e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (targetId: string) => void;
  onDrop: (targetId: string, e: React.DragEvent<HTMLDivElement>) => void;
}

/* 
개별 행 렌더러(BoardRow)
FixedSizeList를 통해 전달될 메타 정보 객체(itemData)의 구조 명시
props가 안바뀌면 제랜더링 방지.
*/
const BoardRow = React.memo(
  /* 
  index: 가상 스크롤이 지시한 현재 행 번호
  style: react-window가 계산한 현재 행의 위치 및 크기 정보
  */
  ({ index, style, data }: ListChildComponentProps<BoardRowData>) => {
    const {
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      onItemClick,
      onItemDoubleClick,
      onDragStart,
      onDragEnd,
      onDragOver,
      onDragLeave,
      onDrop,
    } = data;

    if (viewMode === 'list') {
      const item = processedItems[index];
      if (!item) return null;
      const isSelected = selectedIdSet.has(item.id);
      //드래그중인지
      const isDragSource = draggingIdSet.has(item.id);
      //폴더인데 그 위로 마우스가 올라왔는지
      const isDropTarget = item.type === 'folder' && dropTargetId === item.id;

      return (
        <div
          style={style}
          //루트 드래깅 방지
          draggable={item.id !== 'root'}
          onDragStart={(event) => onDragStart(item.id, event)}
          onDragEnd={onDragEnd}
          //폴더 타입 노드일 때만 드래그 오버/리브/드롭 이벤트 핸들러를 열어줌
          onDragOver={
            item.type === 'folder'
              ? (event) => onDragOver(item.id, event)
              : undefined
          }
          onDragLeave={() => item.type === 'folder' && onDragLeave(item.id)}
          onDrop={
            item.type === 'folder'
              ? (event) => onDrop(item.id, event)
              : undefined
          }
          className={`list-row-container board-item-clickable hover:bg-gray-50 ${isSelected ? 'selected' : ''} ${isDragSource ? 'drag-source' : ''} ${isDropTarget ? 'drop-target' : ''}`}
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
            const isSelected = selectedIdSet.has(item.id);
            const isDragSource = draggingIdSet.has(item.id);
            const isDropTarget =
              item.type === 'folder' && dropTargetId === item.id;

            return (
              <div
                key={item.id}
                draggable={item.id !== 'root'}
                onDragStart={(event) => onDragStart(item.id, event)}
                onDragEnd={onDragEnd}
                onDragOver={
                  item.type === 'folder'
                    ? (event) => onDragOver(item.id, event)
                    : undefined
                }
                onDragLeave={() =>
                  item.type === 'folder' && onDragLeave(item.id)
                }
                onDrop={
                  item.type === 'folder'
                    ? (event) => onDrop(item.id, event)
                    : undefined
                }
                className={`grid-card board-item-clickable ${isSelected ? 'selected' : ''} ${isDragSource ? 'drag-source' : ''} ${isDropTarget ? 'drop-target' : ''}`}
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
  onMoveItems,
  viewMode,
  searchQuery,
  filterType,
  sortBy,
  sortOrder,
  selectedIds,
  setSelectedIds,
}) => {
  // Shift 키 다중 선택 시 '어디서부터 어디까지' 잡아야 하는지 시작점 id 저장
  const lastSelectedIdRef = useRef<string | null>(null);
  //컴포넌트 내부의 메인 콘텐츠 돔 엘리먼트를 추적하기 위함. 크기 실측에 사용
  const boardContentRef = useRef<HTMLDivElement | null>(null);
  //마우스가 가리키고 있는 현재 드롭 타겟 폴더 id기록
  const dropTargetRef = useRef<string | null>(null);
  //현재 마우스로 드래그 중인 노드 id들의 목록
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  //드롭 가능한 타겟 폴더 위에 도달했을 때 불빛 켜주기 위한 상태
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  /* 
  debounce처럼 동작하는 useDeferredValue 훅을 사용하여,
  검색어 입력이 빠르게 바뀌더라도, 실제 필터링 로직은 약간의 지연을 두고 실행되도록 함.
  이렇게 하면 대용량 데이터에서 불필요한 렌더링을 줄일 수 있음.
  1. 사용자가 검색어를 입력하면 searchQuery 상태가 즉시 업데이트됨.
  2. useDeferredValue는 searchQuery의 "지연된" 버전을 반환함.
  3. 이 지연된 값이 바뀔 때만 필터링 로직이 실행되므로, 
     사용자가 빠르게 타이핑할 때마다 필터링이 반복적으로 실행되는 것을 방지함.
  */
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // 유저가 다른 폴더로 더블클릭해 들어가거나 브래드크럼을 눌러 이동하면
  //이전 폴더에서 선택했던 체크박스 기록을 깨끗하게 비움
  useEffect(() => {
    setSelectedIds([]);
    lastSelectedIdRef.current = null;
  }, [currentFolderId, setSelectedIds]);

  //화면 크기 측정 및 반응형 대응
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  /* 레이아웃이 화면에 그려지기 직전(useLayoutEffect) 게시판 박스의 너비와 높이를
  픽셀 단위로 측정. ResizeObserver를 사용해 창 크기가 늘거나 줄때마다 dimensions상태를 즉각 동기화

  useEffect: 브라우저가 화면에 변경된 내용을 그림. 화면이 다 그려진 후에 useEffect내부 코드가 실행됨
  useLayoutEffect: 브라우저가 화면에 변경된 내용을 그리기 전에 useLayoutEffect 내부 코드가 실행됨.
  useLayoutEffect내부의 작업(DOM계산, State업데이트 등)이 모두 끝날 때까지 브라우저는 화면그리기를 멈추고 기다림
  화면이 그려지기 전에 모든 계산과 변경이 완료되므로 유저는 깜빡임 없이 화면을 보게 됨
  컴포넌트가 첫 렌더링 될 때 DOM요소 크기, 위치, 스크롤 레이아웃을 측정하고 이를 기반으로
  화면을 다시 조정해야 할 때 사용
  */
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

  /* 
  필터 적용 밑 브래드크럼 나브 업데이트
  useMemo를 통해 불필요한 가공연산 방지
  */
  const processedItems = useMemo(() => {
    const currentFolder = fileSystem[currentFolderId];
    if (!currentFolder || !currentFolder.childrenIds) return [];

    //맵에서 현재 폴더의 직속 자식 객체들을 배열 형태로 먼저 펼침
    let items = currentFolder.childrenIds
      .map((id) => fileSystem[id])
      .filter(Boolean);

    //검색어 필터
    if (deferredSearchQuery?.trim() !== '') {
      const query = deferredSearchQuery.toLowerCase();
      items = items.filter((item) => item.name.toLowerCase().includes(query));
    }

    //타입 필터
    if (filterType !== 'all') {
      items = items.filter((item) => item.type === filterType);
    }

    /* 
    정렬 필터
    폴더가 파일보다 우선하여 상단에 정렬되도록 강제 구조 우선처리.
    그 내부에서 정렬 옵션(name, size, modifiedAt)과 차순(asc, desc)조합에 맞게 원본 정렬
    */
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
  }, [
    fileSystem,
    currentFolderId,
    deferredSearchQuery,
    filterType,
    sortBy,
    sortOrder,
  ]);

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

  /* 
  다중선택 컨트롤
  */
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

      //일반적인 클릭일 경우 기존 모든 선택을 버리고 현재 클릭한 아이템만 선택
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

  /* 
  드롭 데이터 복원
  유저가 마우스를 놓았을 때(drop) 드래그 중이던 아이템들의 ID를 복원하기 위한 함수
  1. event.dataTransfer.getData('application/x-kaste-item-ids')를 통해
     드래그 시작 시 설정한 커스텀 데이터 형식으로부터 아이템 ID 배열을 가져옴
  2. JSON.parse로 문자열을 배열로 변환하고, 유효한 문자열 ID만 필터링
  3. 만약 커스텀 데이터가 없으면, 'text/plain' 형식으로 전달된 단일 ID를 가져와 배열로 반환
  4. 둘 다 없으면 현재 상태의 draggingIds를 반환
  5. 이렇게 하면 드래그 중인 아이템들의 ID를 안정적으로 복원할 수 있음
  */
  const parseDraggedIds = useCallback(
    (event: React.DragEvent<HTMLDivElement>): string[] => {
      const raw = event.dataTransfer.getData('application/x-kaste-item-ids');

      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.filter((id): id is string => typeof id === 'string');
          }
        } catch {
          // ignore parse error and fallback below
        }
      }

      const singleId = event.dataTransfer.getData('text/plain');
      if (singleId) {
        return [singleId];
      }

      return draggingIds;
    },
    [draggingIds],
  );

  const handleDragStart = useCallback(
    (id: string, event: React.DragEvent<HTMLDivElement>) => {
      //현재 드래그 시작한 아이템(id)이 이미 사용자가 선택해 둔 여러 개의 아이템(selectedIds)에
      //포함되어 있는지 확인. 만약 포함되어 있다면 여러 개를 동시에 옮기는 것이므로 selectedIds전체를
      //드래그 대상으로 삼고 아니면 단일 아ㅣㅇ탬만 ㅇ롬기는것이므로 드래그한 [id]만 대상으로 삼음
      const dragIds =
        selectedIds.length > 0 && selectedIds.includes(id) ? selectedIds : [id];

      setDraggingIds(dragIds);
      //이 드래그 조작이 어떤 종류의 효과를 허용할 것인지 브라우저에 명시하는 것
      //move로 설정하면 이건 copy, link되는게 아니라 이동할거야 라고 알려줌
      //효과로는 마우스 커서 모양이 이동 시 의 모양이 되고 그 외 네이티브 동작
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(
        'application/x-kaste-item-ids',
        JSON.stringify(dragIds),
      );
      event.dataTransfer.setData('text/plain', id);
    },
    [selectedIds],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingIds([]);
    setDropTargetId(null);
    dropTargetRef.current = null;
  }, []);

  const handleDragOver = useCallback(
    (targetId: string, event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';

      if (dropTargetRef.current !== targetId) {
        dropTargetRef.current = targetId;
        setDropTargetId(targetId);
      }
    },
    [],
  );

  const handleDragLeave = useCallback((targetId: string) => {
    if (dropTargetRef.current === targetId) {
      dropTargetRef.current = null;
      setDropTargetId(null);
    }
  }, []);

  const handleDrop = useCallback(
    (targetId: string, event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();

      const dragIds = parseDraggedIds(event);
      setDraggingIds([]);
      setDropTargetId(null);
      dropTargetRef.current = null;

      if (dragIds.length === 0) {
        return;
      }

      onMoveItems(dragIds, targetId);
    },
    [onMoveItems, parseDraggedIds],
  );

  /* 
  만약 특정 하위 폴더 노드 이외의
  그냥 하얀 게시판 바탕 화면 빈 곳에 떨궜을 때 실행되는 핸들러.
  이 경우 '현재 유저가 들어가 있는 상위 폴더 위치(currentFolderId)로 아이템을 이동시키는걸로 판단
  상향 이동 처리함
  */
  const handleBoardDropToCurrentFolder = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const dragIds = parseDraggedIds(event);
      setDraggingIds([]);
      setDropTargetId(null);
      dropTargetRef.current = null;

      if (dragIds.length === 0) {
        return;
      }

      onMoveItems(dragIds, currentFolderId);
    },
    [currentFolderId, onMoveItems, parseDraggedIds],
  );

  //빈 바탕화면 영역 자체도 마우스 드롭을 허용하는 유효 드롭 구역임을 명시
  const handleBoardDragOver = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    },
    [],
  );

  /* 가상 스크롤 개별 아이템 행이 하위에서 빠른 속도로 스크롤될 때 성능 최적화를 위해 선택된 아이템과 드래그 중인 아이템을 Set으로 관리 */
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const draggingIdSet = useMemo(() => new Set(draggingIds), [draggingIds]);

  const listData = useMemo<BoardRowData>(
    () => ({
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      onItemClick: handleItemClick,
      onItemDoubleClick: handleItemDoubleClick,
      onDragStart: handleDragStart,
      onDragEnd: handleDragEnd,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    }),
    [
      viewMode,
      processedItems,
      gridRows,
      gridColumns,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      handleItemClick,
      handleItemDoubleClick,
      handleDragStart,
      handleDragEnd,
      handleDragOver,
      handleDragLeave,
      handleDrop,
    ],
  );

  return (
    <div className='board-container'>
      <div
        className='board-content-wrapper'
        ref={boardContentRef}
        onDragOver={handleBoardDragOver}
        onDrop={handleBoardDropToCurrentFolder}
      >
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
          overscanCount={4}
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
