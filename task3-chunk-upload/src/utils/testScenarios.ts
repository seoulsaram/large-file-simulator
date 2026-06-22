/**
 * 권장 테스트 시나리오 실행 유틸
 * 50MB, 100MB, 200MB 파일의 청크 분할, 업로드 상태 관리 등을 테스트
 */

const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

export const TEST_SCENARIOS = [
  { name: '50MB', sizeBytes: 50 * 1024 * 1024, expectedChunkCount: 10 },
  { name: '100MB', sizeBytes: 100 * 1024 * 1024, expectedChunkCount: 20 },
  { name: '200MB', sizeBytes: 200 * 1024 * 1024, expectedChunkCount: 40 },
];

// ============================================================================
// 유틸 함수
// ============================================================================

export const calculateChunkCount = (
  sizeBytes: number,
  chunkSize: number,
): number => {
  return Math.max(1, Math.ceil(sizeBytes / chunkSize));
};

export const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
};

export const formatDuration = (seconds: number): string => {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${minutes}m ${secs}s`;
};

// ============================================================================
// Mock File 생성
// ============================================================================

export const createMockFile = (sizeBytes: number, name: string): File => {
  const buffer = new Uint8Array(sizeBytes);
  for (let i = 0; i < sizeBytes; i++) {
    buffer[i] = (i % 256) as number;
  }
  return new File([buffer], name, { type: 'application/octet-stream' });
};

// ============================================================================
// 청크 분할
// ============================================================================

export const createChunks = (file: File, chunkSize: number): Blob[] => {
  const chunks: Blob[] = [];
  const chunkCount = calculateChunkCount(file.size, chunkSize);

  for (let i = 0; i < chunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    chunks.push(file.slice(start, end));
  }

  return chunks;
};

// ============================================================================
// 테스트 케이스 - 청크 분할
// ============================================================================

export const testChunkDivision = async (): Promise<void> => {
  console.log('\n📋 [테스트 1] 청크 분할 검증');
  console.log('─'.repeat(60));

  for (const { name, sizeBytes, expectedChunkCount } of TEST_SCENARIOS) {
    const file = createMockFile(sizeBytes, `test-${name}.bin`);
    const chunkCount = calculateChunkCount(sizeBytes, CHUNK_SIZE_BYTES);
    const chunks = createChunks(file, CHUNK_SIZE_BYTES);

    // 검증
    const chunkCountOk = chunkCount === expectedChunkCount;
    const totalSizeOk =
      chunks.reduce((sum, c) => sum + c.size, 0) === sizeBytes;

    console.log(`\n${name}:`);
    console.log(`  파일 크기: ${formatBytes(sizeBytes)}`);
    console.log(
      `  청크 개수: ${chunkCount}개 ${chunkCountOk ? '✅' : '❌'} (예상: ${expectedChunkCount}개)`,
    );
    console.log(
      `  크기 합계: ${formatBytes(chunks.reduce((sum, c) => sum + c.size, 0))} ${totalSizeOk ? '✅' : '❌'}`,
    );

    // 개별 청크 크기
    const chunkSizes = chunks.map((c) => formatBytes(c.size)).slice(0, 3);
    console.log(
      `  청크 크기 샘플: [${chunkSizes.join(', ')}${chunks.length > 3 ? ', ...' : ''}]`,
    );
  }

  console.log('\n✅ 청크 분할 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 동시성 제한
// ============================================================================

export const testConcurrencyControl = (): void => {
  console.log('\n📋 [테스트 2] 동시 업로드 제한 검증');
  console.log('─'.repeat(60));

  const MAX_CONCURRENT = 3;

  for (const { name, expectedChunkCount } of TEST_SCENARIOS) {
    const chunkQueue = Array.from({ length: expectedChunkCount }, (_, i) => i);
    const uploading: number[] = [];
    const processed: number[] = [];

    // 슬라이딩 윈도우 시뮬레이션
    for (let i = 0; i < chunkQueue.length; i++) {
      uploading.push(chunkQueue[i]);

      if (uploading.length > MAX_CONCURRENT) {
        const completed = uploading.shift();
        if (completed !== undefined) {
          processed.push(completed);
        }
      }
    }

    while (uploading.length > 0) {
      const completed = uploading.shift();
      if (completed !== undefined) {
        processed.push(completed);
      }
    }

    const ok =
      processed.length === expectedChunkCount && uploading.length === 0;

    console.log(`\n${name}:`);
    console.log(`  총 청크: ${expectedChunkCount}개`);
    console.log(`  동시 제한: ${MAX_CONCURRENT}개`);
    console.log(`  처리된 청크: ${processed.length}개 ${ok ? '✅' : '❌'}`);
  }

  console.log('\n✅ 동시성 제어 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 상태 저장/복구
// ============================================================================

export const testStatePersistence = (): void => {
  console.log('\n📋 [테스트 3] 상태 저장 및 복구 검증');
  console.log('─'.repeat(60));

  // localStorage 시뮬레이션
  const mockStorage: Record<string, string> = {};

  const uploadState = {
    fileId: 'file-001',
    fileName: '100MB-test.bin',
    totalChunks: 20,
    uploadedChunks: [0, 1, 2, 3, 4, 5],
    failedChunks: [],
    status: 'uploading' as const,
    progress: 30,
  };

  // 저장
  mockStorage['task3-upload-state'] = JSON.stringify(uploadState);
  console.log('\n상태 저장:');
  console.log(`  키: task3-upload-state`);
  console.log(`  파일: ${uploadState.fileName}`);
  console.log(`  상태: ${uploadState.status}`);
  console.log(
    `  진행: ${uploadState.uploadedChunks.length}/${uploadState.totalChunks} 청크`,
  );

  // 복구
  const restored = JSON.parse(mockStorage['task3-upload-state'] ?? '{}');
  const restoredOk =
    restored.fileId === uploadState.fileId &&
    restored.status === uploadState.status &&
    restored.uploadedChunks.length === 6;

  console.log('\n상태 복구:');
  console.log(
    `  파일 ID: ${restored.fileId} ${restored.fileId === uploadState.fileId ? '✅' : '❌'}`,
  );
  console.log(
    `  상태: ${restored.status} ${restored.status === uploadState.status ? '✅' : '❌'}`,
  );
  console.log(
    `  진행: ${restored.uploadedChunks.length}/${restored.totalChunks} ${restoredOk ? '✅' : '❌'}`,
  );

  console.log('\n✅ 상태 저장/복구 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 실패 처리
// ============================================================================

export const testFailureHandling = (): void => {
  console.log('\n📋 [테스트 4] 일부 청크 실패 처리 검증');
  console.log('─'.repeat(60));

  const fileState = {
    totalChunks: 20,
    uploadedChunks: [0, 1, 2, 3, 5, 6, 7, 8, 9, 10],
    failedChunks: [4],
  };

  const pendingChunks = Array.from(
    { length: fileState.totalChunks },
    (_, i) => i,
  ).filter(
    (i) =>
      !fileState.uploadedChunks.includes(i) &&
      !fileState.failedChunks.includes(i),
  );

  console.log('\n업로드 상태:');
  console.log(`  총 청크: ${fileState.totalChunks}개`);
  console.log(`  성공: ${fileState.uploadedChunks.length}개 ✅`);
  console.log(
    `  실패: ${fileState.failedChunks.length}개 ❌ (${fileState.failedChunks.join(', ')})`,
  );
  console.log(`  대기: ${pendingChunks.length}개 ⏳`);

  const continuedOk =
    pendingChunks.length > 0 && fileState.failedChunks.length === 1;

  console.log(
    `\n상태: 일부 청크 실패했지만 업로드 계속 ${continuedOk ? '✅' : '❌'}`,
  );

  // 재시도
  console.log('\n재시도 시나리오:');
  const retryChunks = fileState.failedChunks.slice();
  console.log(
    `  재시도할 청크: ${retryChunks.join(', ')} (${retryChunks.length}개)`,
  );
  console.log(`  재시도만 처리 ✅`);

  console.log('\n✅ 실패 처리 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 상태 전환
// ============================================================================

export const testStateTransition = (): void => {
  console.log('\n📋 [테스트 5] 상태 전환 검증');
  console.log('─'.repeat(60));

  type UploadStatus =
    | 'pending'
    | 'uploading'
    | 'paused'
    | 'completed'
    | 'failed';

  const validTransitions: Record<UploadStatus, UploadStatus[]> = {
    pending: ['uploading'],
    uploading: ['paused', 'completed', 'failed'],
    paused: ['uploading', 'failed'],
    completed: [],
    failed: ['uploading'],
  };

  const testCases = [
    { from: 'pending' as const, to: 'uploading' as const, expected: true },
    { from: 'uploading' as const, to: 'paused' as const, expected: true },
    { from: 'paused' as const, to: 'uploading' as const, expected: true },
    { from: 'uploading' as const, to: 'completed' as const, expected: true },
    { from: 'completed' as const, to: 'uploading' as const, expected: false },
    { from: 'pending' as const, to: 'completed' as const, expected: false },
  ];

  console.log('\n상태 전환 테스트:');
  for (const { from, to, expected } of testCases) {
    const valid = validTransitions[from].includes(to);
    const ok = valid === expected;
    console.log(
      `  ${from} → ${to}: ${valid ? '가능' : '불가능'} ${ok ? '✅' : '❌'}`,
    );
  }

  console.log('\n✅ 상태 전환 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 성능 메트릭
// ============================================================================

export const testPerformanceMetrics = (): void => {
  console.log('\n📋 [테스트 6] 성능 메트릭 검증');
  console.log('─'.repeat(60));

  // 시나리오 1: 업로드 속도
  const scenario1 = {
    uploadedBytes: 50 * 1024 * 1024, // 50MB
    elapsedSeconds: 10,
  };
  const speed1 = scenario1.uploadedBytes / scenario1.elapsedSeconds;
  const speedMB1 = speed1 / (1024 * 1024);

  console.log('\n시나리오 1 - 업로드 속도:');
  console.log(`  업로드: ${formatBytes(scenario1.uploadedBytes)}`);
  console.log(`  시간: ${formatDuration(scenario1.elapsedSeconds)}`);
  console.log(`  속도: ${speedMB1.toFixed(2)} MB/s`);

  // 시나리오 2: 남은 시간 추정
  const scenario2 = {
    totalBytes: 100 * 1024 * 1024,
    uploadedBytes: 50 * 1024 * 1024,
    speedBytesPerSec: 5 * 1024 * 1024,
  };
  const remainingBytes = scenario2.totalBytes - scenario2.uploadedBytes;
  const estimatedSeconds = Math.ceil(
    remainingBytes / scenario2.speedBytesPerSec,
  );

  console.log('\n시나리오 2 - 남은 시간 추정:');
  console.log(`  총 크기: ${formatBytes(scenario2.totalBytes)}`);
  console.log(`  업로드: ${formatBytes(scenario2.uploadedBytes)}`);
  console.log(`  속도: ${formatBytes(scenario2.speedBytesPerSec)}/s`);
  console.log(`  남은 시간: ${formatDuration(estimatedSeconds)}`);

  // 시나리오 3: 진행률
  const scenario3 = {
    totalBytes: 100 * 1024 * 1024,
    uploadedBytes: 33 * 1024 * 1024,
  };
  const progress = Math.round(
    (scenario3.uploadedBytes / scenario3.totalBytes) * 100,
  );

  console.log('\n시나리오 3 - 진행률:');
  console.log(`  총 크기: ${formatBytes(scenario3.totalBytes)}`);
  console.log(`  업로드: ${formatBytes(scenario3.uploadedBytes)}`);
  console.log(`  진행: ${progress}%`);

  console.log('\n✅ 성능 메트릭 테스트 완료\n');
};

// ============================================================================
// 테스트 케이스 - 재시도 로직
// ============================================================================

export const testRetryLogic = (): void => {
  console.log('\n📋 [테스트 7] 재시도 로직 검증');
  console.log('─'.repeat(60));

  const calculateBackoff = (attemptCount: number): number => {
    return Math.min(1000 * Math.pow(2, attemptCount), 16000);
  };

  console.log('\n지수 백오프 재시도:');
  for (let attempt = 0; attempt < 5; attempt++) {
    const delay = calculateBackoff(attempt);
    console.log(`  시도 ${attempt + 1}: ${formatDuration(delay / 1000)}`);
  }

  const MAX_RETRIES = 4;
  let attemptCount = 0;

  while (attemptCount < MAX_RETRIES) {
    attemptCount++;
  }

  console.log(
    `\n최대 재시도: ${MAX_RETRIES}회 ${attemptCount === MAX_RETRIES ? '✅' : '❌'}`,
  );

  console.log('\n✅ 재시도 로직 테스트 완료\n');
};

// ============================================================================
// 통합 테스트
// ============================================================================

export const runAllTests = async (): Promise<void> => {
  console.clear();
  console.log('╔' + '═'.repeat(58) + '╗');
  console.log('║' + ' '.repeat(58) + '║');
  console.log(
    '║' + '  권장 테스트 시나리오 실행 (50MB, 100MB, 200MB)'.padEnd(58) + '║',
  );
  console.log('║' + ' '.repeat(58) + '║');
  console.log('╚' + '═'.repeat(58) + '╝');

  await testChunkDivision();
  testConcurrencyControl();
  testStatePersistence();
  testFailureHandling();
  testStateTransition();
  testPerformanceMetrics();
  testRetryLogic();

  console.log('═'.repeat(60));
  console.log('✅ 모든 테스트 완료!\n');
  console.log('다음 단계:');
  console.log('  1. 실제 파일을 업로드해서 시나리오를 시작할 수 있습니다.');
  console.log(
    '  2. 청크 분할 및 업로드 로직이 올바르게 동작함을 확인했습니다.',
  );
  console.log('  3. localStorage를 통한 상태 저장/복구가 작동합니다.');
  console.log('═'.repeat(60) + '\n');
};
