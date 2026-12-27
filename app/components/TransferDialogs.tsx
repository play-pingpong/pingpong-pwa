import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileJson, FolderOpen, Minus, TriangleAlert, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { cn } from 'cn';
import { readProject } from '@pingpong-js/core';
import { useApp } from '../contexts/AppContext';
import { CollectionImportExport } from '../utils/collectionImportExport';
import { fromCurl } from '../utils/curl';
import { newDraft } from '../utils/draft';
import { contentsOf, reachOf, readIncoming, readIncomingFolder, updateFrom, type Incoming } from '../utils/importing';
import { allFolders, collectionToFiles, defaultsOf, slug, withSecretVariables, withoutTypedCredentials } from '../utils/project';
import { askForFolder, canOpenFolders, isCancelled, linkFolder } from '../utils/projectFolder';
import { zipProject } from '../utils/projectZip';
import { download, formatSize, messageOf, pickFile } from './bits';
import Choice from './Choice';
import { useCollectionActions } from './CollectionTree';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

/** Something that was read already, and the collection it belongs to */
interface Given { incoming: Incoming; target: string }
type Shown = { kind: 'import'; given?: Given } | { kind: 'export'; collectionId: string };
let show: ((dialog: Shown) => void) | undefined;
export const openImport = (given?: Given): void => show?.({ kind: 'import', given });
export const openExport = (collectionId: string): void => show?.({ kind: 'export', collectionId });

/** Import and export. The app has one of these. */
export function TransferDialogs() {
  const [dialog, setDialog] = useState<Shown | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    show = (next) => { setDialog(next); setIsOpen(true); setCount((current) => current + 1); };
    return () => { show = undefined; };
  }, []);
  const close = () => setIsOpen(false);
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        {dialog?.kind === 'import' && <Import key={count} given={dialog.given} onClose={close} />}
        {dialog?.kind === 'export' && <Export key={count} collectionId={dialog.collectionId} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="grid gap-2"><h3 className="font-semibold">{title}</h3>{children}</section>;
const Line = ({ isIn, title, more }: { isIn?: boolean; title: string; more?: string }) => (
  <li className="flex gap-2.5">{isIn ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <Minus className="mt-0.5 size-4 shrink-0 text-warning" />}<span className="min-w-0 break-words">{title} {more && <span className="pl-1 text-muted-foreground">{more}</span>}</span></li>
);
/** The first few names, and how many more there are */
const listOf = (names: string[], most = 6): string => (names.length > most ? `${names.slice(0, most - 1).join(', ')} and ${names.length - most + 1} more` : names.join(', '));

function Import({ given, onClose }: { given?: Given; onClose: () => void }) {
  const { collections, environments, requestDefaults, openRequest, updateCollections, addEnvironments, updateEnvironment } = useApp();
  const { addWithEnvironments } = useCollectionActions();
  /** What was chosen: a file, or a folder without a size */
  const [file, setFile] = useState<{ name: string; size?: number } | null>(given ? { name: given.incoming.folder!.handle.name } : null);
  const [incoming, setIncoming] = useState<Incoming | null>(given?.incoming ?? null);
  const [problem, setProblem] = useState('');
  const [target, setTarget] = useState(given?.target ?? '');
  const [text, setText] = useState('');
  const [isOver, setIsOver] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const command = useMemo(() => (text.trim() ? fromCurl(text) : null), [text]);
  const current: any = collections.find(({ id }) => id === target);
  const update = useMemo(() => (current && incoming ? updateFrom(current, incoming, environments) : null), [current, incoming, environments]);
  const shared = environments.filter(({ project }) => !project);
  const reach = useMemo(() => {
    if (!incoming) return null;
    const next = reachOf(incoming.collection, incoming.environments, shared);
    const known = current && new Set(reachOf(current, environments.filter(({ project }) => project === current.id), shared).servers);
    return { ...next, added: known ? next.servers.filter((server) => !known.has(server)) : [] };
  }, [incoming, current, environments]);
  const twin = incoming && collections.find(({ name }) => name === incoming.collection.name);

  const take = async (chosen: { name: string; size?: number }, what: string, read: () => Promise<Incoming>) => {
    setFile(chosen);
    setText('');
    setTarget('');
    try {
      setIncoming(await read());
      setProblem('');
    } catch (error) {
      setIncoming(null);
      setProblem(`This ${what} can't be imported: ${messageOf(error)}`);
    }
  };
  const read = (chosen: File) => take(chosen, 'file', () => readIncoming(chosen, environments));
  const chooseFolder = async () => {
    try {
      const handle = await askForFolder('read');
      await take({ name: handle.name }, 'folder', () => readIncomingFolder(handle));
    } catch (error) {
      if (!isCancelled(error)) setProblem(messageOf(error));
    }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (command) {
      openRequest({ draft: { ...newDraft(requestDefaults), ...command } });
      return onClose();
    }
    if (!incoming) return;
    setIsBusy(true);
    try {
      if (current && update) {
        // Made again from what is stored now
        await updateCollections((all) => all.map((item) => (item.id === current.id ? { ...updateFrom(item, incoming, environments).collection, updatedAt: Date.now() } : item)));
        for (const environment of update.environments.changed) await updateEnvironment(environment.name, environment);
        if (update.environments.added.length) await addEnvironments(update.environments.added);
        toast.success(`${current.name} updated`);
      } else {
        await addWithEnvironments(incoming.collection, incoming.environments);
        toast.success(`${incoming.collection.name} imported`);
      }
      if (incoming.folder) await linkFolder(current?.id ?? incoming.collection.id, incoming.folder);
      onClose();
    } catch (error) {
      setProblem(`This can't be imported: ${messageOf(error)}`);
    } finally {
      setIsBusy(false);
    }
  };
  const choose = () => pickFile('.json,.zip,.yaml,.yml', read);
  const isSame = update && !update.added.length && !update.changed.length && !update.removed.length && !update.environments.added.length && !update.environments.changed.length;

  return (
    <form
      className="grid min-w-0 gap-5" onSubmit={submit}
      onDragOver={(event) => { event.preventDefault(); setIsOver(true); }} onDragLeave={() => setIsOver(false)}
      onDrop={(event) => { event.preventDefault(); setIsOver(false); if (event.dataTransfer.files[0]) void read(event.dataTransfer.files[0]); }}
    >
      <DialogHeader>
        <DialogTitle>Import</DialogTitle>
        <DialogDescription>Postman, OpenAPI, OpenCollection and PingPong files, or a cURL command.</DialogDescription>
      </DialogHeader>
      {file ? (
        <div className={cn('flex items-center gap-3 rounded-md border bg-card p-3', isOver && 'border-ring')}>
          <FileJson className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1"><span className="block truncate">{file.name}</span><span className="block text-xs text-muted-foreground">{[incoming?.kind, file.size !== undefined && formatSize(file.size)].filter(Boolean).join(', ')}</span></span>
          <Button type="button" variant="ghost" onClick={choose}>Choose another</Button>
        </div>
      ) : (
        <>
          <button type="button" className={cn('grid justify-items-center gap-2 rounded-md border border-dashed border-input px-4 py-7 outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring', isOver && 'border-ring bg-accent')} onClick={choose}>
            <Upload className="size-5 text-muted-foreground" />
            <span className="font-medium">Choose a file</span>
            <span className="text-xs text-muted-foreground">Or drop it here. A PingPong collection is a .zip. Postman collections and OpenAPI descriptions are .json or .yaml files.</span>
          </button>
          {canOpenFolders() && <Button type="button" variant="outline" className="justify-self-start" onClick={() => void chooseFolder()}><FolderOpen /> Open a collection folder</Button>}
          <label className="grid gap-1.5">
            <span className="text-muted-foreground">Or paste a cURL command</span>
            <textarea rows={3} spellCheck={false} aria-label="cURL command" className="resize-y rounded-md border border-input bg-transparent p-3 font-mono text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40" placeholder="curl https://api.example.com/users" value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          {!!text.trim() && !command && <p role="alert" className="text-destructive">This has to start with curl and contain an address.</p>}
        </>
      )}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {incoming && (
        <>
          <Section title="What comes in"><ul className="grid gap-1.5">{contentsOf(incoming).map(([title, more]) => <Line key={title} isIn title={title} more={more} />)}</ul></Section>
          {!!reach?.servers.length && (
            <Section title="Where it sends requests">
              <ul className="grid gap-1.5">
                <Line isIn title={listOf(reach.servers)} />
                {!!reach.takes.length && <Line title={`They get ${reach.takes.some(({ isSecret }) => isSecret) ? 'secret values' : 'values'} of this project:`} more={listOf(reach.takes.map(({ name, isSecret }) => (isSecret ? `${name} (secret)` : name)))} />}
                {!!reach.added.length && <Line title="It didn't send anything there before:" more={listOf(reach.added)} />}
              </ul>
              {!!reach.takes.length && !update && <p className="text-xs text-muted-foreground">If you don't know who made this file, import it in a project of its own. It can't use your values there.</p>}
            </Section>
          )}
          {!!incoming.leftOut.length && <Section title="What stays out"><ul className="grid gap-1.5">{incoming.leftOut.slice(0, 8).map((what) => <Line key={what} title={what} />)}{incoming.leftOut.length > 8 && <li className="pl-6.5 text-muted-foreground">And {incoming.leftOut.length - 8} more</li>}</ul></Section>}
          {!!incoming.notShown.length && <Section title="Can't be shown here, but stays in the collection"><ul className="grid gap-1.5">{incoming.notShown.slice(0, 8).map((what) => <Line key={what} title={what} />)}</ul></Section>}
          <div className="grid gap-1.5">
            <span className="text-muted-foreground">Import as</span>
            <Choice label="Import as" className="w-full" value={target} options={[{ value: '', label: 'A new collection' }, ...collections.map(({ id, name }) => ({ value: id, label: `An update of ${name}` }))]} onChange={setTarget} />
            {!update && <span className="text-xs text-muted-foreground">{twin ? `There already is a collection called ${twin.name}. Choose it here to update it. You see its changes first.` : collections.length ? 'Or choose a collection to update. You see its changes first.' : 'It gets a place of its own.'}</span>}
          </div>
          {update && (
            <Section title={`What changes in ${current.name}`}>
              {isSame ? <p className="text-muted-foreground">Nothing. The file has the same requests.</p> : (
                <ul className="grid gap-1.5">
                  {([['Adds', update.added], ['Changes', update.changed], ['Removes', update.removed]] as const).filter(([, names]) => names.length).map(([what, names]) => (
                    <li key={what} className="flex gap-2.5">{what === 'Removes' ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : <Check className="mt-0.5 size-4 shrink-0 text-success" />}<span className="min-w-0 break-words"><span className={cn('font-medium', what === 'Removes' && 'text-destructive')}>{what} {names.length}</span> <span className="pl-1 text-muted-foreground">{listOf(names)}</span></span></li>
                  ))}
                  {!!(update.environments.added.length + update.environments.changed.length) && <Line isIn title="Environments" more={listOf([...update.environments.added, ...update.environments.changed].map(({ name }) => name))} />}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">Secret values, and tokens and passwords you typed here, stay as they are.</p>
            </Section>
          )}
        </>
      )}
      {command && <Section title="What comes in"><ul><Line isIn title={`${command.method ?? 'GET'} ${command.url}`} more="Opens in a new tab" /></ul></Section>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={update?.removed.length ? 'destructive' : 'default'} disabled={isBusy || (!incoming && !command)}>{update ? 'Update' : 'Import'}</Button>
      </DialogFooter>
    </form>
  );
}

function Export({ collectionId, onClose }: { collectionId: string; onClose: () => void }) {
  const { collections, environments, updateCollections } = useApp();
  const [format, setFormat] = useState<'project' | 'postman'>('project');
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const collection: any = collections.find(({ id }) => id === collectionId);

  const { safe, typed, usable } = useMemo(() => {
    const { collection: copy, typed: names } = withoutTypedCredentials(collection ?? { requests: [] });
    try {
      // Of the ones it shares with others, only those with something it uses are worth offering
      const without = Object.keys(collectionToFiles(copy).files).length;
      return { safe: copy, typed: names, usable: environments.filter((environment) => environment.project === collectionId || (!environment.project && Object.keys(collectionToFiles(copy, [environment]).files).length > without)) };
    } catch {
      return { safe: copy, typed: names, usable: [] };
    }
  }, [collection, environments]);
  const result = useMemo(() => {
    try {
      const { files, leftOut: missing } = collectionToFiles(safe, usable.filter(({ name }) => !leftOut.includes(name)));
      const { environments: written } = readProject(files);
      const inFiles = [...written.values()].flatMap(({ variables = [] }) => variables.filter(({ secret }) => secret).map(({ name }) => name));
      const own = [safe, ...allFolders(safe)].flatMap((node) => defaultsOf(node).variables.filter(({ isSecret }) => isSecret).map(({ key }) => key));
      return { files, missing, secrets: [...new Set([...own, ...(format === 'project' ? inFiles : [])])] };
    } catch (error) {
      return { problem: messageOf(error), missing: [], secrets: [] };
    }
  }, [safe, usable, leftOut, format]);
  if (!collection) return null;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const name = slug(collection.name);
    if (format === 'postman') download(`${name}.json`, CollectionImportExport.exportAsJSON(safe), 'application/json');
    else if (result.files) download(`${name}.zip`, zipProject(name, result.files), 'application/zip');
    toast.success(`${collection.name} exported`);
    onClose();
  };
  const option = (value: typeof format, title: string, more: string) => (
    <label className={cn('flex cursor-pointer gap-3 rounded-md border p-3 has-focus-visible:ring-2 has-focus-visible:ring-ring', format === value ? 'border-brand' : 'hover:bg-accent/60')}>
      <input type="radio" name="format" className="mt-0.5 size-4 shrink-0 accent-brand outline-none" checked={format === value} onChange={() => setFormat(value)} />
      <span><span className="block font-medium">{title}</span><span className="text-muted-foreground">{more}</span></span>
    </label>
  );
  const missing = format === 'project' ? result.missing : [];
  return (
    <form className="grid min-w-0 gap-5" onSubmit={submit}>
      <DialogHeader><DialogTitle>Export {collection.name}</DialogTitle></DialogHeader>
      <fieldset className="grid gap-2">
        <legend className="sr-only">Format</legend>
        {option('project', 'PingPong collection', 'A zip with a file for each request. Opens in PingPong and in apps that read OpenCollection.')}
        {option('postman', 'Postman collection', 'One JSON file. Without environments, suites, checks, saved values and the variables of folders.')}
      </fieldset>
      {format === 'project' && !!usable.length && (
        <Section title="Environments">
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {usable.map(({ name }) => <label key={name} className="flex items-center gap-2"><Checkbox checked={!leftOut.includes(name)} onCheckedChange={(isOn) => setLeftOut(isOn ? leftOut.filter((other) => other !== name) : [...leftOut, name])} /> {name}</label>)}
          </div>
        </Section>
      )}
      {!!(result.secrets.length + typed.length + missing.length) && (
        <Section title="Stays on this device">
          <ul className="grid gap-1.5">
            {!!result.secrets.length && <Line title={`${result.secrets.length} secret ${result.secrets.length === 1 ? 'value' : 'values'}`} more={listOf(result.secrets)} />}
            {!!typed.length && <Line title="Typed tokens, keys and passwords" more={`in ${listOf(typed)}`} />}
            {missing.map((what) => <Line key={what} title={what} />)}
          </ul>
          {!!typed.length && <p className="pl-6.5"><button type="button" className="rounded-sm text-brand underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void updateCollections((all) => all.map((item) => (item.id === collectionId ? { ...withSecretVariables(item), updatedAt: Date.now() } : item)))}>Make them secret variables</button> so others know what they need.</p>}
        </Section>
      )}
      {result.problem && <p role="alert" className="text-destructive">This collection can't be exported: {result.problem}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={format === 'project' && !result.files}><Download /> Export</Button>
      </DialogFooter>
    </form>
  );
}
