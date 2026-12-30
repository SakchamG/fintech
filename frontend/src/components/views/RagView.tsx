import React, { useEffect, useState } from 'react';
import { BookOpen, Search, Upload } from 'lucide-react';
import { api } from '../../services/api';

export const RagView: React.FC = () => {
  const [docsInfo, setDocsInfo] = useState<Record<string, unknown> | null>(null);
  const [query, setQuery] = useState('What are the FinCEN guidelines for rapid recovery and human approval?');
  const [answer, setAnswer] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDocs = async () => {
    const res = await api.listRagDocs();
    setDocsInfo(res);
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const handleQuery = async () => {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await api.queryRag(query, 4);
      setAnswer(res);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await api.uploadRagDoc(f);
    await loadDocs();
  };

  const docs = (docsInfo?.documents as { doc_name: string; chunk_count: number }[] | undefined) || [];
  const citations = (answer?.citations as { doc_name: string; chunk_index: number; score: number; excerpt: string }[] | undefined) || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-400" /> Indexed Knowledge Base
          </h3>
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Upload
            <input type="file" accept=".txt,.md,.pdf,.json" onChange={handleUpload} className="hidden" />
          </label>
        </div>
        <div className="text-[11px] text-slate-400">
          Backend: <code className="text-cyan-300">{String(docsInfo?.vector_backend || 'local')}</code> • {String(docsInfo?.chunk_count ?? 0)} chunks
        </div>
        <div className="space-y-2">
          {docs.map((d, i) => (
            <div key={i} className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-xs flex justify-between">
              <span className="font-mono text-slate-200 truncate">{d.doc_name}</span>
              <span className="text-slate-400 shrink-0">{d.chunk_count} chunks</span>
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-4">
        <h3 className="text-sm font-semibold text-white">RAG Policy & Case Assistant (Strict Source Citations)</h3>
        <div className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask about AML red flags, recovery guidelines, or case playbooks..."
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
          />
          <button
            onClick={handleQuery}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> {loading ? 'Searching...' : 'Retrieve'}
          </button>
        </div>

        {answer && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
              {String(answer.answer)}
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400">Source Citations ({citations.length})</div>
              {citations.map((c, i) => (
                <div key={i} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between text-cyan-300 font-mono">
                    <span>{c.doc_name} (chunk #{c.chunk_index})</span>
                    <span>score: {c.score.toFixed(3)}</span>
                  </div>
                  <p className="text-slate-400">{c.excerpt}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
