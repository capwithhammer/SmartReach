export interface PersonalizationContact {
  email: string;
  firstName?: string;
  lastName?: string;
  customFields?: Record<string, string>;
}

const VARIABLE_PATTERN =
  /\{\{\s*([a-zA-Z0-9_.]+)(?:\s*\|\s*(?:"([^"]*)"|'([^']*)'|([^}]*)))?\s*\}\}/g;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveVariableValue(key: string, contact: PersonalizationContact): string | undefined {
  if (key === 'email') return contact.email;
  if (key === 'firstName') return contact.firstName;
  if (key === 'lastName') return contact.lastName;
  if (key.startsWith('custom.')) {
    const customKey = key.slice('custom.'.length);
    return contact.customFields?.[customKey];
  }
  return contact.customFields?.[key];
}

export function renderTemplateString(
  template: string,
  contact: PersonalizationContact,
  options?: { escapeHtmlValues?: boolean },
): string {
  const shouldEscape = options?.escapeHtmlValues ?? false;

  return template.replace(
    VARIABLE_PATTERN,
    (_match, key: string, dqFallback?: string, sqFallback?: string, rawFallback?: string) => {
      const resolved = resolveVariableValue(key, contact);
      const fallback = dqFallback ?? sqFallback ?? rawFallback?.trim() ?? '';
      const value = resolved !== undefined && resolved !== '' ? resolved : fallback;
      return shouldEscape ? escapeHtml(value) : value;
    },
  );
}
