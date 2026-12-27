// What the app's storage needs of a browser
import 'fake-indexeddb/auto';

/** Like the real one, its names are its own properties */
class OldStorage {
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  removeItem(key) { delete this[key]; }
}
Object.defineProperty(globalThis, 'localStorage', { value: new OldStorage(), configurable: true });
// An open channel would keep a test from ending
globalThis.BroadcastChannel = class extends BroadcastChannel { constructor(name) { super(name); this.unref(); } };
// Node 22 has none, and newer ones have those of a browser
if (!navigator.locks) {
  const last = new Map();
  const request = (name, work) => {
    const turn = (last.get(name) ?? Promise.resolve()).then(() => work());
    last.set(name, turn.catch(() => {}));
    return turn;
  };
  Object.defineProperty(navigator, 'locks', { value: { request } });
}
