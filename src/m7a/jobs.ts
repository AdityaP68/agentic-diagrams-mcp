// Analysis jobs run inside the worker thread. Pure parsing: text in, plain Graph IR plus summary out.
// Must stay worker-safe: no enums or parameter properties, no value imports of errors.ts / sandbox.ts.
import type { AnalysisResult, AnalyzeContext, InputFile } from './ir.ts';

export type AnalyzerId = 'schema' | 'infra' | 'bpmn' | 'openapi';

export interface AnalysisJob {
  analyzer: AnalyzerId;
  files: InputFile[];
  options: Record<string, unknown>;
  ctx: AnalyzeContext;
}

export async function runJob(job: AnalysisJob): Promise<AnalysisResult> {
  switch (job.analyzer) {
    case 'schema':
      return (await import('../schema/index.ts')).analyzeSchema(job.files, job.options, job.ctx);
    case 'infra':
      return (await import('../infra/index.ts')).analyzeInfra(job.files, job.options, job.ctx);
    case 'bpmn':
      return (await import('../bpmn/index.ts')).analyzeBpmn(job.files, job.options, job.ctx);
    case 'openapi':
      return (await import('../openapi/index.ts')).analyzeOpenapi(job.files, job.options, job.ctx);
    default:
      throw new Error('unknown analyzer');
  }
}
