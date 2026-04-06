/**
 * HTML sanitization utility to prevent XSS attacks.
 * Uses the browser's built-in DOMParser to strip dangerous tags and attributes.
 */

// Tags that are allowed in formatted messages
const ALLOWED_TAGS = new Set([
  "b", "strong", "i", "em", "u", "s", "strike", "del",
  "a", "code", "pre", "blockquote", "ul", "ol", "li",
  "p", "br", "hr", "sub", "sup", "span", "img",
])

// Attributes that are allowed
const ALLOWED_ATTRS = new Set([
  "href", "title", "class", "alt", "src", "target", "rel",
])

// Dangerous protocols that should be stripped from href/src
const DANGEROUS_PROTOCOLS = [
  "javascript:", "data:", "vbscript:", "blob:",
]

// Dangerous tags that must be completely removed
const DANGEROUS_TAGS = new Set([
  "script", "iframe", "object", "embed", "form", "input",
  "button", "select", "textarea", "link", "meta", "style",
  "svg", "math", "base", "frame", "frameset", "applet",
])

/**
 * Sanitize HTML string to prevent XSS attacks.
 * Removes all dangerous tags, attributes, and protocols.
 */
export function sanitizeHtml(html: string): string {
  // Use DOMParser to parse HTML
  const parser = new DOMParser()
  const doc = parser.parseFromString(`<body>${html}</body>`, "text/html")

  function sanitizeNode(node: Node): void {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element

      // Remove dangerous tags entirely
      const tagName = el.tagName.toLowerCase()
      if (DANGEROUS_TAGS.has(tagName)) {
        if (el.parentNode) el.parentNode.removeChild(el)
        return
      }

      // Remove all non-allowed attributes
      for (let i = el.attributes.length - 1; i >= 0; i--) {
        const attr = el.attributes[i]
        const attrName = attr.name.toLowerCase()
        const attrValue = attr.value.toLowerCase()

        if (!ALLOWED_ATTRS.has(attrName)) {
          el.removeAttribute(attr.name)
        } else if (attrName === "href" || attrName === "src") {
          // Remove dangerous protocols
          for (const proc of DANGEROUS_PROTOCOLS) {
            if (attrValue.startsWith(proc)) {
              el.removeAttribute(attr.name)
              break
            }
          }
        }

        // Remove event handlers (onclick, onload, etc.)
        if (attrName.startsWith("on")) {
          el.removeAttribute(attr.name)
        }
      }

      // Recursively sanitize children
      for (let i = el.childNodes.length - 1; i >= 0; i--) {
        sanitizeNode(el.childNodes[i])
      }
    } else if (node.nodeType === Node.TEXT_NODE) {
      // Text nodes are safe
    } else if (node.nodeType === Node.COMMENT_NODE) {
      // Remove comments
      if (node.parentNode) node.parentNode.removeChild(node)
    }
  }

  // Sanitize all nodes
  for (let i = doc.body.childNodes.length - 1; i >= 0; i--) {
    sanitizeNode(doc.body.childNodes[i])
  }

  return doc.body.innerHTML
}

/**
 * Escape HTML entities to prevent injection.
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
}
