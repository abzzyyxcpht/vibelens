import type { ParsedProject, SourceFile } from '../types';

export interface ParseRequest {
  type: 'parse';
  jobId: string;
  files: SourceFile[];
}

export interface ParseProgress {
  type: 'progress';
  jobId: string;
  done: number;
  total: number;
}

export interface ParseDone {
  type: 'done';
  jobId: string;
  project: ParsedProject;
}

export interface ParseFailure {
  type: 'error';
  jobId: string;
  message: string;
}

export type ParseWorkerOutbound = ParseProgress | ParseDone | ParseFailure;
