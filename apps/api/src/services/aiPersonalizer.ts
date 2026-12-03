import { renderTemplateString } from '@smartreach/shared';

export interface AiPersonalizeInput {
  campaignName: string;
  baseSubject: string;
  baseHtmlBody: string;
  contact: {
    email: string;
    firstName?: string;
    lastName?: string;
    customFields?: Record<string, string>;
  };
}

export interface AiPersonalizeResult {
  subject: string;
  openingLine: string;
  htmlBody: string;
  source: 'ai' | 'template_fallback';
  model?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildFallback(input: AiPersonalizeInput): AiPersonalizeResult {
  const { contact, baseSubject, baseHtmlBody } = input;
  const firstName = contact.firstName?.trim();
  const company = contact.customFields?.company?.trim();
  const jobTitle = (contact.customFields?.jobTitle ?? contact.customFields?.title)?.trim();

  let openingLine = firstName ? `Hi ${firstName},` : 'Hi there,';
  if (jobTitle && company) {
    openingLine += ` I noticed your work as ${jobTitle} at ${company} and wanted to reach out.`;
  } else if (company) {
    openingLine += ` I've been following ${company}'s work and wanted to connect.`;
  } else if (jobTitle) {
    openingLine += ` Given your role as ${jobTitle}, I thought this would be relevant.`;
  }

  const renderedSubject = renderTemplateString(baseSubject, contact, { escapeHtmlValues: false });
  const renderedBody = renderTemplateString(baseHtmlBody, contact, { escapeHtmlValues: true });
  const subject = company ? `${renderedSubject} — ${company}` : renderedSubject;

  return {
    subject,
    openingLine,
    htmlBody: `<p>${escapeHtml(openingLine)}</p>\n${renderedBody}`,
    source: 'template_fallback',
  };
}

export async function generatePersonalizedEmail(
  input: AiPersonalizeInput,
): Promise<AiPersonalizeResult> {
  const ollamaUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const ollamaModel = process.env.OLLAMA_MODEL || 'llama3.2';

  const { contact, baseSubject, baseHtmlBody } = input;
  const contactSummary = {
    firstName: contact.firstName ?? '',
    lastName: contact.lastName ?? '',
    email: contact.email,
    company: contact.customFields?.company ?? '',
    jobTitle: contact.customFields?.jobTitle ?? contact.customFields?.title ?? '',
    customFields: contact.customFields ?? {},
  };

  const prompt = [
    'You are an email personalization assistant. Return ONLY valid JSON with keys: "subject", "openingLine", "bodyText".',
    `Base Subject: ${baseSubject}`,
    `Base Body: ${baseHtmlBody.replace(/<[^>]+>/g, ' ').slice(0, 800)}`,
    `Contact: ${JSON.stringify(contactSummary)}`,
    'Keep it concise, professional, and tailored to the contact.',
  ].join('\n');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`${ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        prompt,
        format: 'json',
        stream: false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return buildFallback(input);
    }

    const data = (await res.json()) as { response?: string };
    if (!data.response) {
      return buildFallback(input);
    }

    const parsed = JSON.parse(data.response) as {
      subject?: string;
      openingLine?: string;
      bodyText?: string;
    };

    if (!parsed.subject || !parsed.bodyText) {
      return buildFallback(input);
    }

    const opening = parsed.openingLine?.trim() ?? '';
    const htmlBody = [
      opening ? `<p>${escapeHtml(opening)}</p>` : '',
      `<p>${escapeHtml(parsed.bodyText.trim()).replace(/\n+/g, '</p><p>')}</p>`,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      subject: parsed.subject.trim(),
      openingLine: opening,
      htmlBody,
      source: 'ai',
      model: ollamaModel,
    };
  } catch {
    return buildFallback(input);
  }
}
