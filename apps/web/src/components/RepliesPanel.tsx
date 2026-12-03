import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card } from './ui';

interface ReplyItem {
  _id: string;
  fromEmail: string;
  toEmail?: string;
  subject: string;
  textBody?: string;
  htmlBody?: string;
  isRead: boolean;
  receivedAt: string;
  contactId?: { email: string; firstName?: string; lastName?: string };
  campaignId?: { name: string };
}

interface RepliesPanelProps {
  apiBase: string;
  token: string;
}

export function RepliesPanel({ apiBase, token }: RepliesPanelProps) {
  const [replies, setReplies] = useState<ReplyItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReplies = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (unreadOnly) params.set('unreadOnly', 'true');

    const res = await fetch(`${apiBase}/api/v1/replies?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to load replies');
      return;
    }
    setReplies(json.data ?? []);
    setUnreadCount(json.meta?.unreadCount ?? 0);
  }, [apiBase, token, unreadOnly]);

  useEffect(() => {
    void loadReplies();
  }, [loadReplies]);

  async function toggleRead(reply: ReplyItem) {
    const res = await fetch(`${apiBase}/api/v1/replies/${reply._id}/read`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isRead: !reply.isRead }),
    });
    if (res.ok) {
      void loadReplies();
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#111827]">
            Inbox / Replies ({unreadCount} unread)
          </h2>
          <p className="text-xs text-[#475569]">
            Captures inbound replies when Resend Inbound (<code>email.received</code> webhook + MX
            subdomain) is configured.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="h-4 w-4 rounded border-[#E2E8F0] text-[#10B981] focus:ring-[#10B981]"
          />
          <span>Unread only</span>
        </label>
      </Card>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      <Card className="p-5">
        {replies.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#475569]">No replies received yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {replies.map((r) => (
              <li key={r._id} className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm ${
                          r.isRead ? 'font-medium text-[#475569]' : 'font-semibold text-[#111827]'
                        }`}
                      >
                        {r.subject}
                      </span>
                      {!r.isRead && <Badge variant="success">Unread</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-[#475569]">
                      From: {r.fromEmail}
                      {r.campaignId?.name ? ` • Campaign: ${r.campaignId.name}` : ''} •{' '}
                      {new Date(r.receivedAt).toLocaleString()}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => void toggleRead(r)}>
                    {r.isRead ? 'Mark Unread' : 'Mark Read'}
                  </Button>
                </div>
                <p className="whitespace-pre-wrap rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs text-[#111827]">
                  {r.textBody || '(No plain-text content)'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
