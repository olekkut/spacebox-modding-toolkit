// Tolerant loose-JSON parsing and round-trip serialization for Spacebox modding.
// Supports single-line (//) and multi-line (/* */) comments outside string literals,
// trailing commas in objects and arrays, UTF-8 BOM (\uFEFF), and custom dynamic parameter preservation.

/**
 * Parses loose JSON with comments, trailing commas, and optional UTF-8 BOM.
 * If rawText is invalid and a fallback is provided, returns the fallback instead of throwing.
 */
export function parseLooseJson<T = unknown>(rawText: string, fallback?: T): T {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    if (fallback !== undefined) return fallback;
    throw new SyntaxError('Unexpected end of JSON input');
  }

  try {
    // 1. Strip BOM if present
    let text = rawText.replace(/^\uFEFF/, '');

    // 2. Strip comments outside of strings
    let out = '';
    let inStr = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (inStr) {
        out += c;
        if (c === '\\') {
          // escaped character inside string
          i++;
          if (i < text.length) out += text[i]!;
        } else if (c === '"') {
          inStr = false;
        }
      } else if (c === '"') {
        inStr = true;
        out += c;
      } else if (c === '/' && text[i + 1] === '/') {
        // Line comment: skip until newline or EOF
        i += 2;
        while (i < text.length && text[i] !== '\n') {
          i++;
        }
        if (i < text.length && text[i] === '\n') {
          out += '\n';
        }
      } else if (c === '/' && text[i + 1] === '*') {
        // Block comment: skip until */ or EOF
        i += 2;
        while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
          i++;
        }
        if (i < text.length) {
          i++; // skip the '/' of '*/'
        }
      } else {
        out += c;
      }
    }

    // 3. Strip trailing commas before } or ] outside of strings
    let res = '';
    inStr = false;
    for (let i = 0; i < out.length; i++) {
      const c = out[i]!;
      if (inStr) {
        res += c;
        if (c === '\\') {
          i++;
          if (i < out.length) res += out[i]!;
        } else if (c === '"') {
          inStr = false;
        }
      } else if (c === '"') {
        inStr = true;
        res += c;
      } else if (c === ',') {
        // Look ahead past whitespace to see if next non-whitespace is } or ] or another comma
        let j = i + 1;
        while (j < out.length && /\s/.test(out[j]!)) {
          j++;
        }
        if (out[j] === '}' || out[j] === ']') {
          continue; // skip trailing comma
        }
        if (out[j] === ',') {
          // Consecutive commas outside strings: skip this one
          continue;
        }
        res += c;
      } else {
        res += c;
      }
    }

    return JSON.parse(res) as T;
  } catch (err) {
    if (fallback !== undefined) {
      return fallback;
    }
    throw err;
  }
}

/**
 * Serializes data with 2-space indentation and optional custom dynamic parameters.
 * Preserves custom parameters merged into the root object.
 */
export function serializeJson<T = unknown>(data: T, customParams?: Record<string, unknown>): string {
  let toSerialize: unknown = data;

  if (customParams && typeof customParams === 'object' && Object.keys(customParams).length > 0) {
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      toSerialize = { ...(data as Record<string, unknown>), ...customParams };
    }
  }

  return JSON.stringify(toSerialize, null, 2) + '\n';
}
