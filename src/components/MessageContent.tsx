import { useState, Fragment } from "react";
import { Check, Copy } from "lucide-react";

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/10 bg-[#0A0C0F]">
      <div className="flex items-center justify-between border-b border-white/10 bg-[#12151B] px-3 py-1.5">
        <span className="font-mono text-[11px] text-[#9CA3AF]">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[28px] items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-[#E5E7EB]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function cleanMathText(raw: string): string {
  return raw
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\pm/g, "±")
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\neq/g, "≠")
    .replace(/\\approx/g, "≈")
    .replace(/\\pi/g, "π")
    .replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1 / $2)")
    .replace(/\^2\b/g, "²")
    .replace(/\^3\b/g, "³")
    .replace(/\\[a-zA-Z]+/g, "")
    .replace(/[{}]/g, "")
    .trim();
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\$\$[^$]+\$\$|\$[^$\n]+\$|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={match.index} className="font-semibold text-white">
          {renderInline(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={match.index}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.88em] text-amber-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("$$") && token.endsWith("$$")) {
      nodes.push(
        <span
          key={match.index}
          className="my-1 inline-block rounded-lg bg-white/5 px-2.5 py-1 font-mono text-[0.95em] text-amber-200 tabular-nums"
        >
          {cleanMathText(token.slice(2, -2))}
        </span>
      );
    } else if (token.startsWith("$") && token.endsWith("$")) {
      nodes.push(
        <span
          key={match.index}
          className="font-mono text-[0.93em] text-amber-200 tabular-nums"
        >
          {cleanMathText(token.slice(1, -1))}
        </span>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={match.index} className="italic text-[#E5E7EB]">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function MessageContent({ content }: { content: string }) {
  const segments: Array<{ type: "text" | "code"; value: string; lang?: string }> = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: "text", value: content.slice(lastIdx, match.index) });
    }
    segments.push({
      type: "code",
      lang: match[1] || "code",
      value: match[2].replace(/\n$/, ""),
    });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < content.length) {
    segments.push({ type: "text", value: content.slice(lastIdx) });
  }

  return (
    <div className="space-y-2 text-[14.5px] leading-relaxed text-[#E5E7EB]">
      {segments.map((seg, segIdx) => {
        if (seg.type === "code") {
          return <CodeBlock key={segIdx} code={seg.value} language={seg.lang ?? "code"} />;
        }

        const lines = seg.value.split("\n");
        const blocks: React.ReactNode[] = [];
        let listItems: { ordered: boolean; text: string }[] = [];

        const flushList = (key: string) => {
          if (listItems.length === 0) return;
          const ordered = listItems[0].ordered;
          const Tag = ordered ? "ol" : "ul";
          blocks.push(
            <Tag
              key={key}
              className={`my-1.5 space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"} text-[#E5E7EB]`}
            >
              {listItems.map((item, idx) => (
                <li key={idx} className="leading-relaxed">
                  {renderInline(item.text)}
                </li>
              ))}
            </Tag>
          );
          listItems = [];
        };

        lines.forEach((rawLine, lineIdx) => {
          const line = rawLine.trimEnd();
          const trimmed = line.trim();

          if (!trimmed) {
            flushList(`list-${segIdx}-${lineIdx}`);
            return;
          }

          const ulMatch = trimmed.match(/^[-*•]\s+(.+)/);
          const olMatch = trimmed.match(/^\d+\.\s+(.+)/);
          const hMatch = trimmed.match(/^#{1,3}\s+(.+)/);

          if (ulMatch) {
            if (listItems.length > 0 && listItems[0].ordered) {
              flushList(`list-pre-${segIdx}-${lineIdx}`);
            }
            listItems.push({ ordered: false, text: ulMatch[1] });
            return;
          }

          if (olMatch) {
            if (listItems.length > 0 && !listItems[0].ordered) {
              flushList(`list-pre-${segIdx}-${lineIdx}`);
            }
            listItems.push({ ordered: true, text: olMatch[1] });
            return;
          }

          flushList(`list-b-${segIdx}-${lineIdx}`);

          if (hMatch) {
            blocks.push(
              <p key={`h-${segIdx}-${lineIdx}`} className="pt-1 font-display text-[15.5px] font-semibold text-white">
                {renderInline(hMatch[1])}
              </p>
            );
            return;
          }

          blocks.push(
            <p key={`p-${segIdx}-${lineIdx}`} className="whitespace-pre-wrap">
              {renderInline(trimmed)}
            </p>
          );
        });

        flushList(`list-end-${segIdx}`);

        return <Fragment key={segIdx}>{blocks}</Fragment>;
      })}
    </div>
  );
}
