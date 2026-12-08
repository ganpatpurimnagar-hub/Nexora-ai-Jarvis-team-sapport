import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { toSafeExternalUrl } from '../services/api';

interface MessageMarkdownProps {
  content: string;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[#1E2D45] bg-[#04070D]">
      <div className="flex items-center justify-between border-b border-[#1E2D45] bg-[#0B111E] px-3 py-1.5 text-[11px]">
        <span className="font-mono font-medium uppercase tracking-wide text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-[#101829] hover:text-[#10F5A0]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[#10F5A0]" />
              <span className="text-[#10F5A0]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-slate-100 sm:text-xs">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MessageMarkdown({ content }: MessageMarkdownProps) {
  return (
    <div className="space-y-2 break-words text-xs leading-relaxed text-slate-100 sm:text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="leading-relaxed last:mb-0">{children}</p>,
          h1: ({ children }) => (
            <h1 className="mt-3 font-display text-base font-bold text-[#10F5A0] first:mt-0 sm:text-lg">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 font-display text-sm font-bold text-slate-100 first:mt-0 sm:text-base">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 font-display text-xs font-semibold text-slate-200 first:mt-0 sm:text-sm">
              {children}
            </h3>
          ),
          ul: ({ children }) => (
            <ul className="list-disc space-y-1 pl-5 text-slate-100">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal space-y-1 pl-5 text-slate-100">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[#10F5A0]/60 bg-[#060911]/70 py-1 pl-3 pr-2 text-slate-300">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-3 border-[#1E2D45]" />,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-lg border border-[#1E2D45]">
              <table className="w-full border-collapse text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-[#101829] text-slate-200">{children}</thead>,
          th: ({ children }) => (
            <th className="border-b border-[#1E2D45] px-2.5 py-1.5 font-semibold">{children}</th>
          ),
          td: ({ children }) => (
            <td className="border-b border-[#1E2D45]/60 px-2.5 py-1.5 text-slate-300">
              {children}
            </td>
          ),
          a: ({ href, children }) => {
            const safeHref = toSafeExternalUrl(href);
            if (!safeHref) {
              return <span className="font-mono text-slate-400">{children}</span>;
            }
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#10F5A0] underline decoration-[#10F5A0]/50 underline-offset-2 hover:decoration-[#10F5A0]"
              >
                <span>{children}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            );
          },
          code: ({ className, children }) => {
            const raw = String(children).replace(/\n$/, '');
            const match = /language-([\w+-]+)/.exec(className || '');
            const isBlock = Boolean(match) || raw.includes('\n');
            if (!isBlock) {
              return (
                <code className="rounded bg-[#101829] px-1.5 py-0.5 font-mono text-[0.9em] text-[#10F5A0]">
                  {raw}
                </code>
              );
            }
            return <CodeBlock language={match ? match[1] : ''} code={raw} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
