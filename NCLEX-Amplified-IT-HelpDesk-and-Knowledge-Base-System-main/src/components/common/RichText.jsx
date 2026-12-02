import React from 'react';
import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'div',
  'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'kbd',
  'li', 'mark', 'ol', 'p', 'pre', 's', 'span', 'strong', 'sub', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'
];

const ALLOWED_ATTR = [
  'colspan', 'href', 'rel', 'rowspan', 'scope', 'start', 'style', 'target', 'title'
];

DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName !== 'style') return;
  const fontSize = data.attrValue.match(/^\s*font-size\s*:\s*(8|10|12|14|16|18|24|32)px\s*;?\s*$/i);
  if (!fontSize) {
    data.keepAttr = false;
    return;
  }
  data.attrValue = `font-size: ${fontSize[1]}px`;
});

const escapeHtml = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const containsHtmlElements = (value) => {
  const parsed = new DOMParser().parseFromString(value, 'text/html');
  return [...parsed.body.childNodes].some((node) => node.nodeType === Node.ELEMENT_NODE);
};

const plainTextToHtml = (value) => value
  .split(/\n{2,}/)
  .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
  .join('');

export const sanitizeRichText = (content) => {
  const value = String(content ?? '');
  if (!value) return '';
  const html = containsHtmlElements(value) ? value : plainTextToHtml(value);
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false
  });
};

export function RichText({ content, as: Element = 'div', className }) {
  return (
    <Element
      className={className}
      dangerouslySetInnerHTML={{ __html: sanitizeRichText(content) }}
    />
  );
}