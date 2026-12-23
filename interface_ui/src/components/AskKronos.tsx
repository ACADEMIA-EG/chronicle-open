/** Kronos in the open edition: answers from this site's own data and calculations, and can point the scene at what it talks about. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiJson } from '../config'

export type GuideAction =
  | { type: 'epoch'; epoch: 'ANCIENT'; year: number }
  | { type: 'place'; name: string; lat: number; lon: number }
  | { type: 'find'; name: string }
interface Answer { topic: 'sky' | 'place' | 'object' | 'none'; lines: string[]; source: string | null; action: GuideAction | null; examples?: string[] }

const EXAMPLES = ['Tell me about TRAPPIST-1', 'Where were the planets on 21 December 2012?', "What's happening in Japan?", 'How far is Andromeda?']

export default function AskKronos({ open, onClose, onAction }: { open: boolean; onClose: () => void; onAction: (a: GuideAction) => void }) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const latest = useRef(0)

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const ask = async (question: string) => {
    const q = question.trim()
    if (!q) return
    const mine = ++latest.current // a slow answer to an earlier question must not replace a newer one
    setBusy(true); setError(''); setAsked(q)
    try {
      const a = await apiJson<Answer>(`/api/ask?q=${encodeURIComponent(q.slice(0, 200))}`)
      if (mine === latest.current) setAnswer(a)
    } catch (e) {
      if (mine === latest.current) { setAnswer(null); setError(e instanceof ApiError && e.status === 429 ? 'Too many questions at once. Wait a moment, then ask again.' : 'Kronos cannot be reached right now. Try again shortly.') }
    } finally { if (mine === latest.current) setBusy(false) }
  }
  const onSubmit = (e: FormEvent) => { e.preventDefault(); void ask(text) }

  if (!open) return null
  return (
    <div className="ask-kronos" role="dialog" aria-modal="false" aria-labelledby="ask-kronos-title">
      <div className="ask-kronos__head">
        <h2 id="ask-kronos-title">Ask Kronos</h2>
        <button type="button" className="icon-btn icon-btn--sm" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <form className="ask-kronos__form" onSubmit={onSubmit}>
        <input ref={inputRef} type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="An object, a place, or a date" aria-label="Your question" autoComplete="off" />
        <button type="submit" className="btn btn--sm" disabled={busy || !text.trim()}>{busy ? 'Asking' : 'Ask'}</button>
      </form>
      <div className="ask-kronos__body" aria-live="polite">
        {error && <p className="ask-kronos__error">{error}</p>}
        {answer && !error && (
          <>
            <p className="ask-kronos__asked">{asked}</p>
            <ul>{answer.lines.map((l, i) => <li key={i}>{l.replace(/^- /, '')}</li>)}</ul>
            {answer.action && <button type="button" className="btn btn--sm" onClick={() => onAction(answer.action!)}>Show it</button>}
            {answer.source && <p className="ask-kronos__source">{answer.source}</p>}
          </>
        )}
        {(!answer || answer.topic === 'none') && (
          <div className="ask-kronos__examples">
            {EXAMPLES.map((x) => <button key={x} type="button" className="chip" onClick={() => { setText(x); void ask(x) }}>{x}</button>)}
          </div>
        )}
      </div>
      <p className="ask-kronos__note">Kronos answers here only from this site&apos;s own data and calculations. A fuller Kronos is being built and will open step by step.{' '}
        <a href="/methods.html">Methods &amp; data</a> · <a href="/lesson-moving-pole.html">Lesson</a></p>
    </div>
  )
}
