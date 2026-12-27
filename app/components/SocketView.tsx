import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowUp, Eraser, Plug, Send, Unplug } from 'lucide-react';
import { cn } from 'cn';
import { useApp } from '../contexts/AppContext';
import type { RequestTab } from '../hooks/useTabs';
import { toRequest } from '../utils/draft';
import { socketAddress } from '../utils/send';
import { clearSocket, closeSocket, onSockets, openSocket, sendToSocket, socketOf } from '../utils/sockets';
import { LOCKED } from '../utils/vault';
import { EmptyState, formatClock, messageOf } from './bits';
import { UnlockForm } from './PassphraseDialog';
import { Button } from './ui/button';
import { Input } from './ui/input';

/** The messages of a WebSocket, in the place where the response of a request is */
export default function SocketView({ tab }: { tab: RequestTab }) {
  const { placeOf, environments, activeEnvironment } = useApp();
  const { state, entries } = useSyncExternalStore(onSockets, () => socketOf(tab.id));
  const [text, setText] = useState('');
  const [protocols, setProtocols] = useState('');
  const [problem, setProblem] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  // In braces, because scrolling gives a promise in some browsers, and React would call it
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [entries.length]);

  const connect = async () => {
    setProblem('');
    try {
      const { collection, saved } = placeOf(tab.collectionId);
      const url = await socketAddress(toRequest(tab.draft), {
        collection, requestId: tab.requestId, environments, activeEnvironment, saved: Object.fromEntries(Object.entries(saved).map(([name, { value }]) => [name, value])),
      });
      openSocket(tab.id, url, protocols.split(',').map((name) => name.trim()).filter(Boolean));
    } catch (error) {
      setProblem(messageOf(error));
    }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (state !== 'open' || !text) return;
    sendToSocket(tab.id, text);
    setText('');
  };

  if (problem === LOCKED) return <div className="flex h-full"><UnlockForm title="This address needs your passphrase" onUnlock={() => void connect()}>It has a secret value in it that is encrypted. Nothing was sent.</UnlockForm></div>;
  return (
    <section aria-label="Messages" className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
        <span role="status" className="mr-auto flex items-center gap-2 font-semibold"><span className={cn('size-2 rounded-full', state === 'open' ? 'bg-success' : state === 'connecting' ? 'bg-warning' : 'bg-muted-foreground')} />{{ open: 'Connected', connecting: 'Connecting', closed: 'Not connected' }[state]}</span>
        {!!entries.length && <Button variant="ghost" size="icon" title="Clear the messages" aria-label="Clear the messages" onClick={() => clearSocket(tab.id)}><Eraser /></Button>}
        {state === 'closed'
          ? <Button disabled={!tab.draft.url.trim()} onClick={() => void connect()}><Plug /> Connect</Button>
          : <Button variant="outline" onClick={() => closeSocket(tab.id)}><Unplug /> Disconnect</Button>}
      </header>
      {problem && <p role="alert" className="border-b px-4 py-2 break-words text-destructive">{problem}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!entries.length ? (
          <EmptyState className="py-10" title="No messages yet">
            <p className="max-w-80">Connect, and what both sides send shows up here. A web page can't send headers with a WebSocket, so a key has to be in the address.</p>
            <label className="grid w-full max-w-80 gap-1.5 text-left">Subprotocols, if the server needs them<Input value={protocols} placeholder="graphql-transport-ws" spellCheck={false} className="font-mono text-[13px]" onChange={(event) => setProtocols(event.target.value)} /></label>
          </EmptyState>
        ) : (
          <ol className="divide-y">
            {entries.map(({ id, kind, text, at }) => (
              <li key={id} className="flex gap-2.5 px-4 py-2">
                {kind === 'sent' ? <ArrowUp aria-label="Sent" className="mt-0.5 size-4 shrink-0 text-brand" /> : kind === 'received' ? <ArrowDown aria-label="Received" className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="w-4 shrink-0" />}
                <span className={cn('min-w-0 flex-1 break-words whitespace-pre-wrap', kind === 'note' ? 'text-muted-foreground' : 'font-mono text-[13px]')}>{text}</span>
                <time className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatClock(new Date(at).toISOString())}</time>
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>
      <form className="flex shrink-0 gap-2 border-t p-3" onSubmit={submit}>
        <textarea
          rows={2} aria-label="Message" spellCheck={false} disabled={state !== 'open'} value={text} placeholder={state === 'open' ? 'A message to the server' : 'Connect first'}
          className="min-w-0 flex-1 resize-y rounded-md border border-input bg-transparent p-2 font-mono text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }}
        />
        <Button type="submit" className="self-end" disabled={state !== 'open' || !text}><Send /> Send</Button>
      </form>
    </section>
  );
}
