/**
 * DigitalTwinServicesView.tsx — fichier unique corrigé
 * MappingSection intégrée directement (pas de fichier séparé)
 */

import {
  Building2, Upload, Cpu, Network, Database, CheckCircle,
  AlertTriangle, Loader2, FileCode, Layers3, Activity, Map,
  ChevronRight, ChevronDown, ChevronUp, X, Wifi, WifiOff,
  RefreshCw, Download, Eye, EyeOff, Plug, Search,
} from 'lucide-react';
import { useState, useCallback, useRef, useMemo } from 'react';
import {
  uploadIFC, getIFCSpaces,
  connectIoT, getAllDevices, disconnectIoT,
  createMapping, getAllMappings, deleteMappingById, exportMappingJSON,
  type IFCParseResult, type IFCSpace,
  type IoTSession, type IoTSensor,
  type MappingEntry, type MappingCreate,
} from '../../services/api';

// ─── Constantes partagées ─────────────────────────────────────────────────────

const SENSOR_TYPE_COLORS: Record<string, string> = {
  'Température':          'text-amber-400  bg-amber-500/10  border-amber-500/20',
  'Humidité':             'text-purple-400 bg-purple-500/10 border-purple-500/20',
  'Présence/Occupation':  'text-blue-400   bg-blue-500/10   border-blue-500/20',
  'Comptage énergie/eau': 'text-green-400  bg-green-500/10  border-green-500/20',
  'Luminosité':           'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
};

const TYPE_CONFIG: Record<string, { color: string; dot: string; label: string }> = {
  'Température':          { color: 'text-amber-400   bg-amber-500/10   border-amber-500/25',  dot: 'bg-amber-400',  label: '🌡️  Température'  },
  'Humidité':             { color: 'text-purple-400  bg-purple-500/10  border-purple-500/25', dot: 'bg-purple-400', label: '💧 Humidité'       },
  'Présence/Occupation':  { color: 'text-blue-400    bg-blue-500/10    border-blue-500/25',   dot: 'bg-blue-400',   label: '👁️  Présence'      },
  'Luminosité':           { color: 'text-yellow-400  bg-yellow-500/10  border-yellow-500/25', dot: 'bg-yellow-400', label: '☀️  Luminosité'    },
  'Comptage énergie/eau': { color: 'text-green-400   bg-green-500/10   border-green-500/25',  dot: 'bg-green-400',  label: '⚡ Énergie / Eau' },
};
const TYPE_ORDER = ['Température', 'Humidité', 'Présence/Occupation', 'Luminosité', 'Comptage énergie/eau'];

// ─── Utilitaires partagés ─────────────────────────────────────────────────────

function sensorDot(types: string[]) {
  return TYPE_CONFIG[types?.[0]]?.dot ?? 'bg-zinc-500';
}

function SensorPill({ type }: { type: string }) {
  const cls = SENSOR_TYPE_COLORS[type] ?? 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cls}`}>
      {type}
    </span>
  );
}

function ErrorBanner({ msg, onClose }: { msg: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-red-400 text-xs">
      <AlertTriangle className="w-4 h-4 flex-shrink-0" />
      <span className="flex-1">{msg}</span>
      <button onClick={onClose}><X className="w-3.5 h-3.5" /></button>
    </div>
  );
}

// ─── Section IFC ──────────────────────────────────────────────────────────────

function IFCSection({ onSpacesLoaded }: {
  onSpacesLoaded: (result: IFCParseResult, spaces: IFCSpace[]) => void;
}) {
  const [file,     setFile]     = useState<File | null>(null);
  const [result,   setResult]   = useState<IFCParseResult | null>(null);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState<string | null>(null);
  const [showTree, setShowTree] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = (f: File) => {
    if (!f.name.endsWith('.ifc')) { setError('Seuls les fichiers .ifc sont acceptés.'); return; }
    setFile(f); setError(null); setResult(null);
  };

  const handleParse = useCallback(async () => {
    if (!file) return;
    setLoading(true); setError(null);
    try {
      const r = await uploadIFC(file);
      setResult(r);
      const sp = await getIFCSpaces(r.session_id);
      onSpacesLoaded(r, sp);
      setShowTree(true);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [file, onSpacesLoaded]);

  const handleReset = () => {
    setFile(null); setResult(null); setError(null); setShowTree(false);
    onSpacesLoaded(
      { session_id: '', schema: '', original_filename: '', summary: { storeys: 0, spaces: 0, equipment: 0 }, hierarchy: { project: { project_name: '', global_id: '' }, levels: [] } },
      []
    );
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="bg-zinc-900/30 border border-zinc-800/50 rounded-2xl p-6 backdrop-blur-xl hover:border-zinc-700/50 transition-all space-y-4">
      <div className="flex items-center justify-between">
        <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-500 to-cyan-500">
          <FileCode className="w-6 h-6 text-white" />
        </div>
        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 text-green-400 text-xs">
          <CheckCircle className="w-3 h-3" /> Online · :8001
        </div>
      </div>
      <h3 className="text-white text-xl font-semibold">IFC Parser Service</h3>
      <p className="text-zinc-400 text-sm leading-relaxed">
        Importer et analyser les fichiers IFC BIM du bâtiment afin d'extraire les étages, espaces et équipements.
      </p>
      <div className="space-y-1.5">
        {['Upload de fichiers IFC', 'Analyse BIM', 'Extraction des équipements', 'Visualisation hiérarchique'].map(f => (
          <div key={f} className="flex items-center gap-2 text-sm text-zinc-300">
            <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" /> {f}
          </div>
        ))}
      </div>

      {error && <ErrorBanner msg={error} onClose={() => setError(null)} />}

      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); }}
        onClick={() => inputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
          dragging ? 'border-blue-500/60 bg-blue-500/5'
          : result  ? 'border-green-500/40 bg-green-500/5'
          : file    ? 'border-blue-500/30 bg-blue-500/5'
          : 'border-zinc-700/60 hover:border-zinc-600 hover:bg-zinc-800/20'
        }`}
      >
        <input ref={inputRef} type="file" accept=".ifc" className="hidden"
          onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }} />
        <Building2 className={`w-7 h-7 mx-auto mb-2 ${result ? 'text-green-400' : file ? 'text-blue-400' : 'text-zinc-600'}`} />
        <p className="text-sm font-medium text-zinc-300">
          {result ? `✓ ${file!.name}` : file ? file.name : 'Glisser un fichier .ifc ici'}
        </p>
        <p className="text-xs text-zinc-600 mt-1">
          {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : 'ou cliquer pour parcourir'}
        </p>
      </div>

      <div className="space-y-2">
        <label className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl bg-blue-500 hover:bg-blue-600 text-white cursor-pointer transition-all text-sm font-medium">
          <Upload className="w-4 h-4" /> Importer un fichier IFC
          <input type="file" accept=".ifc" className="hidden"
            onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }} />
        </label>
        <button onClick={handleParse} disabled={!file || loading}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-zinc-800/50 hover:bg-zinc-700/50 text-white transition-all text-sm disabled:opacity-40 disabled:cursor-not-allowed">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
          {loading ? 'Analyse en cours…' : 'Analyser le modèle BIM'}
        </button>
        {result && (
          <button onClick={handleReset}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-zinc-800/30 text-zinc-500 hover:text-zinc-300 text-xs transition-all">
            <RefreshCw className="w-3.5 h-3.5" /> Réinitialiser
          </button>
        )}
      </div>

      {result && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[{ label: 'Étages', value: result.summary.storeys }, { label: 'Espaces', value: result.summary.spaces }, { label: 'Équip.', value: result.summary.equipment }].map(s => (
              <div key={s.label} className="bg-zinc-900/50 border border-zinc-800/50 rounded-xl p-2.5 text-center">
                <p className="text-xs text-zinc-500">{s.label}</p>
                <p className="text-lg font-bold text-white">{s.value}</p>
              </div>
            ))}
          </div>
          <button onClick={() => setShowTree(v => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-800/40 text-zinc-400 hover:text-zinc-200 text-xs transition-all">
            <span className="flex items-center gap-1.5">
              {showTree ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showTree ? 'Masquer la hiérarchie' : 'Afficher la hiérarchie'}
            </span>
            <ChevronRight className={`w-3.5 h-3.5 transition-transform ${showTree ? 'rotate-90' : ''}`} />
          </button>
          {showTree && (
            <div className="bg-zinc-900/50 border border-zinc-800/40 rounded-xl p-3 font-mono text-xs space-y-1 max-h-48 overflow-y-auto">
              <div className="text-blue-400 font-semibold mb-1">▸ {result.hierarchy.project.project_name}</div>
              {result.hierarchy.levels.map((level, i) => (
                <div key={i}>
                  <div className="text-zinc-300 pl-3">
                    {i < result.hierarchy.levels.length - 1 ? '├' : '└'} {level.name}
                    {level.elevation_m !== undefined && (
                      <span className="text-zinc-600 ml-1">({level.elevation_m >= 0 ? '+' : ''}{level.elevation_m}m)</span>
                    )}
                  </div>
                  {level.spaces.map((sp, j) => (
                    <div key={j} className="text-zinc-500 pl-7 text-[10px]">
                      {j < level.spaces.length - 1 ? '├' : '└'} {sp.name}
                      {sp.area_m2 && <span className="text-zinc-700 ml-1">· {sp.area_m2.toFixed(1)}m²</span>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            <span className="font-mono text-blue-400/70 bg-blue-500/8 border border-blue-500/15 rounded px-1.5 py-0.5">{result.session_id}</span>
            <span>session active</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Section IoT ──────────────────────────────────────────────────────────────

function IoTSection({ onSensorsLoaded }: { onSensorsLoaded: (s: IoTSession, sensors: IoTSensor[]) => void }) {
  const [session,  setSession]  = useState<IoTSession | null>(null);
  const [sensors,  setSensors]  = useState<IoTSensor[]>([]);
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error,    setError]    = useState<string | null>(null);

  const handleConnect = async () => {
    if (!email || !password) { setError('Email et mot de passe requis.'); return; }
    setLoading(true); setError(null);
    try {
      const s = await connectIoT(email, password);
      setSession(s); setShowForm(false);
      const devs = await getAllDevices(s.session_id);
      setSensors(devs); onSensorsLoaded(s, devs);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  };

  const handleRefresh = async () => {
    if (!session) return;
    setFetching(true);
    try {
      const devs = await getAllDevices(session.session_id);
      setSensors(devs); onSensorsLoaded(session, devs);
    } catch (e) { setError((e as Error).message); }
    finally { setFetching(false); }
  };

  const handleDisconnect = async () => {
    if (session) await disconnectIoT(session.session_id).catch(() => {});
    setSession(null); setSensors([]); setEmail(''); setPassword('');
    onSensorsLoaded({ session_id: '', id_client: 0, id_user: 0 }, []);
  };

  return (
    <div className="bg-zinc-900/30 border border-zinc-800/50 rounded-2xl p-6 backdrop-blur-xl hover:border-zinc-700/50 transition-all space-y-4">
      <div className="flex items-center justify-between">
        <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-500 to-pink-500">
          <Cpu className="w-6 h-6 text-white" />
        </div>
        <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs ${session ? 'bg-green-500/10 text-green-400' : 'bg-zinc-800/50 text-zinc-500'}`}>
          {session ? <><CheckCircle className="w-3 h-3" /> Connecté · :8002</> : <>:8002</>}
        </div>
      </div>
      <h3 className="text-white text-xl font-semibold">IoT Connector Service</h3>
      <p className="text-zinc-400 text-sm leading-relaxed">
        Connexion temps réel avec les capteurs IoT WaveOn pour surveiller les données du bâtiment.
      </p>
      <div className="space-y-1.5">
        {['Capteurs temps réel', 'Monitoring', "Détection d'anomalies"].map(f => (
          <div key={f} className="flex items-center gap-2 text-sm text-zinc-300">
            <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" /> {f}
          </div>
        ))}
      </div>

      {error && <ErrorBanner msg={error} onClose={() => setError(null)} />}

      {showForm && !session && (
        <div className="bg-white border border-gray-300 rounded-xl p-4 space-y-3 shadow-sm">
          <div>
            <label className="block text-[10px] text-gray-500 uppercase tracking-widest mb-1">Email WaveOn</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="user@waveon.tn"
              className="w-full bg-gray-100 border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-gray-500 transition-colors" />
          </div>
          <div>
            <label className="block text-[10px] text-gray-500 uppercase tracking-widest mb-1">Mot de passe</label>
            <div className="relative">
              <input type={showPass ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleConnect()} placeholder="••••••••"
                className="w-full bg-gray-100 border border-gray-300 rounded-lg px-3 py-2 pr-9 text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-gray-500 transition-colors" />
              <button onClick={() => setShowPass(v => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700">
                {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleConnect} disabled={loading}
              className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-purple-500 hover:bg-purple-600 text-white text-sm transition-all disabled:opacity-40">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />}
              {loading ? 'Connexion…' : 'Se connecter'}
            </button>
            <button onClick={() => { setShowForm(false); setError(null); }}
              className="px-3 py-2 rounded-lg bg-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-300 text-sm transition-all">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {!session ? (
          <button onClick={() => setShowForm(v => !v)}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-purple-500 hover:bg-purple-600 text-white transition-all text-sm font-medium">
            <Wifi className="w-4 h-4" />
            {showForm ? 'Masquer le formulaire' : 'Se connecter à WaveOn'}
          </button>
        ) : (
          <>
            <div className="flex items-center gap-2 bg-green-500/8 border border-green-500/20 rounded-xl px-3 py-2.5">
              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-green-400 font-medium">Session active</p>
                <p className="text-[10px] text-zinc-500 font-mono truncate">{session.session_id}</p>
              </div>
              <button onClick={handleRefresh} disabled={fetching} className="text-zinc-500 hover:text-zinc-300 transition-colors">
                <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <button onClick={handleDisconnect}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 text-red-400 text-sm transition-all">
              <WifiOff className="w-4 h-4" /> Déconnecter
            </button>
          </>
        )}

        {session && sensors.length > 0 && (
          <div className="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
            <p className="text-[10px] text-gray-500 uppercase tracking-widest px-0.5">{sensors.length} équipements détectés</p>
            {sensors.map(s => (
              <div key={s.id} className="flex items-center gap-2.5 bg-white border border-gray-300 rounded-xl px-3 py-2.5 shadow-sm">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${s.sensor_types?.length ? 'bg-green-500 shadow-[0_0_6px_rgba(34,197,94,0.7)]' : 'bg-gray-400'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-900 truncate font-medium">{s.device_name}</p>
                  <div className="flex gap-1 mt-0.5 flex-wrap">
                    {s.sensor_types.slice(0, 2).map(t => <SensorPill key={t} type={t} />)}
                  </div>
                </div>
                <span className="text-[10px] font-mono text-gray-500 flex-shrink-0">{s.unicast}</span>
              </div>
            ))}
          </div>
        )}
        {session && sensors.length === 0 && !fetching && (
          <p className="text-center text-xs text-zinc-600 py-4">Aucun équipement trouvé.</p>
        )}
      </div>
    </div>
  );
}

// ─── Mapping : sous-composants ────────────────────────────────────────────────

// Dans MappingSensorRow — remplace le contenu actuel par :
function MappingSensorRow({ sensor, selected, onToggle }: {
  sensor: IoTSensor; selected: boolean; onToggle: () => void;
}) {
  const cfg = TYPE_CONFIG[sensor.sensor_types?.[0] ?? ''];
  const dot = cfg?.dot ?? 'bg-zinc-500';

  return (
    <button onClick={onToggle}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
        selected
          ? 'border-green-500/50 bg-green-500/8 shadow-[0_0_0_1px_rgba(34,197,94,0.15)]'
          : 'border-zinc-800/60 bg-zinc-900/30 hover:border-zinc-700 hover:bg-zinc-800/20'
      }`}>
      
      {/* Dot couleur type */}
      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${dot}`} />

      {/* Unicast — info la plus importante */}
      <code className={`text-xs font-mono w-14 flex-shrink-0 ${selected ? 'text-green-300' : 'text-zinc-300'}`}>
        {sensor.unicast ?? '—'}
      </code>

      {/* PID label */}
      <span className="text-[10px] text-zinc-500 font-mono w-28 flex-shrink-0 truncate">
        {sensor.pid_label ?? sensor.sensor_type ?? '—'}
      </span>

      {/* Nom device (secondaire) */}
      <span className={`text-xs flex-1 truncate ${selected ? 'text-green-300 font-medium' : 'text-zinc-400'}`}>
        {sensor.device_name}
      </span>

      {selected && <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />}
    </button>
  );
}

function MappingSensorGroup({ type, sensors, selectedIds, onToggle }: {
  type: string; sensors: IoTSensor[]; selectedIds: Set<string>; onToggle: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const cfg = TYPE_CONFIG[type];
  const selectedCount = sensors.filter(s => selectedIds.has(s.id)).length;
  return (
    <div className="space-y-1">
      <button onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-800/30 transition-all">
        <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cfg?.color ?? 'text-zinc-400 bg-zinc-800/40 border-zinc-700/40'}`}>
          {cfg?.label ?? type} <span className="opacity-60">({sensors.length})</span>
        </span>
        {selectedCount > 0 && <span className="text-[10px] text-green-400 font-semibold ml-auto mr-1">{selectedCount} sél.</span>}
        {open ? <ChevronUp className="w-3 h-3 text-zinc-600 flex-shrink-0" /> : <ChevronDown className="w-3 h-3 text-zinc-600 flex-shrink-0" />}
      </button>
      {open && (
        <div className="space-y-1 pl-2">
          {sensors.map(s => (
            <MappingSensorRow key={s.id} sensor={s} selected={selectedIds.has(s.id)} onToggle={() => onToggle(s.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function MappingPreview({ space, sensors, selectedIds }: {
  space: IFCSpace; sensors: IoTSensor[]; selectedIds: Set<string>;
}) {
  const selected = sensors.filter(s => selectedIds.has(s.id));
  if (selected.length === 0) return null;
  return (
    <div className="bg-white border border-zinc-200 rounded-xl p-3 space-y-2 shadow-sm">
  <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase tracking-widest">
    <Eye className="w-3 h-3" /> Preview mapping
  </div>

  <div className="flex items-center gap-2">
    <span className="text-xs font-semibold text-zinc-900 truncate">
      {space.name}
    </span>
    {space.storey && (
      <span className="text-[10px] text-zinc-500">
        · {space.storey.name}
      </span>
    )}
  </div>

  <div className="flex flex-wrap gap-1.5">
    {selected.map(s => {
      const dot =
        TYPE_CONFIG[s.sensor_types?.[0] ?? ""]?.dot ?? "bg-zinc-500";

      return (
        <div
          key={s.id}
          className="flex items-center gap-1.5 bg-white border border-zinc-200 rounded-lg px-2 py-1 shadow-sm"
        >
          <div
            className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`}
          />
          <code className="text-[10px] text-zinc-700 font-mono">
            {s.unicast}
          </code>
          <span className="text-[10px] text-zinc-600 truncate max-w-[80px]">
            {s.device_name}
          </span>
        </div>
      );
    })}
  </div>
</div>
  );
}

// ─── Section Mapping ──────────────────────────────────────────────────────────

function MappingSection({ spaces, sensors }: { spaces: IFCSpace[]; sensors: IoTSensor[] }) {
  const [mappings,    setMappings]    = useState<MappingEntry[]>([]);
  const [selSpace,    setSelSpace]    = useState<IFCSpace | null>(null);
  const [selSensors,  setSelSensors]  = useState<Set<string>>(new Set());
  const [view,        setView]        = useState<'create' | 'list'>('create');
  const [saving,      setSaving]      = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [error,       setError]       = useState<string | null>(null);
  const [sensorQ,     setSensorQ]     = useState('');
  const [spaceQ,      setSpaceQ]      = useState('');

  const mappedSpaceIds = useMemo(() => new Set(mappings.map(m => m.space_global_id)), [mappings]);

  const filteredSensors = useMemo(() => {
    if (!sensorQ.trim()) return sensors;
    const q = sensorQ.toLowerCase();
    return sensors.filter(s => s.device_name?.toLowerCase().includes(q) || String(s.unicast ?? '').toLowerCase().includes(q));
  }, [sensors, sensorQ]);

  const filteredSpaces = useMemo(() => {
    if (!spaceQ.trim()) return spaces;
    const q = spaceQ.toLowerCase();
    return spaces.filter(s => s.name.toLowerCase().includes(q) || s.storey?.name?.toLowerCase().includes(q));
  }, [spaces, spaceQ]);

  const groupedSensors = useMemo(() => {
    const groups: Record<string, IoTSensor[]> = {};
    for (const type of TYPE_ORDER) groups[type] = [];
    const other: IoTSensor[] = [];
    for (const s of filteredSensors) {
      let placed = false;
      for (const t of (s.sensor_types ?? [])) {
        if (groups[t]) { groups[t].push(s); placed = true; break; }
      }
      if (!placed) other.push(s);
    }
    const result: Array<{ type: string; sensors: IoTSensor[] }> = [];
    for (const type of TYPE_ORDER) { if (groups[type].length > 0) result.push({ type, sensors: groups[type] }); }
    if (other.length > 0) result.push({ type: 'Autres', sensors: other });
    return result;
  }, [filteredSensors]);

  const toggleSensor = (id: string) => setSelSensors(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const handleSave = async () => {
    if (!selSpace || selSensors.size === 0) return;
    setSaving(true); setError(null);
    try {
      const payload: MappingCreate = {
        space_global_id: selSpace.global_id,
        space_name:      selSpace.name,
        storey_name:     selSpace.storey?.name,
        area_m2:         selSpace.area_m2,
        sensors: sensors.filter(s => selSensors.has(s.id)).map(s => ({
          sensor_type: s.sensor_type, device_id: s.id, unicast: s.unicast,
          device_name: s.device_name, network_id: s.network_id, sensor_types: s.sensor_types,
        })),
      };
      const created = await createMapping(payload);
      setMappings(prev => [...prev.filter(m => m.space_global_id !== created.space_global_id), created]);
      setSelSpace(null); setSelSensors(new Set()); setView('list');
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  const handleLoadMappings = async () => {
    setLoadingList(true); setError(null);
    try { setMappings(await getAllMappings()); }
    catch (e) { setError((e as Error).message); }
    finally { setLoadingList(false); }
  };

  const handleDelete = async (id: number) => {
    try { await deleteMappingById(id); setMappings(prev => prev.filter(m => m.id !== id)); }
    catch (e) { setError((e as Error).message); }
  };

  const handleExport = async () => {
    try {
      const blob = await exportMappingJSON();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'mapping_export.json'; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  };

  const canSave = selSpace !== null && selSensors.size > 0;

  return (
    <div className="bg-zinc-900/30 border border-zinc-800/50 rounded-2xl p-6 backdrop-blur-xl hover:border-zinc-700/50 transition-all space-y-4">
      <div className="flex items-center justify-between">
        <div className="p-4 rounded-2xl bg-gradient-to-r from-green-500 to-emerald-500">
          <Map className="w-6 h-6 text-white" />
        </div>
        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 text-green-400 text-xs">
          <CheckCircle className="w-3 h-3" /> Online · :8003
        </div>
      </div>
      <h3 className="text-white text-xl font-semibold">Mapping Service</h3>
      <p className="text-zinc-400 text-sm leading-relaxed">
        Association salle IFC ↔ capteurs WaveOn. Chaque capteur est identifié par son{' '}
        <span className="text-zinc-300 font-mono text-xs">unicast</span> et son type de mesure.
      </p>

      {error && <ErrorBanner msg={error} onClose={() => setError(null)} />}

      {(spaces.length === 0 || sensors.length === 0) && (
        <div className="space-y-2">
          {spaces.length === 0 && (
            <div className="flex items-center gap-2 bg-amber-500/8 border border-amber-500/20 rounded-xl px-3 py-2.5 text-amber-400 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> Parsez un fichier IFC d'abord pour obtenir les salles.
            </div>
          )}
          {sensors.length === 0 && (
            <div className="flex items-center gap-2 bg-amber-500/8 border border-amber-500/20 rounded-xl px-3 py-2.5 text-amber-400 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> Connectez IoT d'abord pour obtenir les capteurs.
            </div>
          )}
        </div>
      )}

      <div className="flex gap-1 bg-zinc-900/50 border border-zinc-800/50 rounded-xl p-1">
        {(['create', 'list'] as const).map(v => (
          <button key={v} onClick={() => { setView(v); if (v === 'list') handleLoadMappings(); }}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all ${
              view === v ? 'bg-yellow-400 text-black border border-yellow-300 shadow-sm' : 'text-zinc-500 hover:text-zinc-300'
            }`}>
            {v === 'create' ? '+ Nouveau mapping' : `📋 Mappings (${mappings.length})`}
          </button>
        ))}
      </div>

      {/* CREATE */}
      {view === 'create' && (
        <div className="space-y-4">
          {/* Salle */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Salle IFC {spaces.length > 0 && `(${spaces.length})`}</p>
              {selSpace && (
                <button onClick={() => setSelSpace(null)} className="text-[10px] text-zinc-600 hover:text-zinc-400 flex items-center gap-1">
                  <X className="w-2.5 h-2.5" /> déselectionner
                </button>
              )}
            </div>
            {spaces.length === 0 ? (
              <p className="text-xs text-zinc-600 italic py-2">Aucune salle disponible</p>
            ) : (
              <>
              <div className="relative mb-2">
  <Search
    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 z-10 pointer-events-none"
  />

  <input
    value={spaceQ}
    onChange={(e) => setSpaceQ(e.target.value)}
    placeholder="Filtrer les salles…"
    className="w-full rounded-lg border border-gray-300 bg-white py-1.5 pl-9 pr-3 text-xs text-gray-800 placeholder-gray-400 outline-none transition-colors focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
  />
</div>
                <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto">
                  {filteredSpaces.map(sp => {
                    const isSel = selSpace?.global_id === sp.global_id;
                    const isMapped = mappedSpaceIds.has(sp.global_id);
                    return (
                      <button key={sp.global_id} onClick={() => setSelSpace(sp)}
                        className={`text-left px-2.5 py-2 rounded-lg border text-xs transition-all relative ${
                          isSel ? 'border-green-500/50 bg-green-500/8 text-green-300' : 'border-zinc-800/60 bg-zinc-900/30 text-zinc-300 hover:border-zinc-700'
                        }`}>
                        {isMapped && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" title="Déjà mappée" />}
                        <div className="font-medium truncate pr-2">{sp.name}</div>
                        {sp.storey && <div className="text-[10px] mt-0.5 truncate opacity-60">{sp.storey.name}</div>}
                        {sp.area_m2 && <div className="text-[10px] mt-0.5 opacity-40">{sp.area_m2.toFixed(0)} m²</div>}
                      </button>
                    );
                  })}
                </div>
                {mappedSpaceIds.size > 0 && (
                  <p className="text-[9px] text-zinc-600 mt-1 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" /> Salle déjà mappée (sera écrasée)
                  </p>
                )}
              </>
            )}
          </div>

          {/* Capteurs */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[10px] text-zinc-500 uppercase tracking-widest">
                Capteurs WaveOn {selSensors.size > 0 && <span className="text-green-400 ml-1">({selSensors.size} sél.)</span>}
              </p>
              {selSensors.size > 0 && (
                <button onClick={() => setSelSensors(new Set())} className="text-[10px] text-zinc-600 hover:text-zinc-400 flex items-center gap-1">
                  <X className="w-2.5 h-2.5" /> tout effacer
                </button>
              )}
            </div>
            {sensors.length === 0 ? (
              <p className="text-xs text-zinc-600 italic py-2">Aucun capteur disponible</p>
            ) : (
              <>
                <div className="flex items-center gap-3 px-3 mb-1.5">
                  <div className="w-2" />
                  <span className="text-[9px] text-zinc-700 uppercase tracking-widest w-2">·</span>
                  <span className="text-[9px] text-zinc-700 uppercase tracking-widest w-14">Unicast</span>
                  <span className="text-[9px] text-zinc-700 uppercase tracking-widest w-28">PID</span>
                  <span className="text-[9px] text-zinc-700 uppercase tracking-widest flex-1">Nom</span>
                </div>
                <div className="relative mb-2">
  <Search
    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 z-10 pointer-events-none"
  />

  <input
    value={sensorQ}
    onChange={(e) => setSensorQ(e.target.value)}
    placeholder="Filtrer par nom ou unicast…"
    className="w-full bg-white border border-gray-300 rounded-lg pl-9 pr-3 py-1.5 text-xs text-gray-800 placeholder-gray-400 outline-none transition-colors focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
  />
</div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {groupedSensors.length === 0
                    ? <p className="text-xs text-zinc-600 text-center py-3">Aucun résultat pour "{sensorQ}"</p>
                    : groupedSensors.map(({ type, sensors: s }) => (
                        <MappingSensorGroup key={type} type={type} sensors={s} selectedIds={selSensors} onToggle={toggleSensor} />
                      ))
                  }
                </div>
              </>
            )}
          </div>

          {selSpace && selSensors.size > 0 && <MappingPreview space={selSpace} sensors={sensors} selectedIds={selSensors} />}

          <button onClick={handleSave} disabled={!canSave || saving}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-green-500 hover:bg-green-600 text-white transition-all text-sm font-medium disabled:opacity-30 disabled:cursor-not-allowed">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
            {saving ? 'Enregistrement…' : canSave ? `Mapper "${selSpace!.name}" → ${selSensors.size} capteur${selSensors.size > 1 ? 's' : ''}` : 'Sélectionnez une salle et des capteurs'}
          </button>
        </div>
      )}

      {/* LIST */}
      {view === 'list' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-500">{mappings.length} mapping{mappings.length !== 1 ? 's' : ''} enregistré{mappings.length !== 1 ? 's' : ''}</p>
            <div className="flex items-center gap-2">
              <button onClick={handleLoadMappings} disabled={loadingList} className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
                <RefreshCw className={`w-3 h-3 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
              <button onClick={handleExport} className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors">
                <Download className="w-3.5 h-3.5" /> Exporter JSON
              </button>
            </div>
          </div>
          {loadingList ? (
            <div className="flex items-center justify-center gap-2 py-6 text-zinc-500 text-xs"><Loader2 className="w-4 h-4 animate-spin" /> Chargement…</div>
          ) : mappings.length === 0 ? (
            <p className="text-center text-xs text-zinc-600 py-6">Aucun mapping enregistré.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {mappings.map(m => (
                <div key={m.id} className="bg-zinc-800/30 border border-zinc-700/40 rounded-xl px-3 py-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Network className="w-3 h-3 text-green-400 flex-shrink-0" />
                        <p className="text-xs font-semibold text-white truncate">{m.space_name}</p>
                      </div>
                      {m.storey_name && <p className="text-[10px] text-zinc-500 pl-4 mt-0.5">{m.storey_name}</p>}
                    </div>
                    <button onClick={() => handleDelete(m.id)} className="text-zinc-600 hover:text-red-400 transition-colors flex-shrink-0 mt-0.5">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {m.sensors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-1">
                      {m.sensors.map((s, i) => {
                        const dot = TYPE_CONFIG[(s.sensor_types ?? [])[0] ?? '']?.dot ?? 'bg-zinc-500';
                        return (
                          <div
  key={i}
  className="flex items-center gap-1.5 bg-white border border-zinc-200 rounded-lg px-2 py-1 shadow-sm"
>
                            <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`} />
                            <code className="text-[10px] text-zinc-400 font-mono">{s.unicast ?? '—'}</code>
                            <span className="text-[10px] text-zinc-500 truncate max-w-[70px]">{s.device_name ?? s.unicast}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Composant principal ──────────────────────────────────────────────────────

export function DigitalTwinServicesView() {
  const [ifcSpaces,  setIfcSpaces]  = useState<IFCSpace[]>([]);
  const [iotSensors, setIotSensors] = useState<IoTSensor[]>([]);
  const readyForMapping = ifcSpaces.length > 0 && iotSensors.length > 0;

  return (
    <div className="soft-page p-8 space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">Digital Twin Platform</h1>
          <p className="text-zinc-400">Gestion et interaction avec les microservices du jumeau numérique</p>
        </div>
        <div className="flex items-center gap-3 bg-zinc-900/40 border border-zinc-800/50 rounded-xl px-4 py-3 backdrop-blur-xl">
          <Activity className="w-5 h-5 text-green-400" />
          <div>
            <p className="text-white text-sm font-medium">Tous les services sont opérationnels</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-5">
        {[
          { icon: Building2, color: 'text-blue-400',   bg: 'bg-blue-500/10',   badge: 'BIM',     title: 'IFC Parser',      desc: 'Analyse et extraction des données BIM depuis les fichiers IFC.',  ready: ifcSpaces.length > 0  },
          { icon: Cpu,       color: 'text-purple-400', bg: 'bg-purple-500/10', badge: 'IoT',     title: 'IoT Connector',   desc: 'Surveillance et communication avec les équipements intelligents.', ready: iotSensors.length > 0 },
          { icon: Network,   color: 'text-green-400',  bg: 'bg-green-500/10',  badge: 'Mapping', title: 'Mapping Service', desc: 'Création des relations entre BIM et données IoT.',                  ready: readyForMapping       },
        ].map(({ icon: Icon, color, bg, badge, title, desc, ready }) => (
          <div key={badge} className="bg-zinc-900/30 border border-zinc-800/50 rounded-2xl p-6 backdrop-blur-xl">
            <div className="flex items-center justify-between mb-4">
              <div className={`p-3 rounded-xl ${bg}`}><Icon className={`w-6 h-6 ${color}`} /></div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs px-3 py-1 rounded-full ${bg} ${color}`}>{badge}</span>
                {ready && <div className="w-1.5 h-1.5 rounded-full bg-green-400" />}
              </div>
            </div>
            <h3 className="text-white text-lg font-semibold mb-2">{title}</h3>
            <p className="text-zinc-400 text-sm">{desc}</p>
          </div>
        ))}
      </div>

      {(ifcSpaces.length > 0 || iotSensors.length > 0) && (
        <div className="flex items-center gap-6 bg-zinc-900/30 border border-zinc-800/50 rounded-2xl px-6 py-4 backdrop-blur-xl">
          <span className="text-xs text-zinc-600 uppercase tracking-widest">Contexte actif</span>
          {ifcSpaces.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-xs text-blue-400">{ifcSpaces.length} espaces IFC chargés</span>
            </div>
          )}
          {iotSensors.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-purple-400" />
              <span className="text-xs text-purple-400">{iotSensors.length} capteurs IoT actifs</span>
            </div>
          )}
          {readyForMapping && (
            <div className="flex items-center gap-1.5 ml-auto">
              <CheckCircle className="w-3.5 h-3.5 text-green-400" />
              <span className="text-xs text-green-400">Mapping disponible</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-3 gap-6">
        <IFCSection onSpacesLoaded={(_, spaces) => setIfcSpaces(spaces)} />
        <IoTSection onSensorsLoaded={(_, sensors) => setIotSensors(sensors)} />
        <MappingSection spaces={ifcSpaces} sensors={iotSensors} />
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl p-8 shadow-sm">
  <div className="flex items-center gap-3 mb-6">
    <Layers3 className="w-6 h-6 text-cyan-500" />
    <h2 className="text-2xl font-bold text-gray-900">
      Architecture du Digital Twin
    </h2>
  </div>

  <div className="grid grid-cols-3 gap-6 items-center">
    <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 text-center">
      <Building2 className="w-10 h-10 text-blue-500 mx-auto mb-4" />
      <h3 className="text-gray-900 font-semibold mb-2">IFC Models</h3>
      <p className="text-gray-600 text-sm">
        Structure BIM du bâtiment
      </p>
      {ifcSpaces.length > 0 && (
        <p className="text-xs text-blue-500 mt-2">
          {ifcSpaces.length} espaces chargés
        </p>
      )}
    </div>

    <div className="flex flex-col items-center justify-center">
      <Database className="w-12 h-12 text-cyan-500 mb-3" />
      <div className="h-1 w-full bg-gradient-to-r from-blue-500 via-purple-500 to-green-500 rounded-full" />
      <p className="text-gray-600 text-sm mt-3">
        Synchronisation
      </p>
    </div>

    <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 text-center">
      <Cpu className="w-10 h-10 text-purple-500 mx-auto mb-4" />
      <h3 className="text-gray-900 font-semibold mb-2">IoT Devices</h3>
      <p className="text-gray-600 text-sm">
        Données temps réel des capteurs
      </p>
      {iotSensors.length > 0 && (
        <p className="text-xs text-purple-500 mt-2">
          {iotSensors.length} capteurs actifs
        </p>
      )}
    </div>
  </div>
</div>

      
    </div>
  );
}