import React, { useMemo } from 'react';
import type { FileSystemMap, FileNode } from '../types';
import './BreadCrumbNav.css';

interface BreadCrumbNavProps {
  fileSystem: FileSystemMap;
  currentFolderId: string;
  onSelectFolder: (id: string) => void;
}

export const BreadCrumbNav: React.FC<BreadCrumbNavProps> = ({
  fileSystem,
  currentFolderId,
  onSelectFolder,
}) => {
  /* 
  현재 폴더 ID를 기준으로 최상위 루트까지 역추적하여 경로 배열 생성
  fileSystem이나 currentFolderId가 바뀔 때만 경로를 새롭게 계산하도록 useMemo로 감싸 최적화
   */
  const pathNodes = useMemo<FileNode[]>(() => {
    const path: FileNode[] = [];
    let currentId: string | null = currentFolderId;

    // 무한 루프 방지 및 안전한 역추적을 위한 가드 문 도입
    while (currentId) {
      const currentNode: FileNode | undefined = fileSystem[currentId];
      if (!currentNode) break;

      path.push(currentNode);
      currentId = currentNode.parentId; // 부모 ID로 거슬러 올라감
    }

    // 역순(현재->루트)으로 담겼으므로 올바른 네비게이션 순서(루트->현재)로 뒤집기
    return path.reverse();
  }, [fileSystem, currentFolderId]);

  return (
    <nav className='breadcrumb-container' aria-label='Breadcrumb'>
      {pathNodes.map((node, index) => {
        const isLast = index === pathNodes.length - 1;

        return (
          <React.Fragment key={node.id}>
            {/* 경로 구분자 (첫 번째 아이템 앞에는 표시 안 함) */}
            {index > 0 && <span className='breadcrumb-separator'>❯</span>}

            <div
              className={`breadcrumb-item ${isLast ? 'current' : 'clickable'}`}
              onClick={() => !isLast && onSelectFolder(node.id)}
              title={node.name}
            >
              <span style={{ marginRight: '4px' }}>
                {index === 0 ? '🏠' : '📁'}
              </span>
              {node.name}
            </div>
          </React.Fragment>
        );
      })}
    </nav>
  );
};

export default BreadCrumbNav;
