import { useEffect, useState } from 'react';
import { Button, Card } from './ui';

export default function ReadyDraftsTab({ onReview }) {
  const [drafts, setDrafts] = useState([]);
  const [refill, setRefill] = useState({});
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/drafts', { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error('Could not load saved drafts.');
        const data = await response.json();
        if (active) { setDrafts(data.drafts); setRefill(data.refill); setError(''); }
      } catch (error) { if (active) setError(error.message); }
    }
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => { active = false; clearInterval(timer); };
  }, []);
  async function topUp() {
    try {
      setError('');
      const response = await fetch('/api/drafts/refill', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not start refill.');
      setRefill(data.refill);
    } catch (error) { setError(error.message); }
  }
  return <section className="space-y-5">
    <div className="flex justify-between flex-wrap gap-4">
      <div><h2 className="font-bold text-lg">Ready drafts · {drafts.length}</h2><p className="text-sm text-slate-400">Saved text and visuals. Review one without waiting for a model.</p></div>
      <Button onClick={topUp} disabled={refill.running || drafts.length >= 4}>{refill.running ? 'Refilling… ' + refill.completed + ' saved' : 'Top up to 4 drafts'}</Button>
    </div>
    {(error || refill.error) && <p role="alert" className="text-amber-600 text-sm">{error || refill.error} Completed drafts are kept. You can retry topping up later.</p>}
    {!drafts.length && <Card className="p-6">No ready drafts yet. Top up the queue while your model is available.</Card>}
    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{drafts.map(draft => <Card key={draft.id} className="p-4 space-y-3">
      <img src={draft.mediaUrl} alt={'Visual for ' + draft.topic} className="rounded-xl w-full max-h-80 object-contain bg-slate-950" />
      <p className="font-semibold">{draft.topic}</p><p className="text-xs text-slate-400">{draft.language} · {new Date(draft.createdAt).toLocaleDateString()} · {draft.modelUsed}</p>
      <p className="text-sm text-slate-400 line-clamp-3">{draft.postText}</p>
      <Button onClick={() => onReview(draft)}>Review saved draft</Button>
    </Card>)}</div>
    <p className="text-xs text-slate-400">Sending a draft for approval takes it out of this queue. Its record stays in history. LinkedIn publishing still needs your Telegram approval.</p>
  </section>;
}
