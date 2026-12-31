"use client";

import { useEffect, useState, useRef } from "react";
import { ChatMode } from "@/lib/types";

interface Props {
  onSend: (content: string, mode: ChatMode) => void;
  disabled: boolean;
  streaming: boolean;
  onStop: () => void;
}

export default function ChatInput({ onSend, disabled, streaming, onStop }: Props) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<ChatMode>("generate");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        textareaRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed, mode);
    setText("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const modeBtnCls = (m: ChatMode) =>
    `px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
      mode === m
        ? "bg-accent/15 text-accent"
        : "text-muted hover:text-foreground"
    }`;

  return (
    <div className="border-t border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex gap-1" role="group" aria-label="Query mode">
          <button type="button" className={modeBtnCls("generate")} onClick={() => setMode("generate")}>
            Generate
          </button>
          <button type="button" className={modeBtnCls("explain")} onClick={() => setMode("explain")}>
            Explain
          </button>
          <button type="button" className={modeBtnCls("optimize")} onClick={() => setMode("optimize")}>
            Optimize
          </button>
        </div>
        <label htmlFor="sql-prompt-input" className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
          <kbd className="rounded border border-border bg-[#efe9df] px-1.5 py-0.5 text-[10px] text-foreground">⌘K</kbd>
          <span>focus</span>
          <span aria-hidden="true">·</span>
          <kbd className="rounded border border-border bg-[#efe9df] px-1.5 py-0.5 text-[10px] text-foreground">Enter</kbd>
          <span>run</span>
        </label>
      </div>

      <div className="flex gap-2 items-end">
        <textarea
          id="sql-prompt-input"
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            mode === "generate"
              ? "Ask a question about your data..."
              : mode === "explain"
              ? "Paste SQL to explain..."
              : "Paste SQL to optimize..."
          }
          disabled={disabled && !streaming}
          rows={1}
          className="flex-1 resize-none px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground placeholder:text-[#8c8173] transition-colors duration-150 focus:outline-none focus:border-accent disabled:opacity-50"
        />

        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            className="shrink-0 px-4 py-2 rounded-lg bg-red-500/20 text-red-400 text-sm font-medium transition-all duration-150 hover:bg-red-500/30 active:scale-[0.98]"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={disabled || !text.trim()}
            className="shrink-0 px-4 py-2 rounded-lg bg-foreground text-card text-sm font-medium transition-all duration-150 hover:opacity-90 active:scale-[0.98] disabled:opacity-30"
          >
            Send
          </button>
        )}
      </div>
    </div>
  );
}
