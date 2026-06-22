import React, { useMemo, useState, useLayoutEffect, useRef } from 'react';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';
import type { FileSystemMap } from '../types';
import { flattenTree } from '../utils/treeHelper';
import './Sidebar.css';

interface SidebarProps {
  fileSystem: FileSystemMap;
  currentFolderId: string;
  onSelectFolder: (id: string) => void;
}

type VisibleNode = ReturnType<typeof flattenTree>[number];

interface RowData {
  visibleNodes: VisibleNode[];
  currentFolderId: string;
  onSelectFolder: (id: string) => void;
  onToggleExpand: (id: string, e: React.MouseEvent) => void;
}

const getIcon = (type: string, isExpanded: boolean) => {
  if (type === 'folder') return isExpanded ? '📂' : '📁';
  if (type === 'image') return '🖼️';
  if (type === 'video') return '🎬';
  if (type === 'document') return '📄';
  return '📦';
};

/* 
TODO: 
- 드래그앤드롭 폴더/파일 이동
*/
const Row = React.memo(
  ({ index, style, data }: ListChildComponentProps<RowData>) => {
    const { visibleNodes, currentFolderId, onSelectFolder, onToggleExpand } =
      data;
    const node = visibleNodes[index];

    if (!node) return null;

    const isSelected = currentFolderId === node.id;

    return (
      <div
        style={{
          ...style,
          paddingLeft: `${node.depth * 16 + 8}px`,
        }}
        onClick={() => node.type === 'folder' && onSelectFolder(node.id)}
        className={`sidebar-row hover:bg-gray-100 ${isSelected ? 'selected' : 'unselected'}`}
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
  onSelectFolder,
}) => {
  const [expandedIds, setExpandedIds] = useState<string[]>(['root']);
  const listWrapperRef = useRef<HTMLDivElement | null>(null);
  const [listHeight, setListHeight] = useState(0);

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

  const visibleNodes = useMemo(() => {
    return flattenTree('root', fileSystem, expandedIds);
  }, [fileSystem, expandedIds]);

  const handleToggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const itemData = useMemo<RowData>(
    () => ({
      visibleNodes,
      currentFolderId,
      onSelectFolder,
      onToggleExpand: handleToggleExpand,
    }),
    [visibleNodes, currentFolderId, onSelectFolder],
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
