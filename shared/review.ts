export const limits = {
  fileBytes: 64 * 1024,
  workspaceBytes: 512 * 1024,
  files: 40,
  archiveBytes: 2 * 1024 * 1024,
  archiveEntries: 1_000,
  archiveExpandedBytes: 12 * 1024 * 1024,
  jsonBytes: 3 * 1024 * 1024,
} as const;

export const severities = ['low', 'medium', 'high'] as const;
export const categories = ['bug', 'security', 'style', 'performance'] as const;
export interface SourceFile {
  path: string;
  content: string;
}
export interface ReviewOptions {
  autoFix: boolean;
  deepDebug: boolean;
  saveHistory: boolean;
}
export interface SourceRange {
  startLine: number;
  endLine: number;
}
export type ReviewMode = 'analyze' | 'debug';
export type Severity = (typeof severities)[number];
export type Category = (typeof categories)[number];
export interface User {
  id: number;
  name: string;
  email: string;
}

export interface CodeIssue {
  id: string;
  rule?: string;
  path: string;
  line: number;
  endLine: number;
  type: Category;
  severity: Severity;
  message: string;
  evidence: string;
  suggestion: string;
  source: 'static' | 'ai';
  verification: 'rule-matched' | 'unverified';
  relatedPaths?: string[];
  patch?: { startLine: number; endLine: number; replacement: string };
  refactoredCode?: string;
}

export interface ReviewResult {
  summary: string;
  issues: CodeIssue[];
  overallScore: number;
  analysis: { files: number; parsed: number; edges: number; contextFiles: number };
  ai: { status: 'complete' | 'unavailable' | 'disabled'; tokens?: number };
  historyId?: number;
  historyWarning?: string;
}

export interface RepositoryImport {
  name: string;
  ref?: string;
  files: (SourceFile & { language: string; changed?: boolean; diff?: string })[];
  skipped: number;
  pullRequest?: { number: number; title: string; changedFiles: number };
}

export interface HistoryEntry {
  id: number;
  createdAt: string;
  mode: ReviewMode;
  summary: string;
  count: number;
}
