import React, {
  useMemo,
  useState,
  useLayoutEffect,
  useRef,
  useCallback,
} from 'react';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';
import type { FileSystemMap } from '../types';
import { flattenTree } from '../utils/treeHelper';
import './Sidebar.css';

interface SidebarProps {
  fileSystem: FileSystemMap;
  currentFolderId: string;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  onSelectFolder: (id: string) => void;
  onMoveItems: (itemIds: string[], targetFolderId: string) => void;
}

type VisibleNode = ReturnType<typeof flattenTree>[number];

interface RowData {
  visibleNodes: VisibleNode[];
  currentFolderId: string;
  selectedIdSet: Set<string>;
  draggingIdSet: Set<string>;
  dropTargetId: string | null;
  onItemClick: (
    id: string,
    index: number,
    type: string,
    e: React.MouseEvent<HTMLDivElement>,
  ) => void;
  onToggleExpand: (id: string, e: React.MouseEvent) => void;
  onDragStart: (id: string, e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver: (targetId: string, e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (targetId: string) => void;
  onDrop: (targetId: string, e: React.DragEvent<HTMLDivElement>) => void;
}

const getIcon = (type: string, isExpanded: boolean) => {
  if (type === 'folder') return isExpanded ? '📂' : '📁';
  if (type === 'image') return '🖼️';
  if (type === 'video') return '🎬';
  if (type === 'document') return '📄';
  return '📦';
};

const Row = React.memo(
  ({ index, style, data }: ListChildComponentProps<RowData>) => {
    const {
      visibleNodes,
      currentFolderId,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      onItemClick,
      onToggleExpand,
      onDragStart,
      onDragEnd,
      onDragOver,
      onDragLeave,
      onDrop,
    } = data;
    const node = visibleNodes[index];

    if (!node) return null;

    const isCurrentFolder = currentFolderId === node.id;
    const isSelectedNode = selectedIdSet.has(node.id);
    const isDragSource = draggingIdSet.has(node.id);
    const isDropTarget = node.type === 'folder' && dropTargetId === node.id;

    return (
      <div
        style={{
          ...style,
          paddingLeft: `${node.depth * 16 + 8}px`,
        }}
        draggable={node.id !== 'root'}
        onDragStart={(event) => onDragStart(node.id, event)}
        onDragEnd={onDragEnd}
        onDragOver={
          node.type === 'folder'
            ? (event) => onDragOver(node.id, event)
            : undefined
        }
        onDragLeave={() => node.type === 'folder' && onDragLeave(node.id)}
        onDrop={
          node.type === 'folder' ? (event) => onDrop(node.id, event) : undefined
        }
        onClick={(event) => onItemClick(node.id, index, node.type, event)}
        className={`sidebar-row hover:bg-gray-100 ${isCurrentFolder ? 'current-folder' : 'unselected'} ${isSelectedNode ? 'selection-highlight' : ''} ${isDragSource ? 'drag-source' : ''} ${isDropTarget ? 'drop-target' : ''}`}
      >
        {node.type === 'folder' && node.hasChildren ? (
          <button
            onClick={(e) => onToggleExpand(node.id, e)}
            className={`sidebar-toggle-btn ${node.isExpanded ? 'expanded' : 'collapsed'}`}
          >
            ▶
          </button>
        ) : (
          <span className='sidebar-spacer' />
        )}

        <span className='sidebar-icon'>
          {getIcon(node.type, node.isExpanded)}
        </span>
        <span className='sidebar-node-name'>{node.name}</span>
      </div>
    );
  },
);

Row.displayName = 'SidebarRow';

export const Sidebar: React.FC<SidebarProps> = ({
  fileSystem,
  currentFolderId,
  selectedIds,
  setSelectedIds,
  onSelectFolder,
  onMoveItems,
}) => {
  //열려있는 폴더들의 id목록
  const [expandedIds, setExpandedIds] = useState<string[]>(['root']);
  //사이드바 리스트 감싸는 박스의 DOM엘리먼트 실측용 레퍼런스
  const listWrapperRef = useRef<HTMLDivElement | null>(null);
  //가상 스크롤 뷰포트에 지정해 줄 사이드바의 실시간 높이 상태
  const [listHeight, setListHeight] = useState(0);
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const lastSelectedIdRef = useRef<string | null>(null);

  //브라우저 창 크기가 바뀌거나 레이아웃이 변할 때, 사이드바 목록 영역의 실제 높이를 감지
  //listHeight를 실시간 갱신합니다. 가상 스크롤 박스가 찌그러지지 않고 꽉 차게 만드는 기법
  useLayoutEffect(() => {
    const measureHeight = () => {
      const nextHeight = listWrapperRef.current?.clientHeight ?? 0;
      setListHeight(nextHeight);
    };

    measureHeight();

    const resizeObserver = new ResizeObserver(measureHeight);
    if (listWrapperRef.current) {
      resizeObserver.observe(listWrapperRef.current);
    }

    return () => resizeObserver.disconnect();
  }, []);

  /* 
  트리 평탄화.
  대규모 계층 구조(Tree) 데이터는 가상 사크롤을 바로 적용할 수 없음
  flattenTree 함수를 통해 트리 구조를 깊이 우선 탐색(DFS)으로 순회하며, 펼쳐진 폴더만 하위 노드를 포함하도록 평탄화하여 1차원 배열로 변환
  이 배열을 기반으로 react-window의 FixedSizeList에 전달하여 가상 스크롤링을 구현
  펼쳐진 폴더만 하위 노드를 포함하도록 필터링하여 렌더링 성능 최적화
  */
  const visibleNodes = useMemo(() => {
    return flattenTree('root', fileSystem, expandedIds);
  }, [fileSystem, expandedIds]);

  const handleToggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleItemClick = useCallback(
    (
      id: string,
      index: number,
      type: string,
      e: React.MouseEvent<HTMLDivElement>,
    ) => {
      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
        lastSelectedIdRef.current = id;
        return;
      }

      if (e.shiftKey && lastSelectedIdRef.current) {
        const pivotIndex = visibleNodes.findIndex(
          (node) => node.id === lastSelectedIdRef.current,
        );

        if (pivotIndex !== -1) {
          const start = Math.min(pivotIndex, index);
          const end = Math.max(pivotIndex, index);
          const rangeIds = visibleNodes
            .slice(start, end + 1)
            .map((node) => node.id);
          setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
          return;
        }
      }

      setSelectedIds([id]);
      lastSelectedIdRef.current = id;

      if (type === 'folder') {
        onSelectFolder(id);
      }
    },
    [onSelectFolder, setSelectedIds, visibleNodes],
  );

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
      const dragIds =
        selectedIds.length > 0 && selectedIds.includes(id) ? selectedIds : [id];

      setDraggingIds(dragIds);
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

      const dragIds = parseDraggedIds(event);
      setDropTargetId(null);
      setDraggingIds([]);
      dropTargetRef.current = null;

      if (dragIds.length === 0) {
        return;
      }

      onMoveItems(dragIds, targetId);
    },
    [onMoveItems, parseDraggedIds],
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const draggingIdSet = useMemo(() => new Set(draggingIds), [draggingIds]);

  const itemData = useMemo<RowData>(
    () => ({
      visibleNodes,
      currentFolderId,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      onItemClick: handleItemClick,
      onToggleExpand: handleToggleExpand,
      onDragStart: handleDragStart,
      onDragEnd: handleDragEnd,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    }),
    [
      visibleNodes,
      currentFolderId,
      selectedIdSet,
      draggingIdSet,
      dropTargetId,
      handleItemClick,
      handleDragStart,
      handleDragEnd,
      handleDragOver,
      handleDragLeave,
      handleDrop,
    ],
  );

  return (
    <div className='sidebar-container'>
      <div className='sidebar-header'>
        📁 파일 탐색기 ({visibleNodes.length}개 표시 중)
      </div>

      <div className='sidebar-list-wrapper' ref={listWrapperRef}>
        <FixedSizeList
          height={listHeight}
          width={299}
          itemCount={visibleNodes.length}
          overscanCount={4}
          itemSize={32}
          itemData={itemData}
        >
          {Row}
        </FixedSizeList>
      </div>
    </div>
  );
};

export default Sidebar;
