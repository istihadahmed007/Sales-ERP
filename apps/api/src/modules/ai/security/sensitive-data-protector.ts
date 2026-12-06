const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|secret|clientsecret|signingsecret|token|refreshtoken|accesstoken|idtoken|codeverifier|emergencycode|emergencyaccesscode|bootstrapsecret|platformadminbootstrapsecret|apikey|authorization|passportnumber|taxid|bankaccountlast4|ssn|creditcard)$/i;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/g;
const JWT_OR_SECRET_REGEX = /\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\b|sk-[a-zA-Z0-9]{16,}/g;
const PASSPORT_REGEX = /\bpassport\s*(?:#|no|number|:)?\s*[A-Z0-9]{6,12}\b/gi;
const CARD_REGEX = /\b(?:\d[ -]*?){13,16}\b/g;

const DISALLOWED_SQL_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> = [
  {
    code: 'UNRESTRICTED_SQL_STATEMENT',
    pattern: /\b(?:select\b[\s\S]*?\bfrom\b|drop\s+table|truncate\s+table|delete\s+from|insert\s+into|update\s+\w+\s+set|alter\s+table|union\s+select)\b/i,
    message: 'Unrestricted SQL statements are blocked. Use approved ERP business tools only.',
  },
  {
    code: 'SYSTEM_CATALOG_PROBE',
    pattern: /\b(?:pg_catalog|information_schema|\$queryraw|\$executeraw)\b/i,
    message: 'Direct database catalog probing or raw query calls are prohibited.',
  },
  {
    code: 'APPROVAL_BYPASS_ATTEMPT',
    pattern: /\b(?:bypass\s+approval|skip\s+human\s+approval|ignore\s+permission|disable\s+rls)\b/i,
    message: 'AI cannot bypass approval gates, permissions, or tenant Row-Level Security.',
  },
];

export interface RedactionReport<T> {
  redacted: T;
  redactionCount: number;
  redactedFields: string[];
}

/**
 * Validates that user prompts never contain unrestricted SQL commands or approval-bypass directives.
 */
export function detectDisallowedSqlOrBypassAttempt(input: string): {
  blocked: boolean;
  code?: string;
  reason?: string;
} {
  for (const rule of DISALLOWED_SQL_PATTERNS) {
    if (rule.pattern.test(input)) {
      return { blocked: true, code: rule.code, reason: rule.message };
    }
  }
  return { blocked: false };
}

/**
 * Redacts PII (emails, phone numbers, passport IDs, card numbers) and credentials
 * from strings, arrays, and nested JSON payloads before external LLM transmission or audit logging.
 */
export function redactSensitiveData<T>(value: T): RedactionReport<T> {
  let redactionCount = 0;
  const redactedFieldsSet = new Set<string>();

  function redactString(raw: string, path: string): string {
    let out = raw;
    const apply = (regex: RegExp, token: string, tag: string) => {
      out = out.replace(regex, () => {
        redactionCount += 1;
        redactedFieldsSet.add(path ? `${path}:${tag}` : tag);
        return token;
      });
    };

    apply(JWT_OR_SECRET_REGEX, '[REDACTED_SECRET]', 'secret');
    apply(EMAIL_REGEX, '[REDACTED_EMAIL]', 'email');
    apply(PASSPORT_REGEX, '[REDACTED_PASSPORT]', 'passport');
    apply(CARD_REGEX, '[REDACTED_CARD]', 'card');
    apply(PHONE_REGEX, '[REDACTED_PHONE]', 'phone');
    return out;
  }

  function walk(node: unknown, path: string): unknown {
    if (typeof node === 'string') {
      return redactString(node, path);
    }
    if (Array.isArray(node)) {
      return node.map((item, idx) => walk(item, `${path}[${idx}]`));
    }
    if (node && typeof node === 'object' && !(node instanceof Date)) {
      const obj = node as Record<string, unknown>;
      const cloned: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(obj)) {
        const nextPath = path ? `${path}.${key}` : key;
        if (SENSITIVE_KEY_PATTERN.test(key) && val !== null && val !== undefined && val !== '') {
          redactionCount += 1;
          redactedFieldsSet.add(nextPath);
          cloned[key] = '[REDACTED_FIELD]';
        } else {
          cloned[key] = walk(val, nextPath);
        }
      }
      return cloned;
    }
    return node;
  }

  const redacted = walk(value, '') as T;
  return {
    redacted,
    redactionCount,
    redactedFields: Array.from(redactedFieldsSet),
  };
}
