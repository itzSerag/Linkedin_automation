import { useEffect, useState } from 'react';
import { Button, Card } from './ui';

export default function ActivityTab() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [onlyErrors, setOnlyErrors] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/logs?limit=150', { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error('Could not load activity.');
        const data = await response.json();
        if (active) { setEvents(data.events || []); setError(''); }
      } catch (error) { if (active) setError(error.message); }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const shown = [...events].reverse().filter(event => !onlyErrors || ['error', 'warn'].includes(event.level));
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-4">
      <div><h2 className="font-bold text-lg">Activity & errors</h2><p className="text-sm text-slate-400">Live local activity. Updates every five seconds. Match a reference ID to trace a request.</p></div>
      <Button variant="outline" onClick={() => setOnlyErrors(value => !value)}>{onlyErrors ? 'Show everything' : 'Warnings & errors'}</Button>
    </div>
    <p className="text-xs text-slate-400">GitHub runs show their own diagnostics in the run summary. Cloudflare receiver events appear in its Observability logs.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!shown.length && <Card className="p-6 text-sm">No matching events yet. Generate a preview to see its steps here.</Card>}
    {shown.map((event, index) => <Card key={event.time + ':' + index} className="p-4 text-sm space-y-1">
      <div className="flex flex-wrap justify-between gap-2"><strong className={event.level === 'error' ? 'text-red-500' : 'text-slate-100'}>{event.event}{event.stage ? ' · ' + event.stage : ''}</strong><time>{new Date(event.time).toLocaleTimeString()}</time></div>
      <p>{[event.model, event.method && event.method + ' ' + event.route, event.status && 'HTTP ' + event.status, event.durationMs != null && event.durationMs + ' ms'].filter(Boolean).join(' · ')}</p>
      {event.message && <p className="break-words">{event.message}</p>}
      {event.requestId && <p className="font-mono text-xs text-slate-400 select-all">Reference: {event.requestId}</p>}
    </Card>)}
  </div>;
}
