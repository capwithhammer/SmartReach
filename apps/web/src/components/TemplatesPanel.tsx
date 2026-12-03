import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, CardHeader, FieldLabel, Input, Textarea } from './ui';

interface Template {
  _id: string;
  name: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
}

interface TemplatesPanelProps {
  apiBase: string;
  token: string;
}

const VARIABLES = ['{{firstName}}', '{{lastName}}', '{{email}}'] as const;

export function TemplatesPanel({ apiBase, token }: TemplatesPanelProps) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [htmlBody, setHtmlBody] = useState('<p>Hi {{firstName | "there"}},</p>\n<p></p>');
  const [textBody, setTextBody] = useState('');
  const [preview, setPreview] = useState<{ subject: string; htmlBody: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    const res = await fetch(`${apiBase}/api/v1/templates`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (res.ok) {
      setTemplates(json.data ?? []);
    }
  }, [apiBase, token]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const url = editingId
      ? `${apiBase}/api/v1/templates/${editingId}`
      : `${apiBase}/api/v1/templates`;
    const res = await fetch(url, {
      method: editingId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name,
        subject,
        htmlBody,
        textBody: textBody.trim() || undefined,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to save template');
      return;
    }
    resetForm();
    void loadTemplates();
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setSubject('');
    setHtmlBody('<p>Hi {{firstName | "there"}},</p>\n<p></p>');
    setTextBody('');
    setPreview(null);
  }

  async function handleDelete(id: string) {
    const res = await fetch(`${apiBase}/api/v1/templates/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      void loadTemplates();
    }
  }

  async function handlePreview() {
    const res = await fetch(`${apiBase}/api/v1/templates/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        subject,
        htmlBody,
        contact: { email: 'alex@acme.io', firstName: 'Alex', lastName: 'Rivera' },
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setPreview(json.data);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader
          title={editingId ? 'Edit Template' : 'Create Reusable Template'}
          subtitle="Insert personalization variables into subject or HTML body"
          action={
            <div className="flex flex-wrap gap-1.5">
              {VARIABLES.map((v) => (
                <Button
                  key={v}
                  variant="secondary"
                  size="sm"
                  onClick={() => setHtmlBody((prev) => `${prev}${v}`)}
                  className="font-mono text-[11px]"
                >
                  {v}
                </Button>
              ))}
            </div>
          }
        />

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div>
            <FieldLabel htmlFor="tpl-name">Template Name</FieldLabel>
            <Input
              id="tpl-name"
              type="text"
              required
              placeholder="e.g. SaaS Introduction"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="tpl-subject">Email Subject</FieldLabel>
            <Input
              id="tpl-subject"
              type="text"
              required
              placeholder="Quick question, {{firstName}}"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="tpl-html">HTML Body</FieldLabel>
            <Textarea
              id="tpl-html"
              rows={6}
              required
              placeholder="<p>Hi {{firstName}},</p>"
              value={htmlBody}
              onChange={(e) => setHtmlBody(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <FieldLabel htmlFor="tpl-text">Plain Text Fallback (optional)</FieldLabel>
            <Textarea
              id="tpl-text"
              rows={2}
              placeholder="Hi {{firstName}},"
              value={textBody}
              onChange={(e) => setTextBody(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit">{editingId ? 'Update Template' : 'Save Template'}</Button>
            <Button variant="secondary" onClick={() => void handlePreview()}>
              Preview Personalization
            </Button>
            {editingId && (
              <Button variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            )}
          </div>

          {preview && (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs space-y-2">
              <p className="font-semibold text-[#111827]">Preview (Alex Rivera)</p>
              <p className="text-[#475569]">
                <strong className="text-[#111827]">Subject:</strong> {preview.subject}
              </p>
              <iframe
                title="Template Preview"
                sandbox=""
                srcDoc={preview.htmlBody}
                className="w-full h-32 rounded border border-[#E2E8F0] bg-white"
              />
            </div>
          )}
        </form>
      </Card>

      <Card>
        <CardHeader title={`Saved Templates (${templates.length})`} />
        <div className="p-5">
          {templates.length === 0 ? (
            <p className="text-sm text-[#475569] py-8 text-center">No templates yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {templates.map((tpl) => (
                <li key={tpl._id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111827] truncate">{tpl.name}</p>
                    <p className="text-xs text-[#475569] truncate">{tpl.subject}</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingId(tpl._id);
                        setName(tpl.name);
                        setSubject(tpl.subject);
                        setHtmlBody(tpl.htmlBody);
                        setTextBody(tpl.textBody ?? '');
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => void handleDelete(tpl._id)}>
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
