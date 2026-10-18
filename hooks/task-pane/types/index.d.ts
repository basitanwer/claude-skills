export type TaskState = 'todo' | 'doing' | 'done' | 'waiting'
export type Task = { text: string; state: TaskState }
export type TaskGroup = { heading: string; tasks: Task[] }
export type TaskList = { title: string; groups: TaskGroup[]; isMissing: boolean }

declare module 'claude-code' {
  interface PluginState {
    'task-pane': { list: TaskList; file: string; isChosen: boolean }
  }
}
