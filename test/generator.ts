import { TOOL_NAME, TOOL_REPOSITORY, type GeneratorInfo, type RunInfo } from '../src/metadata.js';

/** Fixed generator info, so sheet metadata does not depend on the machine running the tests. */
export const generator: GeneratorInfo = {
  tool: { name: TOOL_NAME, version: 'test', repository: TOOL_REPOSITORY, revision: null },
  assets: { repository: null, ref: null },
};

/** Run info for calling metadata builders directly. */
export const runInfo: RunInfo = { generator, now: new Date('2026-01-01T12:00:00Z') };
