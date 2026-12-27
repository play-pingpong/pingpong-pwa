// WebSocket connections of the open tabs. They are kept here, so they go on while another tab is shown.

export interface SocketEntry { id: number; kind: 'sent' | 'received' | 'note'; text: string; at: number }
export interface SocketState { state: 'closed' | 'connecting' | 'open'; entries: SocketEntry[] }

/** A server can send without end, and everything is in memory */
const MOST_ENTRIES = 500;
const MOST_CHARACTERS = 100_000;
const NONE: SocketState = { state: 'closed', entries: [] };

const states = new Map<string, SocketState>();
const sockets = new Map<string, WebSocket>();
const listeners = new Set<() => void>();
let count = 0;

export const socketOf = (id: string): SocketState => states.get(id) ?? NONE;
export const onSockets = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const change = (id: string, changes: Partial<SocketState>) => {
  states.set(id, { ...socketOf(id), ...changes });
  listeners.forEach((listener) => listener());
};
const add = (id: string, kind: SocketEntry['kind'], text: string, state = socketOf(id).state) => {
  const shown = text.length > MOST_CHARACTERS ? `${text.slice(0, MOST_CHARACTERS)}… and ${text.length - MOST_CHARACTERS} more characters` : text;
  change(id, { state, entries: [...socketOf(id).entries, { id: ++count, kind, text: shown, at: Date.now() }].slice(-MOST_ENTRIES) });
};

export function openSocket(id: string, url: string, protocols: string[] = []): void {
  closeSocket(id);
  const socket = new WebSocket(url, protocols);
  socket.binaryType = 'arraybuffer';
  sockets.set(id, socket);
  // One that was replaced by another has nothing to say any more
  const ifCurrent = <T,>(use: (event: T) => void) => (event: T) => { if (sockets.get(id) === socket) use(event); };
  add(id, 'note', 'Connecting', 'connecting');
  socket.onopen = ifCurrent(() => add(id, 'note', `Connected${socket.protocol && ` with ${socket.protocol}`}`, 'open'));
  socket.onmessage = ifCurrent(({ data }: MessageEvent) => add(id, 'received', typeof data === 'string' ? data : `${(data as ArrayBuffer).byteLength} bytes that aren't text`));
  socket.onclose = ifCurrent(({ code, reason }: CloseEvent) => {
    sockets.delete(id);
    // 1006 is what the browser says when it knows more, but may not tell a web page
    add(id, 'note', code === 1006 ? 'The connection failed or broke off. The browser doesn\'t say why' : `Closed with the code ${code}${reason && `: ${reason}`}`, 'closed');
  });
}

export function sendToSocket(id: string, text: string): void {
  sockets.get(id)?.send(text);
  add(id, 'sent', text);
}

export function closeSocket(id: string): void {
  const socket = sockets.get(id);
  sockets.delete(id);
  if (!socket) return;
  socket.close();
  add(id, 'note', 'Disconnected', 'closed');
}

/** For a tab that closes */
export function forgetSocket(id: string): void {
  closeSocket(id);
  states.delete(id);
}
export const clearSocket = (id: string): void => change(id, { entries: [] });
