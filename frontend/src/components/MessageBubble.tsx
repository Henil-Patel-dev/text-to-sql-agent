"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Message } from "@/lib/types";

interface Props {
  message: Message;
}

function SqlBlock({ sql, rejected }: { sql: string; rejected: boolean }) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="rounded-lg border border-border overflow-hidden bg-[#0a0a0a]">
      <div className="flex items-center bg-[#141414] border-b border-border">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex-1 flex items-center gap-2 px-3 py-2 text-xs text-zinc-300 hover:text-foreground transition-colors duration-150"
        >
          <span
            className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
              rejected
                ? "bg-red-500/15 text-red-400 border border-red-500/30"
                : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/25"
            }`}
          >
            {rejected ? "AST blocked" : "AST verified"}
          </span>
          <span className="text-muted">Executed SQL</span>
          <svg
            className={`w-3 h-3 ml-auto text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
          </svg>
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="px-2.5 py-2 font-mono text-[11px] text-muted hover:text-foreground border-l border-border transition-colors duration-150"
          aria-label="Copy SQL query"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {open && (
        <pre className="p-3 text-xs font-mono overflow-x-auto bg-[#0a0a0a] text-zinc-200 leading-relaxed">
          {sql}
        </pre>
      )}
    </div>
  );
}

function ResultsTable({ results }: { results: Record<string, unknown>[] }) {
  const [copiedCsv, setCopiedCsv] = useState(false);

  if (!results.length) return <p className="text-xs text-muted italic">No rows returned</p>;
  const cols = Object.keys(results[0]);
  const numericCols = new Set(
    cols.filter((c) => typeof results.find((r) => r[c] != null)?.[c] === "number")
  );

  async function handleCopyCsv() {
    const header = cols.join(",");
    const body = results
      .map((r) =>
        cols
          .map((c) => {
            const v = r[c] == null ? "" : String(r[c]);
            return v.includes(",") || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v;
          })
          .join(",")
      )
      .join("\n");
    await navigator.clipboard.writeText(`${header}\n${body}`);
    setCopiedCsv(true);
    setTimeout(() => setCopiedCsv(false), 1500);
  }

  return (
    <div className="rounded-lg border border-border overflow-hidden bg-[#0a0a0a]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#141414] border-b border-border">
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {results.length} {results.length === 1 ? "row" : "rows"}
        </span>
        <button
          type="button"
          onClick={handleCopyCsv}
          className="font-mono text-[11px] text-muted hover:text-foreground transition-colors duration-150"
        >
          {copiedCsv ? "Copied CSV" : "Copy CSV"}
        </button>
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-[#141414]">
            <tr>
              {cols.map((c) => (
                <th
                  key={c}
                  className={`px-3 py-2 font-medium text-muted whitespace-nowrap border-b border-border ${
                    numericCols.has(c) ? "text-right" : "text-left"
                  }`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.slice(0, 20).map((row, i) => (
              <tr key={i} className="border-t border-border transition-colors duration-150 hover:bg-white/[0.03]">
                {cols.map((c) => (
                  <td
                    key={c}
                    className={`px-3 py-1.5 whitespace-nowrap text-zinc-200 ${
                      numericCols.has(c) ? "text-right font-mono tabular-nums" : "text-left"
                    }`}
                  >
                    {row[c] != null ? String(row[c]) : "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {results.length > 20 && (
        <p className="px-3 py-1.5 font-mono text-[11px] tabular-nums text-muted border-t border-border bg-[#141414]">
          Showing 20 of {results.length} rows
        </p>
      )}
    </div>
  );
}

export default function MessageBubble({ message }: Props) {
  if (message.role === "user") {
    return (
      <div className="rounded-lg border border-border bg-[#141414] px-4 py-3">
        <p className="font-mono text-[11px] text-muted mb-1">Query prompt</p>
        <p className="text-sm text-foreground leading-relaxed">{message.content}</p>
      </div>
    );
  }

  const isRejected = /\b(rejected|blocked|not allowed|read-only)\b/i.test(message.content);

  return (
    <div className="space-y-3 pb-4 border-b border-border/70">
      {message.sql && <SqlBlock sql={message.sql} rejected={isRejected} />}
      {message.results && message.results.length > 0 && (
        <ResultsTable results={message.results} />
      )}
      {message.content && (
        <div className="prose prose-invert prose-sm max-w-[68ch] text-sm leading-relaxed text-zinc-200">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              table: ({ children, ...props }) => (
                <div className="overflow-x-auto my-2 rounded-lg border border-border">
                  <table className="w-full text-xs" {...props}>
                    {children}
                  </table>
                </div>
              ),
              th: ({ children, ...props }) => (
                <th className="px-3 py-2 text-left font-medium text-muted bg-[#141414] whitespace-nowrap" {...props}>
                  {children}
                </th>
              ),
              td: ({ children, ...props }) => (
                <td className="px-3 py-1.5 border-t border-border whitespace-nowrap text-zinc-200" {...props}>
                  {children}
                </td>
              ),
              code: ({ children, className, ...props }) => {
                const isBlock = className?.includes("language-");
                if (isBlock) {
                  return (
                    <pre className="p-3 rounded-lg bg-[#0a0a0a] border border-border text-xs font-mono overflow-x-auto my-2">
                      <code className={className} {...props}>{children}</code>
                    </pre>
                  );
                }
                return (
                  <code className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 font-mono text-xs" {...props}>
                    {children}
                  </code>
                );
              },
            }}
          >
            {message.content}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
}
