import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  FieldLabel,
  Input,
  Select,
  Textarea,
  getStatusBadgeVariant,
} from './ui';

interface Template {
  _id: string;
  name: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
}

interface Contact {
  _id: string;
  email: string;
  firstName?: string;
  lastName?: string;
}

interface Campaign {
  _id: string;
  name: string;
  senderName?: string;
  senderEmail?: string;
  replyToEmail?: string;
  templateId?: string;
  subjectSnapshot: string;
  htmlBodySnapshot: string;
  textBodySnapshot?: string;
  status: string;
  scheduledAt?: string;
  audienceFilter: {
    sendToAll: boolean;
    tags: string[];
    contactIds: string[];
  };
  stats: {
    total: number;
    sent?: number;
    delivered?: number;
    failed?: number;
    bounced?: number;
  };
}

interface CampaignsPanelProps {
  apiBase: string;
  token: string;
}

const VARIABLES = ['{{firstName}}', '{{lastName}}', '{{email}}'] as const;

export function CampaignsPanel({ apiBase, token }: CampaignsPanelProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [replyToEmail, setReplyToEmail] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState('');
  const [htmlBody, setHtmlBody] = useState('<p>Hi {{firstName | "there"}},</p>\n<p></p>');

  const [audienceMode, setAudienceMode] = useState<'all' | 'tags' | 'contacts'>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);

  const [preview, setPreview] = useState<{ subject: string; htmlBody: string } | null>(null);
  const [scheduleInputs, setScheduleInputs] = useState<Record<string, string>>({});
  const [aiCampaignId, setAiCampaignId] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [personalizedRecipients, setPersonalizedRecipients] = useState<
    Array<{
      _id: string;
      email: string;
      status: string;
      personalizedSubject?: string;
      personalizedHtmlBody?: string;
      personalizationSource?: 'ai' | 'template_fallback';
    }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const headers = { Authorization: `Bearer ${token}` };
    const [campRes, tplRes, tagRes, contactRes] = await Promise.all([
      fetch(`${apiBase}/api/v1/campaigns`, { headers }),
      fetch(`${apiBase}/api/v1/templates`, { headers }),
      fetch(`${apiBase}/api/v1/contacts/tags`, { headers }),
      fetch(`${apiBase}/api/v1/contacts?limit=100`, { headers }),
    ]);

    if (campRes.ok) setCampaigns((await campRes.json()).data ?? []);
    if (tplRes.ok) setTemplates((await tplRes.json()).data ?? []);
    if (tagRes.ok) setTags((await tagRes.json()).data ?? []);
    if (contactRes.ok) setContacts((await contactRes.json()).data ?? []);
  }, [apiBase, token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function applyTemplate(id: string) {
    setTemplateId(id);
    const tpl = templates.find((t) => t._id === id);
    if (tpl) {
      setSubject(tpl.subject);
      setHtmlBody(tpl.htmlBody);
    }
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setSenderName('');
    setSenderEmail('');
    setReplyToEmail('');
    setTemplateId('');
    setSubject('');
    setHtmlBody('<p>Hi {{firstName | "there"}},</p>\n<p></p>');
    setAudienceMode('all');
    setSelectedTags([]);
    setSelectedContactIds([]);
    setPreview(null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const audienceFilter =
      audienceMode === 'all'
        ? { sendToAll: true, tags: [], contactIds: [] }
        : audienceMode === 'tags'
          ? { sendToAll: false, tags: selectedTags, contactIds: [] }
          : { sendToAll: false, tags: [], contactIds: selectedContactIds };

    const url = editingId
      ? `${apiBase}/api/v1/campaigns/${editingId}`
      : `${apiBase}/api/v1/campaigns`;

    const res = await fetch(url, {
      method: editingId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name,
        senderName,
        senderEmail,
        replyToEmail: replyToEmail.trim() || undefined,
        templateId: templateId || undefined,
        subject,
        htmlBody,
        audienceFilter,
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to save campaign');
      return;
    }

    resetForm();
    void loadAll();
  }

  async function handleDelete(id: string) {
    const res = await fetch(`${apiBase}/api/v1/campaigns/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      void loadAll();
    }
  }

  async function handlePreview(campaignId: string) {
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });
    const json = await res.json();
    if (res.ok) {
      setPreview(json.data);
    }
  }

  async function handleSendNow(campaignId: string) {
    setError(null);
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to send campaign');
      return;
    }
    void loadAll();
  }

  async function handleSchedule(campaignId: string) {
    setError(null);
    const rawLocal = scheduleInputs[campaignId];
    if (!rawLocal) {
      setError('Select a future date and time to schedule');
      return;
    }
    const isoDate = new Date(rawLocal).toISOString();
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/schedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ scheduledAt: isoDate }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to schedule campaign');
      return;
    }
    void loadAll();
  }

  async function handleCancel(campaignId: string) {
    setError(null);
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to cancel campaign');
      return;
    }
    void loadAll();
  }

  async function loadPersonalizedRecipients(campaignId: string) {
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/personalized-recipients`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = await res.json();
      setPersonalizedRecipients(json.data ?? []);
      setAiCampaignId(campaignId);
    }
  }

  async function handleGenerateAi(campaignId: string) {
    setError(null);
    setAiStatus(null);
    setAiBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/ai-personalize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'AI personalization failed');
        return;
      }
      const d = json.data;
      setAiStatus(
        `Generated ${d.generatedCount} (AI: ${d.aiCount}, Template Fallback: ${d.fallbackCount}), Skipped: ${d.skippedCount}`,
      );
      await loadPersonalizedRecipients(campaignId);
    } finally {
      setAiBusy(false);
    }
  }

  async function handleSaveRecipientVariant(
    campaignId: string,
    recipientId: string,
    personalizedSubject: string,
    personalizedHtmlBody: string,
  ) {
    setError(null);
    const res = await fetch(`${apiBase}/api/v1/campaigns/${campaignId}/recipients/${recipientId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ personalizedSubject, personalizedHtmlBody }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to save personalized variant');
      return;
    }
    setAiStatus('Saved personalized variant.');
  }

  function startEdit(c: Campaign) {
    setEditingId(c._id);
    setName(c.name);
    setSenderName(c.senderName ?? '');
    setSenderEmail(c.senderEmail ?? '');
    setReplyToEmail(c.replyToEmail ?? '');
    setTemplateId(c.templateId ?? '');
    setSubject(c.subjectSnapshot);
    setHtmlBody(c.htmlBodySnapshot);
    if (c.audienceFilter.sendToAll) {
      setAudienceMode('all');
      setSelectedTags([]);
      setSelectedContactIds([]);
    } else if (c.audienceFilter.tags.length > 0) {
      setAudienceMode('tags');
      setSelectedTags(c.audienceFilter.tags);
      setSelectedContactIds([]);
    } else {
      setAudienceMode('contacts');
      setSelectedTags([]);
      setSelectedContactIds(c.audienceFilter.contactIds);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5 h-fit">
        <CardHeader
          title={editingId ? 'Edit Draft Campaign' : 'Create Draft Campaign'}
          action={
            <div className="flex flex-wrap gap-1">
              {VARIABLES.map((v) => (
                <Button
                  key={v}
                  variant="secondary"
                  size="sm"
                  onClick={() => setHtmlBody((prev) => `${prev}${v}`)}
                  className="font-mono text-[11px] h-7 px-2"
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
            <FieldLabel htmlFor="camp-name">Campaign Name</FieldLabel>
            <Input
              id="camp-name"
              type="text"
              required
              placeholder="e.g. Q4 Product Outreach"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="camp-sender-name">Sender Name</FieldLabel>
              <Input
                id="camp-sender-name"
                type="text"
                required
                placeholder="SmartReach"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="camp-sender-email">Sender Email</FieldLabel>
              <Input
                id="camp-sender-email"
                type="email"
                required
                placeholder="hello@domain.com"
                value={senderEmail}
                onChange={(e) => setSenderEmail(e.target.value)}
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="camp-reply-to">Reply-To Email (optional)</FieldLabel>
            <Input
              id="camp-reply-to"
              type="email"
              placeholder="replies@domain.com"
              value={replyToEmail}
              onChange={(e) => setReplyToEmail(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="camp-template">Template (optional)</FieldLabel>
            <Select
              id="camp-template"
              value={templateId}
              onChange={(e) => applyTemplate(e.target.value)}
            >
              <option value="">Load from reusable template...</option>
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <FieldLabel htmlFor="camp-subject">Email Subject</FieldLabel>
            <Input
              id="camp-subject"
              type="text"
              required
              placeholder="Quick question, {{firstName}}"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="camp-body">Email HTML Body</FieldLabel>
            <Textarea
              id="camp-body"
              rows={5}
              required
              placeholder="<p>Hi {{firstName}},</p>"
              value={htmlBody}
              onChange={(e) => setHtmlBody(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-[#111827]">Recipients</p>
            <div className="flex flex-wrap gap-4 text-xs font-medium text-[#475569]">
              {(
                [
                  ['all', 'All Contacts'],
                  ['tags', 'Filter by Tags'],
                  ['contacts', 'Select Contacts'],
                ] as const
              ).map(([val, label]) => (
                <label key={val} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="audienceMode"
                    checked={audienceMode === val}
                    onChange={() => setAudienceMode(val)}
                    className="text-[#10B981] focus:ring-[#10B981]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {audienceMode === 'tags' && (
              <div className="flex flex-wrap gap-2 pt-1">
                {tags.length === 0 ? (
                  <span className="text-xs text-[#475569]">No tags available yet.</span>
                ) : (
                  tags.map((t) => {
                    const checked = selectedTags.includes(t);
                    return (
                      <label
                        key={t}
                        className="flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs text-[#111827] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedTags((prev) =>
                              checked ? prev.filter((x) => x !== t) : [...prev, t],
                            )
                          }
                          className="rounded text-[#10B981] focus:ring-[#10B981]"
                        />
                        <span>{t}</span>
                      </label>
                    );
                  })
                )}
              </div>
            )}

            {audienceMode === 'contacts' && (
              <div className="max-h-32 overflow-y-auto space-y-1.5 pt-1">
                {contacts.length === 0 ? (
                  <span className="text-xs text-[#475569]">No contacts available yet.</span>
                ) : (
                  contacts.map((c) => {
                    const checked = selectedContactIds.includes(c._id);
                    return (
                      <label
                        key={c._id}
                        className="flex items-center gap-2 text-xs text-[#111827] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedContactIds((prev) =>
                              checked ? prev.filter((x) => x !== c._id) : [...prev, c._id],
                            )
                          }
                          className="rounded text-[#10B981] focus:ring-[#10B981]"
                        />
                        <span>{c.email}</span>
                      </label>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <Button type="submit">{editingId ? 'Update Draft' : 'Save Draft'}</Button>
            {editingId && (
              <Button variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </Card>

      <Card className="lg:col-span-7 h-fit">
        <CardHeader title={`Campaigns (${campaigns.length})`} />
        <div className="p-5 space-y-4">
          {campaigns.length === 0 ? (
            <p className="text-sm text-[#475569] py-8 text-center">No campaigns created yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {campaigns.map((c) => (
                <li key={c._id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111827]">{c.name}</p>
                      <p className="mt-0.5 text-xs text-[#475569]">
                        Subject: {c.subjectSnapshot} • Total: {c.stats.total} • Sent:{' '}
                        {c.stats.sent ?? 0} • Failed: {c.stats.failed ?? 0}
                      </p>
                      {c.scheduledAt && (
                        <p className="mt-1 text-xs font-medium text-[#047857]">
                          Scheduled: {new Date(c.scheduledAt).toLocaleString()}
                        </p>
                      )}
                    </div>
                    <Badge variant={getStatusBadgeVariant(c.status)}>{c.status}</Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void handlePreview(c._id)}>
                      Preview
                    </Button>
                    {c.status === 'draft' && (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => startEdit(c)}>
                          Edit
                        </Button>
                        <Button size="sm" onClick={() => void handleSendNow(c._id)}>
                          Send Now
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={aiBusy}
                          onClick={() => void handleGenerateAi(c._id)}
                        >
                          {aiBusy ? 'Generating...' : 'Generate with AI'}
                        </Button>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="datetime-local"
                            value={scheduleInputs[c._id] ?? ''}
                            onChange={(e) =>
                              setScheduleInputs((prev) => ({ ...prev, [c._id]: e.target.value }))
                            }
                            className="h-8 w-44 px-2 text-xs"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleSchedule(c._id)}
                          >
                            Schedule
                          </Button>
                        </div>
                      </>
                    )}
                    {(c.status === 'scheduled' || c.status === 'queued') && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCancel(c._id)}
                      >
                        Cancel
                      </Button>
                    )}
                    <Button variant="danger" size="sm" onClick={() => void handleDelete(c._id)}>
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {preview && (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-3.5 text-xs space-y-2">
              <p className="font-semibold text-[#111827]">Rendered Campaign Preview</p>
              <p className="text-[#475569]">
                <strong className="text-[#111827]">Subject:</strong> {preview.subject}
              </p>
              <iframe
                title="Campaign Preview"
                sandbox=""
                srcDoc={preview.htmlBody}
                className="w-full h-32 rounded border border-[#E2E8F0] bg-white"
              />
            </div>
          )}

          {aiStatus && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-[#047857]">
              {aiStatus}
            </div>
          )}

          {aiCampaignId && personalizedRecipients.length > 0 && (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#111827]">
                  Personalized Variants ({personalizedRecipients.length})
                </p>
                <Button variant="ghost" size="sm" onClick={() => setAiCampaignId(null)}>
                  Close
                </Button>
              </div>
              <div className="space-y-3 max-h-72 overflow-y-auto">
                {personalizedRecipients.map((r) => (
                  <div
                    key={r._id}
                    className="rounded-lg border border-[#E2E8F0] bg-white p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">{r.email}</span>
                      <Badge variant={r.personalizationSource === 'ai' ? 'success' : 'neutral'}>
                        {r.personalizationSource === 'ai' ? 'AI (Ollama)' : 'Template Fallback'}
                      </Badge>
                    </div>
                    <Input
                      type="text"
                      value={r.personalizedSubject ?? ''}
                      onChange={(e) =>
                        setPersonalizedRecipients((prev) =>
                          prev.map((item) =>
                            item._id === r._id
                              ? { ...item, personalizedSubject: e.target.value }
                              : item,
                          ),
                        )
                      }
                      className="h-8 text-xs"
                    />
                    <Textarea
                      rows={3}
                      value={r.personalizedHtmlBody ?? ''}
                      onChange={(e) =>
                        setPersonalizedRecipients((prev) =>
                          prev.map((item) =>
                            item._id === r._id
                              ? { ...item, personalizedHtmlBody: e.target.value }
                              : item,
                          ),
                        )
                      }
                      className="font-mono text-[11px]"
                    />
                    <Button
                      size="sm"
                      onClick={() =>
                        void handleSaveRecipientVariant(
                          aiCampaignId,
                          r._id,
                          r.personalizedSubject ?? '',
                          r.personalizedHtmlBody ?? '',
                        )
                      }
                    >
                      Save Variant
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
