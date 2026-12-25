export type MigrationTab = 'completed' | 'progress' | 'failed';
export function migrationTabFor(status: string): MigrationTab {
  return status === 'ready' ? 'completed' : status === 'error' ? 'failed' : 'progress';
}
export function canRetryMigration(status: string, busy = false) {
  return status === 'blocked' && !busy;
}
