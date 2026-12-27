import type { Environment } from '../hooks/useEnvironments';
import { collectionToFiles, slug, withoutTypedCredentials } from './project';
import { isProjectFile } from './projectZip';
import { storage } from './database';
import { updateStored } from './stored';

// Reads and saves a project in its folder on this computer, without a zip in between. Only browsers built on Chromium
// let a web app do that, and they ask the person first.

type Files = Record<string, string>;
/** A folder on this computer. TypeScript doesn't know all of it yet. */
type Folder = any;
/** `files` are as they were when the folder and the collection were last the same */
interface Linked { handle: Folder; files: Files }
const LINKS = 'projectFolders';
const ROOT = 'opencollection.yml';
// So that choosing a wrong folder, such as the one of a whole disk, ends soon
const MOST_FILES = 5000;
const MOST_LEVELS = 20;

export const canOpenFolders = (): boolean => 'showDirectoryPicker' in globalThis;
export const askForFolder = (mode: 'read' | 'readwrite'): Promise<Folder> => (globalThis as any).showDirectoryPicker({ mode, id: 'pingpong-project' });
/** The person closed the browser's dialog */
export const isCancelled = (error: unknown): boolean => (error as Error)?.name === 'AbortError';

export async function linkedFolder(collectionId: string): Promise<Linked | undefined> {
  return (await storage.get(LINKS))[LINKS]?.[collectionId];
}
export const linkFolder = (collectionId: string, linked: Linked | undefined) =>
  updateStored<Record<string, Linked>>(LINKS, {}, ({ [collectionId]: _before, ...others }) => (linked ? { ...others, [collectionId]: linked } : others));

async function allow(handle: Folder, mode: 'read' | 'readwrite'): Promise<void> {
  if ((await handle.queryPermission({ mode })) !== 'granted' && (await handle.requestPermission({ mode })) !== 'granted') throw new Error(`The browser may not use the folder ${handle.name}`);
}

/** The project files in a folder. The browser doesn't follow links. */
export async function readFolder(folder: Folder): Promise<Files> {
  await allow(folder, 'read');
  const files: Files = {};
  let count = 0;
  const visit = async (place: Folder, prefix: string, level: number): Promise<void> => {
    for await (const item of place.values()) {
      if (++count > MOST_FILES || level > MOST_LEVELS) throw new Error('This folder has too much in it. Choose the one of the collection');
      if (item.name.startsWith('.') || item.name === 'node_modules') continue;
      if (item.kind === 'directory') await visit(item, `${prefix}${item.name}/`, level + 1);
      else if (isProjectFile(item.name)) files[prefix + item.name] = await (await item.getFile()).text();
    }
  };
  await visit(folder, '', 0);
  return files;
}

export interface SavePlan { added: string[]; changed: string[]; removed: string[]; /** What someone else changed since then, and saving would undo */ conflicts: string[] }
/** What saving does. Files that never belonged to this collection are left alone. */
export function planSave(folder: Files, before: Files, next: Files): SavePlan {
  const written = Object.keys(next).filter((path) => folder[path] !== next[path]);
  const removed = Object.keys(before).filter((path) => !(path in next) && path in folder);
  return {
    added: written.filter((path) => !(path in folder)), changed: written.filter((path) => path in folder), removed,
    conflicts: [...written, ...removed].filter((path) => folder[path] !== before[path]),
  };
}

const placeOf = async (folder: Folder, path: string, create: boolean): Promise<[Folder, string]> => {
  const names = path.split('/');
  const file = names.pop()!;
  for (const name of names) folder = await folder.getDirectoryHandle(name, { create });
  return [folder, file];
};

export interface Saving { handle: Folder; plan: SavePlan; save: () => Promise<void> }
/** Gets ready to save a collection in its folder, or in one that is asked for now. Nothing is written before `save`. */
export async function saveInFolder(collection: any, environments: Environment[]): Promise<Saving> {
  const linked = await linkedFolder(collection.id);
  let handle = linked?.handle ?? await askForFolder('readwrite');
  await allow(handle, 'readwrite');
  let files = await readFolder(handle);
  if (!linked && !(ROOT in files)) {
    // A folder that is used for something else gets one for the project in it, as unpacking an export would
    const isEmpty = (await handle.values().next()).done;
    if (!isEmpty) {
      handle = await handle.getDirectoryHandle(slug(collection.name), { create: true });
      files = await readFolder(handle);
    }
  }
  const { files: next } = collectionToFiles(withoutTypedCredentials(collection).collection, environments);
  const plan = planSave(files, linked?.files ?? {}, next);
  return {
    handle, plan,
    save: async () => {
      for (const path of [...plan.added, ...plan.changed]) {
        const [folder, name] = await placeOf(handle, path, true);
        const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await writer.write(next[path]);
        await writer.close();
      }
      for (const path of plan.removed) {
        const [folder, name] = await placeOf(handle, path, false);
        await folder.removeEntry(name);
      }
      await linkFolder(collection.id, { handle, files: next });
    },
  };
}
