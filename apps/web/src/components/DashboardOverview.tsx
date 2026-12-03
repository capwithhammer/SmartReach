import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowUpRight, CheckCircle2, Mail, Plus, Send, Users } from 'lucide-react';
import { Badge, Button, Card, CardHeader, getStatusBadgeVariant } from './ui';

interface DashboardOverviewProps {
  apiBase: string;
  token: string;
  userName: string;
  onCreateCampaign: () => void;
  onNavigate: (tab: 'contacts' | 'campaigns' | 'analytics' | 'replies') => void;
}

interface OverviewData {
  summary: {
    totalCampaigns: number;
    totalRecipients: number;
    sent: number;
    delivered: number;
    failed: number;
    bounced: number;
    opened: number;
    clicked: number;
    openRate: number;
    clickRate: number;
  };
  campaigns: Array<{
    _id: string;
    name: string;
    status: string;
    createdAt: string;
    stats: {
      total: number;
      sent: number;
      delivered: number;
      failed: number;
      bounced: number;
    };
    openRate: number;
  }>;
}

interface ReplyPreview {
  _id: string;
  fromEmail: string;
  subject: string;
  receivedAt: string;
  isRead: boolean;
}

export function DashboardOverview({
  apiBase,
  token,
  userName,
  onCreateCampaign,
  onNavigate,
}: DashboardOverviewProps) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [totalContacts, setTotalContacts] = useState<number>(0);
  const [recentReplies, setRecentReplies] = useState<ReplyPreview[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [anaRes, contactsRes, repliesRes] = await Promise.all([
        fetch(`${apiBase}/api/v1/analytics/overview`, { headers }),
        fetch(`${apiBase}/api/v1/contacts?limit=1`, { headers }),
        fetch(`${apiBase}/api/v1/replies?limit=5`, { headers }),
      ]);

      if (anaRes.ok) {
        const anaJson = await anaRes.json();
        setOverview(anaJson.data);
      }
      if (contactsRes.ok) {
        const contactsJson = await contactsRes.json();
        setTotalContacts(contactsJson.meta?.total ?? 0);
      }
      if (repliesRes.ok) {
        const repliesJson = await repliesRes.json();
        setRecentReplies(repliesJson.data ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, token]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const summary = overview?.summary;
  const campaigns = overview?.campaigns ?? [];
  const deliveryRate =
    summary && summary.sent > 0 ? Math.round((summary.delivered / summary.sent) * 100) : 0;
  const maxBar = Math.max(1, ...campaigns.slice(0, 6).map((c) => c.stats.total));

  return (
    <div className="space-y-6">
      <Card className="p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#111827]">
            Welcome back, {userName}
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Live outreach metrics across your campaigns, contacts, and deliveries.
          </p>
        </div>
        <Button onClick={onCreateCampaign}>
          <Plus className="h-4 w-4" />
          Create Campaign
        </Button>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Campaigns
            </span>
            <span className="rounded-lg bg-emerald-50 p-2 text-[#10B981]">
              <Send className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#111827]">
            {loading ? '—' : (summary?.totalCampaigns ?? 0)}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#047857] hover:underline"
          >
            Manage campaigns <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Contacts
            </span>
            <span className="rounded-lg bg-slate-100 p-2 text-[#111827]">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#111827]">{loading ? '—' : totalContacts}</p>
          <button
            type="button"
            onClick={() => onNavigate('contacts')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#047857] hover:underline"
          >
            View audience <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Emails Sent
            </span>
            <span className="rounded-lg bg-slate-100 p-2 text-[#111827]">
              <Mail className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#111827]">
            {loading ? '—' : (summary?.sent ?? 0)}
          </p>
          <p className="mt-2 text-xs text-[#475569]">
            {summary?.failed ?? 0} failed • {summary?.bounced ?? 0} bounced
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Delivery Rate
            </span>
            <span className="rounded-lg bg-emerald-50 p-2 text-[#10B981]">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#111827]">
            {loading ? '—' : `${deliveryRate}%`}
          </p>
          <p className="mt-2 text-xs text-[#475569]">
            {summary?.delivered ?? 0} delivered • {summary?.openRate ?? 0}% open rate
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Campaign Performance"
            subtitle="Delivered vs. Sent vs. Failed/Bounced"
            action={
              <Button variant="secondary" size="sm" onClick={() => onNavigate('analytics')}>
                Full Analytics
              </Button>
            }
          />
          <div className="p-5">
            {campaigns.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#475569]">
                No campaigns yet. Create your first campaign to see performance metrics.
              </p>
            ) : (
              <div className="space-y-4">
                {campaigns.slice(0, 5).map((c) => {
                  const delivPct = Math.round((c.stats.delivered / maxBar) * 100);
                  const sentPct = Math.round((c.stats.sent / maxBar) * 100);
                  const failPct = Math.round(((c.stats.failed + c.stats.bounced) / maxBar) * 100);
                  return (
                    <div key={c._id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#111827]">{c.name}</span>
                        <span className="text-[#475569]">
                          {c.stats.delivered} delivered / {c.stats.sent} sent
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded bg-slate-100">
                        <div style={{ width: `${delivPct}%` }} className="bg-[#10B981]" />
                        <div
                          style={{ width: `${Math.max(0, sentPct - delivPct)}%` }}
                          className="bg-[#111827]"
                        />
                        <div style={{ width: `${failPct}%` }} className="bg-rose-500" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Recent Activity"
            action={<Activity className="h-4 w-4 text-[#10B981]" />}
          />
          <div className="p-5 space-y-3">
            {campaigns.slice(0, 3).map((c) => (
              <div
                key={c._id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#111827]">{c.name}</p>
                  <p className="text-[#475569]">
                    {new Date(c.createdAt).toLocaleDateString()} • {c.stats.total} recipients
                  </p>
                </div>
                <Badge variant={getStatusBadgeVariant(c.status)}>{c.status}</Badge>
              </div>
            ))}
            {recentReplies.slice(0, 2).map((r) => (
              <button
                key={r._id}
                type="button"
                onClick={() => onNavigate('replies')}
                className="w-full text-left rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs hover:bg-emerald-50 transition-colors"
              >
                <p className="font-semibold text-[#111827]">Reply: {r.subject}</p>
                <p className="text-[#475569]">From {r.fromEmail}</p>
              </button>
            ))}
            {campaigns.length === 0 && recentReplies.length === 0 && (
              <p className="py-6 text-center text-xs text-[#475569]">No recent activity.</p>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Recent Campaigns" />
        <div className="overflow-x-auto p-5">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] text-xs font-semibold uppercase text-[#475569]">
              <tr>
                <th className="py-2.5 pr-4">Campaign</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">Recipients</th>
                <th className="py-2.5 pr-4">Sent</th>
                <th className="py-2.5 pr-4">Delivered</th>
                <th className="py-2.5">Open Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {campaigns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#475569]">
                    No campaigns created yet.
                  </td>
                </tr>
              ) : (
                campaigns.slice(0, 6).map((c) => (
                  <tr key={c._id} className="hover:bg-[#F5F7FA] transition-colors">
                    <td className="py-3 pr-4 font-semibold text-[#111827]">{c.name}</td>
                    <td className="py-3 pr-4">
                      <Badge variant={getStatusBadgeVariant(c.status)}>{c.status}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-[#475569]">{c.stats.total}</td>
                    <td className="py-3 pr-4 text-[#475569]">{c.stats.sent}</td>
                    <td className="py-3 pr-4 text-[#475569]">{c.stats.delivered}</td>
                    <td className="py-3 font-medium text-[#111827]">{c.openRate}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
