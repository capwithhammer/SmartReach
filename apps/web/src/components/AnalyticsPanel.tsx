import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, CardHeader, Input, Select, getStatusBadgeVariant } from './ui';

interface AnalyticsSummary {
  totalCampaigns: number;
  totalRecipients: number;
  sent: number;
  delivered: number;
  failed: number;
  bounced: number;
  complained: number;
  opened: number;
  clicked: number;
  openRate: number;
  clickRate: number;
}

interface CampaignRow {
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
    complained: number;
    opened: number;
    clicked: number;
  };
  openRate: number;
  clickRate: number;
}

interface RecipientDetail {
  _id: string;
  email: string;
  status: string;
  attempts: number;
  sentAt?: string;
  deliveredAt?: string;
  openCount: number;
  clickCount: number;
  lastError?: string;
}

interface AnalyticsPanelProps {
  apiBase: string;
  token: string;
}

export function AnalyticsPanel({ apiBase, token }: AnalyticsPanelProps) {
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<RecipientDetail[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);

    const res = await fetch(`${apiBase}/api/v1/analytics/overview?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to load analytics');
      return;
    }
    setSummary(json.data.summary);
    setCampaigns(json.data.campaigns ?? []);
  }, [apiBase, token, statusFilter, fromDate, toDate]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function loadRecipients(campaignId: string) {
    setSelectedCampaign(campaignId);
    const res = await fetch(`${apiBase}/api/v1/analytics/campaigns/${campaignId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = await res.json();
      setRecipients(json.data.recipients ?? []);
    }
  }

  const maxBar = Math.max(1, ...campaigns.map((c) => c.stats.total));

  return (
    <div className="space-y-6">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-[#111827]">Campaign Analytics</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-40 h-9 text-xs"
          >
            <option value="">All Statuses</option>
            {['draft', 'scheduled', 'queued', 'sending', 'completed', 'failed', 'cancelled'].map(
              (s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ),
            )}
          </Select>
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-36 h-9 text-xs"
          />
          <span className="text-[#475569]">to</span>
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-36 h-9 text-xs"
          />
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: 'Total Recipients', value: summary.totalRecipients },
            { label: 'Sent (Accepted)', value: summary.sent },
            { label: 'Delivered (Webhook)', value: summary.delivered },
            { label: 'Failed', value: summary.failed },
            { label: 'Bounced', value: summary.bounced },
            { label: 'Complaints', value: summary.complained },
            { label: 'Opens', value: `${summary.opened} (${summary.openRate}%)` },
            { label: 'Clicks', value: `${summary.clicked} (${summary.clickRate}%)` },
          ].map((kpi) => (
            <Card key={kpi.label} className="p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                {kpi.label}
              </p>
              <p className="text-xl font-bold text-[#111827]">{kpi.value}</p>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader
          title="Campaign Performance"
          subtitle="Click a campaign row to inspect recipient-level delivery status"
        />
        <div className="p-5">
          {campaigns.length === 0 ? (
            <p className="text-sm text-[#475569] py-6 text-center">No matching campaigns.</p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const sentPct = Math.round((c.stats.sent / maxBar) * 100);
                const delivPct = Math.round((c.stats.delivered / maxBar) * 100);
                const failPct = Math.round(((c.stats.failed + c.stats.bounced) / maxBar) * 100);

                return (
                  <div
                    key={c._id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void loadRecipients(c._id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') void loadRecipients(c._id);
                    }}
                    className={`cursor-pointer rounded-lg border p-3.5 transition-colors ${
                      selectedCampaign === c._id
                        ? 'border-[#10B981] bg-emerald-50/40'
                        : 'border-[#E2E8F0] bg-[#F5F7FA] hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#111827]">{c.name}</span>
                        <Badge variant={getStatusBadgeVariant(c.status)}>{c.status}</Badge>
                      </div>
                      <span className="text-[#475569]">
                        Sent: {c.stats.sent} • Delivered: {c.stats.delivered} • Failed:{' '}
                        {c.stats.failed} • Open: {c.openRate}% • Click: {c.clickRate}%
                      </span>
                    </div>
                    <div className="mt-2.5 h-2 w-full rounded bg-slate-200 overflow-hidden flex">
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

      {selectedCampaign && (
        <Card>
          <CardHeader
            title={`Recipient Delivery Status (${recipients.length})`}
            action={
              <Button variant="ghost" size="sm" onClick={() => setSelectedCampaign(null)}>
                Close
              </Button>
            }
          />
          <div className="overflow-x-auto p-5">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] font-semibold uppercase text-[#475569]">
                <tr>
                  <th className="py-2.5 pr-3">Email</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Attempts</th>
                  <th className="py-2.5 pr-3">Opens</th>
                  <th className="py-2.5 pr-3">Clicks</th>
                  <th className="py-2.5">Details / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recipients.map((r) => (
                  <tr key={r._id} className="hover:bg-[#F5F7FA]">
                    <td className="py-2.5 pr-3 font-medium text-[#111827]">{r.email}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={getStatusBadgeVariant(r.status)}>{r.status}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-[#475569]">{r.attempts}</td>
                    <td className="py-2.5 pr-3 text-[#475569]">{r.openCount}</td>
                    <td className="py-2.5 pr-3 text-[#475569]">{r.clickCount}</td>
                    <td className="py-2.5 text-rose-700">{r.lastError || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
