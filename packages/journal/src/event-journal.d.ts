export interface JournalRecord {
  readonly sequence: number;
  readonly at: string;
  readonly type: string;
  readonly payload: unknown;
  readonly previousHash: string;
  readonly hash: string;
}
export interface EventJournal {
  readonly filePath: string;
  append(type: string, payload: unknown, at?: string): Promise<JournalRecord>;
  close(): Promise<void>;
  snapshot(): readonly JournalRecord[];
  readonly sequence: number;
  readonly headHash: string;
}
export function createEventJournal(workspaceRoot: string, options?: Record<string, unknown>): Promise<EventJournal>;
