import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Bell,
  FileText,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Send,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { AuthScreen } from './components/AuthScreen';
import { CampaignsPanel } from './components/CampaignsPanel';
import { DashboardOverview } from './components/DashboardOverview';
import { RepliesPanel } from './components/RepliesPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { TemplatesPanel } from './components/TemplatesPanel';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  FieldLabel,
  Input,
  Select,
  Textarea,
} from './components/ui';

interface HealthPayload {
  success: boolean;
  data?: {
    status: 'ok' | 'degraded';
    services: {
      api: 'up' | 'down';
      mongodb: 'up' | 'down';
      redis: 'up' | 'down';
    };
  };
}

interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: { id: string; name: string; email: string };
  workspace: { id: string; name: string };
}

interface Contact {
  _id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  tags: string[];
  createdAt: string;
}

interface ImportSummary {
  totalRows: number;
  created: number;
  updated: number;
  skippedDuplicates: number;
  invalidCount: number;
  invalidRows: Array<{ row: number; email: string; reason: string }>;
}

type NavTab =
  'dashboard' | 'contacts' | 'campaigns' | 'templates' | 'analytics' | 'replies' | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'campaigns', label: 'Campaigns', icon: Send },
  { id: 'templates', label: 'Templates', icon: FileText },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'replies', label: 'Replies', icon: Inbox },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function App() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalContacts, setTotalContacts] = useState(0);
  const [listError, setListError] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newTags, setNewTags] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [csvText, setCsvText] = useState('email,firstName,lastName,tags\n');
  const [importMode, setImportMode] = useState<'skip' | 'upsert'>('skip');
  const [importResult, setImportResult] = useState<ImportSummary | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/api/v1/health`)
      .then((res) => res.json() as Promise<HealthPayload>)
      .then((data) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  const loadContacts = useCallback(async () => {
    if (!session) return;
    setListError(null);
    const params = new URLSearchParams({ page: String(page), limit: '10' });
    if (search.trim()) params.set('q', search.trim());
    if (selectedTag) params.set('tag', selectedTag);

    const [contactsRes, tagsRes] = await Promise.all([
      fetch(`${API_BASE}/api/v1/contacts?${params.toString()}`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }),
      fetch(`${API_BASE}/api/v1/contacts/tags`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }),
    ]);

    const contactsJson = await contactsRes.json();
    const tagsJson = await tagsRes.json();
    if (!contactsRes.ok) {
      setListError(contactsJson?.error?.message ?? 'Failed to load contacts');
      return;
    }

    setContacts(contactsJson.data ?? []);
    setTotalPages(contactsJson.meta?.totalPages ?? 1);
    setTotalContacts(contactsJson.meta?.total ?? 0);
    if (tagsRes.ok) {
      setTags(tagsJson.data ?? []);
    }
  }, [session, page, search, selectedTag]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  // Silently rotate 15-minute access token every 12 minutes while signed in
  useEffect(() => {
    if (!session?.refreshToken) return;
    const interval = setInterval(
      async () => {
        try {
          const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: session.refreshToken }),
          });
          if (!res.ok) {
            setSession(null);
            return;
          }
          const json = await res.json();
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  accessToken: json.data.accessToken,
                  refreshToken: json.data.refreshToken,
                }
              : null,
          );
        } catch {
          // Keep current session on transient network error
        }
      },
      12 * 60 * 1000,
    );
    return () => clearInterval(interval);
  }, [session?.refreshToken]);

  async function handleSignOut() {
    if (session?.refreshToken) {
      await fetch(`${API_BASE}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      }).catch(() => undefined);
    }
    setSession(null);
  }

  async function handleSaveContact(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setListError(null);

    const parsedTags = newTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const url = editingId
      ? `${API_BASE}/api/v1/contacts/${editingId}`
      : `${API_BASE}/api/v1/contacts`;
    const method = editingId ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({
        email: newEmail,
        firstName: newFirstName || undefined,
        lastName: newLastName || undefined,
        tags: parsedTags,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setListError(json?.error?.message ?? 'Failed to save contact');
      return;
    }

    setNewEmail('');
    setNewFirstName('');
    setNewLastName('');
    setNewTags('');
    setEditingId(null);
    void loadContacts();
  }

  async function handleDelete(id: string) {
    if (!session) return;
    const res = await fetch(`${API_BASE}/api/v1/contacts/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    if (res.ok) {
      void loadContacts();
    }
  }

  async function handleCsvImport(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setListError(null);
    setImportResult(null);

    const res = await fetch(`${API_BASE}/api/v1/contacts/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({ csv: csvText, mode: importMode }),
    });
    const json = await res.json();
    if (!res.ok) {
      setListError(json?.error?.message ?? 'CSV import failed');
      return;
    }
    setImportResult(json.data);
    void loadContacts();
  }

  function startEdit(contact: Contact) {
    setEditingId(contact._id);
    setNewEmail(contact.email);
    setNewFirstName(contact.firstName ?? '');
    setNewLastName(contact.lastName ?? '');
    setNewTags(contact.tags.join(', '));
  }

  const services = health?.data?.services;

  if (!session) {
    return <AuthScreen apiBase={API_BASE} onAuthenticated={setSession} />;
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#111827] flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-[#E2E8F0] bg-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#10B981] text-white">
              <Send className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight text-[#111827]">SmartReach</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden rounded-lg p-1 text-[#475569] hover:text-[#111827]"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/40 ${
                  active
                    ? 'bg-emerald-50 text-[#047857] font-semibold border-l-2 border-[#10B981]'
                    : 'text-[#475569] font-medium hover:bg-[#F5F7FA] hover:text-[#111827]'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-[#10B981]' : 'text-[#475569]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#E2E8F0] p-4 space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] p-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-xs font-bold text-white">
              {session.user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#111827]">
                {session.workspace.name}
              </p>
              <p className="truncate text-[11px] text-[#475569]">{session.user.email}</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleSignOut()}
            className="w-full"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-6 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-[#E2E8F0] p-2 text-[#475569] hover:text-[#111827]"
              aria-label="Open sidebar"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <p className="text-[11px] font-medium text-[#475569]">
                {session.workspace.name} / {currentNav.label}
              </p>
              <h1 className="text-base font-bold text-[#111827]">{currentNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] px-3 h-9 focus-within:border-[#10B981] focus-within:bg-white">
              <Search className="h-3.5 w-3.5 text-[#475569]" />
              <input
                type="search"
                placeholder="Search contacts..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                  if (activeTab !== 'contacts') setActiveTab('contacts');
                }}
                className="w-44 bg-transparent text-xs text-[#111827] placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('replies')}
              title="Inbox / Replies"
              className="rounded-lg border border-[#E2E8F0] bg-white p-2 text-[#475569] hover:bg-[#F5F7FA] hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/40"
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#111827] text-xs font-bold text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/40"
              title={session.user.name}
            >
              {session.user.name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto space-y-6">
          {activeTab === 'dashboard' && (
            <DashboardOverview
              apiBase={API_BASE}
              token={session.accessToken}
              userName={session.user.name}
              onCreateCampaign={() => setActiveTab('campaigns')}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesPanel apiBase={API_BASE} token={session.accessToken} />
          )}

          {activeTab === 'campaigns' && (
            <CampaignsPanel apiBase={API_BASE} token={session.accessToken} />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsPanel apiBase={API_BASE} token={session.accessToken} />
          )}

          {activeTab === 'replies' && (
            <RepliesPanel apiBase={API_BASE} token={session.accessToken} />
          )}

          {activeTab === 'settings' && (
            <SettingsPanel user={session.user} workspace={session.workspace} services={services} />
          )}

          {activeTab === 'contacts' && (
            <>
              {listError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700">
                  {listError}
                </div>
              )}

              <div className="grid gap-6 md:grid-cols-2">
                <Card>
                  <CardHeader title={editingId ? 'Edit Contact' : 'Add Contact'} />
                  <form onSubmit={handleSaveContact} className="p-5 space-y-4">
                    <div>
                      <FieldLabel htmlFor="contact-email">Email *</FieldLabel>
                      <Input
                        id="contact-email"
                        type="email"
                        required
                        placeholder="contact@company.com"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <FieldLabel htmlFor="contact-first">First Name</FieldLabel>
                        <Input
                          id="contact-first"
                          type="text"
                          placeholder="Alex"
                          value={newFirstName}
                          onChange={(e) => setNewFirstName(e.target.value)}
                        />
                      </div>
                      <div>
                        <FieldLabel htmlFor="contact-last">Last Name</FieldLabel>
                        <Input
                          id="contact-last"
                          type="text"
                          placeholder="Rivera"
                          value={newLastName}
                          onChange={(e) => setNewLastName(e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <FieldLabel htmlFor="contact-tags">Tags (comma-separated)</FieldLabel>
                      <Input
                        id="contact-tags"
                        type="text"
                        placeholder="leads, saas"
                        value={newTags}
                        onChange={(e) => setNewTags(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit">{editingId ? 'Update' : 'Add Contact'}</Button>
                      {editingId && (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setEditingId(null);
                            setNewEmail('');
                            setNewFirstName('');
                            setNewLastName('');
                            setNewTags('');
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </form>
                </Card>

                <Card>
                  <CardHeader
                    title="CSV Import"
                    action={
                      <Select
                        value={importMode}
                        onChange={(e) => setImportMode(e.target.value as 'skip' | 'upsert')}
                        className="h-8 w-36 text-xs"
                      >
                        <option value="skip">Skip duplicates</option>
                        <option value="upsert">Upsert duplicates</option>
                      </Select>
                    }
                  />
                  <form onSubmit={handleCsvImport} className="p-5 space-y-4">
                    <div>
                      <FieldLabel htmlFor="csv-file">Upload CSV File</FieldLabel>
                      <input
                        id="csv-file"
                        type="file"
                        accept=".csv,text/csv"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void file.text().then(setCsvText);
                          }
                        }}
                        className="block w-full text-xs text-[#475569] file:mr-3 file:rounded-lg file:border file:border-[#E2E8F0] file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#111827] hover:file:bg-[#F5F7FA]"
                      />
                    </div>
                    <Textarea
                      rows={4}
                      value={csvText}
                      onChange={(e) => setCsvText(e.target.value)}
                      className="font-mono text-xs"
                    />
                    <Button type="submit">Import CSV</Button>
                    {importResult && (
                      <p className="text-xs font-medium text-[#047857]">
                        Created: {importResult.created} | Updated: {importResult.updated} | Skipped:{' '}
                        {importResult.skippedDuplicates} | Invalid: {importResult.invalidCount}
                      </p>
                    )}
                  </form>
                </Card>
              </div>

              <Card>
                <CardHeader
                  title={`Contacts (${totalContacts})`}
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Input
                        type="search"
                        placeholder="Search email or name..."
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                        className="h-9 w-48 text-xs"
                      />
                      <Select
                        value={selectedTag}
                        onChange={(e) => {
                          setSelectedTag(e.target.value);
                          setPage(1);
                        }}
                        className="h-9 w-36 text-xs"
                      >
                        <option value="">All tags</option>
                        {tags.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                    </div>
                  }
                />

                <div className="overflow-x-auto p-5">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#E2E8F0] text-xs font-semibold uppercase text-[#475569]">
                      <tr>
                        <th className="py-2.5 pr-4">Email</th>
                        <th className="py-2.5 pr-4">Name</th>
                        <th className="py-2.5 pr-4">Tags</th>
                        <th className="py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {contacts.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-[#475569]">
                            No contacts found.
                          </td>
                        </tr>
                      ) : (
                        contacts.map((c) => (
                          <tr key={c._id} className="hover:bg-[#F5F7FA] transition-colors">
                            <td className="py-3 pr-4 font-semibold text-[#111827]">{c.email}</td>
                            <td className="py-3 pr-4 text-[#475569]">
                              {[c.firstName, c.lastName].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex flex-wrap gap-1.5">
                                {c.tags.map((t) => (
                                  <Badge key={t} variant="neutral">
                                    {t}
                                  </Badge>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 text-right space-x-2">
                              <Button variant="secondary" size="sm" onClick={() => startEdit(c)}>
                                Edit
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => void handleDelete(c._id)}
                              >
                                Delete
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between border-t border-[#E2E8F0] px-5 py-3 text-xs text-[#475569]">
                  <span>
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </Card>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
