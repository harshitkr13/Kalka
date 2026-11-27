import React from 'react';

/**
 * Validates href / media URLs to safe web protocols (http, https, mailto, or relative `/`).
 * Rejects control characters, protocol-relative `//`, backslash `/\` redirects, javascript:, data:, vbscript:, and malformed URLs.
 */
export function sanitizeMarkdownUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  if (/[\u0000-\u001F\u007F]/.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    const pathPart = trimmed.split(/[?#]/)[0] || '';
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || pathPart.includes('\\')) {
      return null;
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInlineTokens(text: string, keyPrefix: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  // Matches: [label](url), **bold**, *italic*, `code`
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        const safeHref = sanitizeMarkdownUrl(href);
        if (safeHref) {
          const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
          tokens.push(
            <a
              key={key}
              href={safeHref}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              className="text-navy font-medium underline decoration-gold/70 underline-offset-2 hover:text-gold-dark transition-colors"
            >
              {label}
            </a>
          );
        } else {
          tokens.push(label);
        }
      } else {
        tokens.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key} className="font-semibold text-navy">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-slate-100 text-navy font-mono text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

/**
 * Zero-dependency, XSS-safe Markdown renderer producing pure React elements.
 * Raw HTML tags are never parsed or injected; any literal HTML is escaped by React.
 */
export const SafeMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const normalized = content.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="border-slate-200 my-6" />);
      i++;
      continue;
    }

    // Headings (# to #### -> rendered as h2/h3/h4 to preserve single page H1)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      if (level <= 2) {
        blocks.push(
          <h2 key={`h-${i}`} className="font-serif text-2xl font-semibold text-navy pt-2">
            {renderInlineTokens(headingText, `h-${i}`)}
          </h2>
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={`h-${i}`} className="font-serif text-xl font-semibold text-navy pt-1">
            {renderInlineTokens(headingText, `h-${i}`)}
          </h3>
        );
      } else {
        blocks.push(
          <h4 key={`h-${i}`} className="font-serif text-lg font-semibold text-navy">
            {renderInlineTokens(headingText, `h-${i}`)}
          </h4>
        );
      }
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="p-6 border-l-4 border-gold bg-slate-50 rounded-r text-navy font-serif italic text-lg leading-relaxed"
        >
          {renderInlineTokens(quoteLines.join(' '), `bq-${i}`)}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-6 space-y-2 text-base sm:text-lg text-slate-700 font-light">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineTokens(item, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-6 space-y-2 text-base sm:text-lg text-slate-700 font-light">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineTokens(item, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|>\s?|[-*+]\s+|\d+\.\s+|(-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-base sm:text-lg text-slate-700 leading-relaxed font-light">
        {renderInlineTokens(paraLines.join(' '), `p-${i}`)}
      </p>
    );
  }

  return <div className="space-y-5">{blocks}</div>;
};
