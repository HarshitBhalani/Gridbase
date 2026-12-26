import type { PageContent, PageDetail } from '@gridbase/shared';
import { api } from '@/lib/api';

const PAUSE = 700;
const MAX_STEPS = 100;

interface EditorState {
  content: PageContent;
  /** As the server has it. */
  page: PageDetail;
  /** Whether there are changes that the server does not have yet. */
  saving: boolean;
  error: string | undefined;
  canUndo: boolean;
  canRedo: boolean;
}

/** Holds a page while it is edited, and saves its draft shortly after each change. */
export class PageEditor {
  private state: EditorState;
  private readonly listeners = new Set<() => void>();
  private past: PageContent[] = [];
  private future: PageContent[] = [];
  private lastGroup: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Requests run one after the other, so an older draft never replaces a newer one. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    page: PageDetail,
    private readonly onSaved: (page: PageDetail) => void,
  ) {
    this.state = {
      content: page.draft,
      page,
      saving: false,
      error: undefined,
      canUndo: false,
      canRedo: false,
    };
  }

  readonly getState = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Changes of the same `group` in a row, such as typing a title, are undone together. */
  change(content: PageContent, group?: string) {
    if (JSON.stringify(content) === JSON.stringify(this.state.content)) return;
    if (group === undefined || group !== this.lastGroup) {
      this.past = [...this.past, this.state.content].slice(-MAX_STEPS);
    }
    this.lastGroup = group;
    this.future = [];
    this.show(content);
  }

  undo() {
    const content = this.past.pop();
    if (!content) return;
    this.future.push(this.state.content);
    this.lastGroup = undefined;
    this.show(content);
  }

  redo() {
    const content = this.future.pop();
    if (!content) return;
    this.past.push(this.state.content);
    this.lastGroup = undefined;
    this.show(content);
  }

  /** Saves what is waiting. */
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const { content, saving, page } = this.state;
    if (!saving) return this.queue.then(() => true);
    return this.send(() => api.updatePage(page.id, { draft: content }), content);
  }

  async publish() {
    if (await this.flush()) await this.send(() => api.publishPage(this.state.page.id));
  }

  async unpublish() {
    if (await this.flush()) await this.send(() => api.unpublishPage(this.state.page.id));
  }

  /** Goes back to the published version. This can be undone. */
  async discard() {
    if (!(await this.flush())) return;
    await this.send(async () => {
      const page = await api.discardDraft(this.state.page.id);
      this.past.push(this.state.content);
      this.future = [];
      this.set({ content: page.draft });
      return page;
    });
  }

  private show(content: PageContent) {
    this.set({ content, saving: true });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), PAUSE);
  }

  /** `content` is what gets saved. Whatever changes meanwhile is still waiting afterwards. */
  private send(request: () => Promise<PageDetail>, content?: PageContent): Promise<boolean> {
    const run = async () => {
      try {
        const page = await request();
        const done = content === undefined || content === this.state.content;
        this.set({ page, error: undefined, saving: done ? false : this.state.saving });
        this.onSaved(page);
        return true;
      } catch (error) {
        this.set({ error: (error as Error).message });
        return false;
      }
    };
    const result = this.queue.then(run);
    this.queue = result;
    return result;
  }

  private set(change: Partial<EditorState>) {
    this.state = { ...this.state, ...change };
    this.state.canUndo = this.past.length > 0;
    this.state.canRedo = this.future.length > 0;
    for (const listener of this.listeners) listener();
  }
}
