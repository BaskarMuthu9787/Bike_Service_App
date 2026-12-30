import type { ChatMessage } from "../types";

/** Keep in sync with PAGE_SIZE in backend/apps/chat/views.py */
export const CHAT_PAGE_SIZE = 200;

export function mergeMessages(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map([...a, ...b].map((m) => [m.id, m]));
  return [...byId.values()].sort((x, y) => x.id - y.id);
}
