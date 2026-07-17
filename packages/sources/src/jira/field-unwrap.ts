/**
 * Normalize Jira custom field / ADF / option values into plain text.
 */
export function unwrapFieldText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const t = value.trim();
    return t || null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((v) => unwrapFieldText(v))
      .filter((v): v is string => Boolean(v));
    if (parts.length === 0) return null;
    return parts.join("; ");
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    // ADF document
    if (obj.type === "doc" && Array.isArray(obj.content)) {
      const text = extractAdfText(obj).trim();
      return text || null;
    }
    if (typeof obj.value === "string") {
      const t = obj.value.trim();
      if (t) return t;
    }
    if (obj.value != null && typeof obj.value === "object") {
      const nested = unwrapFieldText(obj.value);
      if (nested) return nested;
    }
    if (typeof obj.name === "string") {
      const t = obj.name.trim();
      if (t) return t;
    }
    if (typeof obj.text === "string") {
      const t = obj.text.trim();
      if (t) return t;
    }
  }
  return null;
}

function extractAdfText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractAdfText).join("");
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    if (Array.isArray(obj.content)) {
      return obj.content.map(extractAdfText).join(obj.type === "paragraph" ? "\n" : "");
    }
  }
  return "";
}

export function getCustomField(
  fields: Record<string, unknown>,
  fieldId: string,
): unknown {
  return fields[fieldId];
}
