import { Badge, Card, CardHeader, getStatusBadgeVariant } from './ui';

interface SettingsPanelProps {
  user: { name: string; email: string };
  workspace: { id: string; name: string };
  services?: {
    api: 'up' | 'down';
    mongodb: 'up' | 'down';
    redis: 'up' | 'down';
  };
}

export function SettingsPanel({ user, workspace, services }: SettingsPanelProps) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader title="Workspace & Account" subtitle="Active tenant profile" />
        <dl className="p-5 space-y-3 text-sm">
          <div className="flex justify-between border-b border-slate-100 pb-2.5">
            <dt className="text-[#475569]">Workspace</dt>
            <dd className="font-semibold text-[#111827]">{workspace.name}</dd>
          </div>
          <div className="flex justify-between border-b border-slate-100 pb-2.5">
            <dt className="text-[#475569]">Owner</dt>
            <dd className="font-semibold text-[#111827]">{user.name}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#475569]">Email</dt>
            <dd className="font-semibold text-[#111827]">{user.email}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <CardHeader title="System Health" subtitle="Connected backend services" />
        <div className="p-5">
          {!services ? (
            <p className="text-sm text-[#475569]">Checking backend services...</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {(['api', 'mongodb', 'redis'] as const).map((name) => (
                <li
                  key={name}
                  className="flex items-center justify-between border-b border-slate-100 pb-2.5 last:border-0 last:pb-0"
                >
                  <span className="capitalize font-medium text-[#111827]">{name}</span>
                  <Badge variant={getStatusBadgeVariant(services[name])}>{services[name]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
