import { useEffect, useState, useCallback } from 'react';
import {
  AlertTriangle,
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle,
  Clock,
  Zap,
  Activity,
  RotateCcw,
  Cpu,
  Thermometer,
  Filter,
  X,
  ChevronDown,
  MapPin,
  Shield,
  AlertCircle,
} from 'lucide-react';
import {
  getEquipmentFaultAlerts,
  getAllEquipmentFaultAlerts,
  getEquipmentFaultStats,
  resolveEquipmentFaultAlert,
  type EquipmentFaultAlert,
  type EquipmentFaultStats,
} from '../../services/api';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const FAULT_TYPE_META: Record<string, { label: string; icon: React.ElementType; color: string; bg: string }> = {
  DEVICE_OFFLINE:      { label: 'Hors ligne',       icon: WifiOff,       color: 'text-red-400',    bg: 'border-red-300' },
  NO_MQTT_RESPONSE:    { label: 'Pas de réponse',   icon: Wifi,          color: 'text-orange-400', bg: 'border-orange-300' },
  RAPID_CYCLING:       { label: 'Cycles rapides',   icon: RotateCcw,     color: 'text-yellow-400', bg: 'border-yellow-300' },
  COMMAND_TIMEOUT:     { label: 'Timeout cmd',      icon: Clock,         color: 'text-amber-400',  bg: 'border-amber-300' },
  OVERCURRENT:         { label: 'Surintensité',     icon: Zap,           color: 'text-red-400',    bg: 'border-red-300' },
  SENSOR_DRIFT:        { label: 'Dérive capteur',   icon: Thermometer,   color: 'text-blue-400',   bg: 'border-blue-300' },
  HEARTBEAT_MISSING:   { label: 'Heartbeat absent', icon: Activity,      color: 'text-purple-400', bg: 'border-purple-300' },
  HARDWARE_FAULT:      { label: 'Défaut matériel',  icon: Cpu,           color: 'text-red-400',    bg: 'border-red-300' },
};

const SEVERITY_META: Record<string, { label: string; dot: string; badge: string }> = {
  critical: { label: 'Critique',  dot: 'bg-red-500',    badge: 'bg-red-500/15 text-red-400 border border-red-500/30' },
  warning:  { label: 'Attention', dot: 'bg-yellow-400', badge: 'bg-yellow-500/15 text-yellow-400 border border-yellow-500/30' },
  info:     { label: 'Info',      dot: 'bg-blue-400',   badge: 'bg-blue-500/15 text-blue-400 border border-blue-500/30' },
};

function getTypeMeta(type: string) {
  return FAULT_TYPE_META[type] ?? {
    label: type,
    icon: AlertTriangle,
    color: 'text-zinc-400',
    bg: 'bg-zinc-800/50 border-zinc-700/50',
  };
}

function formatElapsed(ts: string) {
  const diff = Date.now() - new Date(ts).getTime();
  const min  = Math.floor(diff / 60_000);
  if (min < 60) return `il y a ${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `il y a ${hr}h`;
  return `il y a ${Math.floor(hr / 24)}j`;
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, color }: { label: string; value: number; sub?: string; color: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
      <p className="text-xs text-zinc-500 uppercase tracking-widest mb-1">{label}</p>
      <p className={`text-3xl font-bold ${color}`}>{value}</p>
      {sub && <p className="text-xs text-zinc-500 mt-1">{sub}</p>}
    </div>
  );
}

// ─── Alert Card ───────────────────────────────────────────────────────────────

function AlertCard({
  alert,
  onResolve,
  resolving,
}: {
  alert: EquipmentFaultAlert;
  onResolve: (id: number) => void;
  resolving: boolean;
}) {
  const meta = getTypeMeta(alert.type);
  const sevMeta = SEVERITY_META[alert.severity] ?? SEVERITY_META.info;
  const Icon = meta.icon;

  return (
    <div
      className={`
        relative rounded-2xl border p-5 transition-all duration-300
        ${alert.resolved
          ? 'bg-white border-gray-300 opacity-70'
          : `bg-white shadow-sm ${meta.bg}`
        }
      `}
    >
      {/* Severity pulse dot */}
      {!alert.resolved && alert.severity === 'critical' && (
        <span className="absolute top-4 right-4">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
          </span>
        </span>
      )}

      {/* Header */}
      <div className="flex items-start gap-3 mb-3">
        <div className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center bg-gray-100">
          <Icon className={`w-4 h-4 ${meta.color}`} />
        </div>
        <div className="flex-1 min-w-0">
       
          <div className="flex items-center gap-2 mt-1">
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${sevMeta.badge}`}>
              {sevMeta.label}
            </span>
            <span className="text-xs text-zinc-500">{meta.label}</span>
          </div>
        </div>
      </div>

      {/* Message */}
      <div className="mb-3 text-sm space-y-1">
  <div>
    <strong>Équipement :</strong> {alert.deviceName}
  </div>

  <div>
    <strong>Pièce :</strong> {alert.roomLongName}
  </div>

  <div>
    <strong>ID Pièce :</strong> {alert.roomGlobalId}
  </div>

  <div className="text-gray-700 mt-2">
    {alert.message}
  </div>
</div>

      {/* Footer meta */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3 text-xs text-gray-500">
          {(alert.room || alert.roomLong) && (
            <span className="flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              {alert.roomLong ?? alert.room}
            </span>
          )}
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {formatElapsed(alert.timestamp)}
          </span>
          <span className="font-mono text-zinc-600">0x{alert.unicast.toString(16).toUpperCase()}</span>
        </div>

        {!alert.resolved ? (
          <button
            onClick={() => onResolve(alert.id)}
            disabled={resolving}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 transition-all disabled:opacity-50"
          >
            <CheckCircle className="w-3.5 h-3.5" />
            Résoudre
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-xs text-green-500">
            <CheckCircle className="w-3.5 h-3.5" />
            Résolu
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Main View ────────────────────────────────────────────────────────────────

type FilterSeverity = 'all' | 'critical' | 'warning' | 'info';
type FilterStatus   = 'active' | 'all';

export function EquipmentFaultsView() {
  const [alerts, setAlerts]         = useState<EquipmentFaultAlert[]>([]);
  const [stats, setStats]           = useState<EquipmentFaultStats | null>(null);
  const [isLoading, setIsLoading]   = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [resolving, setResolving]   = useState<Set<number>>(new Set());
  const [filterSev, setFilterSev]   = useState<FilterSeverity>('all');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('active');
  const [filterType, setFilterType] = useState<string>('all');
  const [showResolved, setShowResolved] = useState(false);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [alertsRes, statsRes] = await Promise.all([
        filterStatus === 'active' ? getEquipmentFaultAlerts() : getAllEquipmentFaultAlerts(),
        getEquipmentFaultStats(),
      ]);
      setAlerts(alertsRes.alerts);
      setStats(statsRes);
    } catch {
      setError('Impossible de joindre le service de détection (port 3000)');
    } finally {
      setIsLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    fetchData();
    const id = window.setInterval(fetchData, 10_000);
    return () => window.clearInterval(id);
  }, [fetchData]);

  const handleResolve = async (id: number) => {
    setResolving(prev => new Set(prev).add(id));
    try {
      await resolveEquipmentFaultAlert(id);
      await fetchData();
    } finally {
      setResolving(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  };

  // Apply filters
  const allTypes = Array.from(new Set(alerts.map(a => a.type)));
  const filtered = alerts.filter(a => {
    if (filterSev !== 'all' && a.severity !== filterSev) return false;
    if (filterType !== 'all' && a.type !== filterType) return false;
    return true;
  });

  const criticalCount = stats?.bySeverity.critical ?? 0;
  const warningCount  = stats?.bySeverity.warning  ?? 0;

  return (
    <div className="soft-page p-8 space-y-6 min-h-full">

      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-8 h-8 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center">
              <Shield className="w-4 h-4 text-red-400" />
            </div>
            <h2 className="text-2xl font-bold text-white">Pannes Équipements</h2>
            {criticalCount > 0 && (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-xs font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                {criticalCount} critique{criticalCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <p className="text-zinc-500 text-sm ml-11">Détection temps réel via MQTT — WaveOn BLE Mesh</p>
        </div>
        <button
          onClick={fetchData}
          className="flex items-center gap-2 px-4 py-2 bg-zinc-800/50 hover:bg-zinc-700/50 text-white rounded-xl text-sm transition-all border border-zinc-700/50"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {/* ── Error banner ── */}
      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total actives"   value={stats?.active   ?? 0} color="text-white" />
        <StatCard label="Critiques"       value={criticalCount}        color="text-red-400" sub="Intervention urgente" />
        <StatCard label="Avertissements"  value={warningCount}         color="text-yellow-400" />
        <StatCard label="Résolues"        value={stats?.resolved ?? 0} color="text-green-400" sub="Ce cycle" />
      </div>

      {/* ── By-type breakdown ── */}
      {stats?.byType && Object.keys(stats.byType).length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {Object.entries(stats.byType).map(([type, count]) => {
            const m = getTypeMeta(type);
            const Icon = m.icon;
            return (
              <button
                key={type}
                onClick={() => setFilterType(filterType === type ? 'all' : type)}
                className={`
                  flex items-center gap-3 p-3 rounded-xl border text-left transition-all
                  ${filterType === type
                    ? `${m.bg} ${m.color}`
                    : 'bg-zinc-900/30 border-zinc-800/50 text-zinc-400 hover:border-zinc-700/60'
                  }
                `}
              >
                <Icon className={`w-4 h-4 flex-shrink-0 ${filterType === type ? m.color : ''}`} />
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{m.label}</p>
                  <p className={`text-lg font-bold ${filterType === type ? m.color : 'text-white'}`}>{count as number}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Filters row ── */}
<div className="flex items-center gap-3 flex-wrap">

  {/* Status filter */}
  

  {/* Severity filter */}
  <div className="flex items-center gap-1 p-1 bg-white rounded-xl border border-gray-200 shadow-sm">
    {(['all', 'critical', 'warning', 'info'] as FilterSeverity[]).map(sev => (
      <button
        key={sev}
        onClick={() => setFilterSev(sev)}
        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
          filterSev === sev
            ? 'bg-gray-200 text-gray-900 border border-gray-300'
            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        }`}
      >
        {sev === 'all'
          ? 'Toutes'
          : SEVERITY_META[sev]?.label ?? sev}
      </button>
    ))}
  </div>

  {/* Reset filters */}
  {(filterSev !== 'all' || filterType !== 'all') && (
    <button
      onClick={() => {
        setFilterSev('all');
        setFilterType('all');
      }}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-100 border border-gray-200 shadow-sm transition-all"
    >
      <X className="w-3 h-3" />
      Effacer filtres
    </button>
  )}

  {/* Alert count */}
  <span className="ml-auto text-xs text-gray-500 font-medium">
    {filtered.length} alerte{filtered.length !== 1 ? 's' : ''}
  </span>
</div>

      {/* ── Alert Grid ── */}
      {isLoading && alerts.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-zinc-900/30 rounded-2xl border border-zinc-800/50 p-5 animate-pulse space-y-3">
              <div className="flex gap-3">
                <div className="w-9 h-9 rounded-xl bg-zinc-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-zinc-800 rounded w-2/3" />
                  <div className="h-3 bg-zinc-800 rounded w-1/3" />
                </div>
              </div>
              <div className="h-3 bg-zinc-800 rounded" />
              <div className="h-3 bg-zinc-800 rounded w-5/6" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-14 h-14 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center mb-4">
            <CheckCircle className="w-7 h-7 text-green-500" />
          </div>
          <p className="text-white font-semibold mb-1">Aucune panne détectée</p>
          <p className="text-zinc-500 text-sm">Tous les équipements fonctionnent normalement</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(alert => (
            <AlertCard
              key={alert.id}
              alert={alert}
              onResolve={handleResolve}
              resolving={resolving.has(alert.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}