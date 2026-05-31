import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, Bell, Blinds, CalendarClock,
  Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Droplets,
  Lightbulb, Lock, Snowflake, Square, Sun, Thermometer, Wind, Zap, RefreshCw,
  CheckCircle, XCircle, Loader2, Power, Minus, Plus
} from 'lucide-react';
import { getAllRealtimeData, type SensorMeasurement } from '../../services/api';
import { JSX } from 'react/jsx-runtime';

// ─── Types ───────────────────────────────────────────────────────────────────

type WeatherData = {
  temperature: number;
  humidity: number;
  weatherCode: number;
  windSpeed: number;
  locationLabel: string;
  observedAt: string;
};

type DashboardViewProps = {
  onOpenRoom?: (roomName: string) => void;
};

// État d'un équipement après une commande
type CommandStatus = 'idle' | 'pending' | 'ok' | 'fault';

type EquipmentState = {
  status: CommandStatus;
  lastCommand?: string;
  lastSeen?: string;
};

// ─── Config MQTT (à adapter à votre backend) ─────────────────────────────────
//
// Toutes les commandes sont envoyées via votre backend qui relaie vers le broker
// MQTT WaveOn. Format attendu :
//   POST /api/command
//   { unicast, element, parameter, value, networkId }
//
// Le backend publie sur : {idclient}/{networkId}/Gateway
// payload : {unicast}/{element_address}/{parameter}/{value}
//
// Pour détecter la panne, le backend écoute le topic /Server et retourne
// confirmed: true/false selon si l'écho est reçu dans ECHO_TIMEOUT secondes.

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';
const DEFAULT_ROOM = 'B109';
const ECHO_TIMEOUT_MS = 10_000; // 10 secondes

// ─── Mapping équipements par salle ──────────────────────────────────────────
//
// Alimentez ce mapping depuis /downloadMultiNetworkFile/ ou configurez-le
// manuellement. unicast = int("001F", 16) si hex dans le fichier réseau.
//
// Format : roomName → liste d'équipements

type EquipmentDef = {
  id: string;           // identifiant unique local
  unicast: number;      // adresse unicast décimale du nœud BLE
  element: number;      // index de l'élément (0 ou 1)
  name: string;
  type: 'light' | 'ac' | 'blind' | 'door' | 'relay';
};

const ROOM_EQUIPMENT: Record<string, EquipmentDef[]> = {
  B109: [
    { id: 'light-1', unicast: 31,   element: 0, name: 'Éclairage',         type: 'light' },
    { id: 'ac-1',    unicast: 4501, element: 0, name: 'Climatiseur',        type: 'ac'    },
    { id: 'blind-1', unicast: 55,   element: 1, name: 'Volet Roulant',      type: 'blind' },
    { id: 'door-1',  unicast: 88,   element: 0, name: 'Porte',              type: 'door'  },
  ],
  // Ajoutez vos salles ici
};

// ─── Valeurs MQTT WaveOn ─────────────────────────────────────────────────────
const ON_LEVEL  =  32767;
const OFF_LEVEL = -32768;

function encodeCommand(type: EquipmentDef['type'], cmd: string): { parameter: string; value: number } {
  switch (type) {
    case 'light':
    case 'relay':
    case 'door':
      return { parameter: 'LightLevel', value: cmd === 'ON' ? ON_LEVEL : OFF_LEVEL };
    case 'blind':
      if (cmd === 'OPEN')  return { parameter: 'BlindsLevel', value: 0 };
      if (cmd === 'CLOSE') return { parameter: 'BlindsLevel', value: 100 };
      if (cmd === 'STOP')  return { parameter: 'LightLevel',  value: 0 };
      return { parameter: 'BlindsLevel', value: parseInt(cmd, 10) };
    case 'ac':
      if (cmd === 'OFF') return { parameter: 'LightLevel', value: OFF_LEVEL };
      // COOL_22 → encodage 16 bits WaveOn
      const [modeStr, tempStr] = cmd.split('_');
      const modeMap: Record<string, number> = { COOL: 0, HEAT: 1, DRY: 2, AUTO: 4 };
      const mode = modeMap[modeStr] ?? 0;
      const temp = parseInt(tempStr, 10) || 22;
      const fanSpeed = 2;
      const swing = 0;
      const state = (1 << 15) | (mode << 12) | (fanSpeed << 9) | (swing << 6) | temp;
      return { parameter: 'LightLevel', value: state - 32768 };
    default:
      return { parameter: 'LightLevel', value: OFF_LEVEL };
  }
}

// ─── Hook de commande MQTT ───────────────────────────────────────────────────

function useMqttCommand() {
  const [states, setStates] = useState<Record<string, EquipmentState>>({});

  const sendCommand = async (equip: EquipmentDef, cmd: string): Promise<boolean> => {
    const { parameter, value } = encodeCommand(equip.type, cmd);

    // Passe en "pending"
    setStates(prev => ({
      ...prev,
      [equip.id]: { status: 'pending', lastCommand: cmd },
    }));

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), ECHO_TIMEOUT_MS + 2000);

      const res = await fetch(`${API_URL}/api/command`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('auth_token') ?? ''}`,
        },
        body: JSON.stringify({
          unicast:    equip.unicast,
          element:    equip.unicast + equip.element, // element_address
          parameter,
          value,
          networkId:  parseInt(import.meta.env.VITE_NETWORK_ID ?? '1', 10),
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      // Le backend retourne { confirmed: true } si l'écho MQTT est reçu
      const confirmed: boolean = data.confirmed === true;

      setStates(prev => ({
        ...prev,
        [equip.id]: {
          status: confirmed ? 'ok' : 'fault',
          lastCommand: cmd,
          lastSeen: confirmed ? new Date().toISOString() : prev[equip.id]?.lastSeen,
        },
      }));

      // Réinitialise le statut OK après 3s pour ne pas surcharger l'UI
      if (confirmed) {
        setTimeout(() => {
          setStates(prev => ({
            ...prev,
            [equip.id]: { ...prev[equip.id], status: 'idle' },
          }));
        }, 3000);
      }

      return confirmed;
    } catch (err: any) {
      // Timeout ou erreur réseau → panne
      setStates(prev => ({
        ...prev,
        [equip.id]: {
          status: 'fault',
          lastCommand: cmd,
          lastSeen: prev[equip.id]?.lastSeen,
        },
      }));
      return false;
    }
  };

  return { states, sendCommand };
}

// ─── Composants de contrôle par type ─────────────────────────────────────────

function StatusBadge({ status }: { status: CommandStatus }) {
  if (status === 'idle') return null;
  const cfg = {
    pending: { icon: <Loader2 className="w-3 h-3 animate-spin" />, label: 'En cours…',  cls: 'bg-amber-100 text-amber-700' },
    ok:      { icon: <CheckCircle className="w-3 h-3" />,          label: 'Confirmé',   cls: 'bg-green-100 text-green-700' },
    fault:   { icon: <XCircle className="w-3 h-3" />,              label: 'Pas de réponse', cls: 'bg-red-100 text-red-700' },
  }[status];
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full mt-2 ${cfg.cls}`}>
      {cfg.icon}{cfg.label}
    </span>
  );
}

function LightControl({ equip, state, onCommand }: {
  equip: EquipmentDef; state: EquipmentState; onCommand: (cmd: string) => void;
}) {
  const isOn = state.lastCommand === 'ON';
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        onClick={() => onCommand(isOn ? 'OFF' : 'ON')}
        disabled={state.status === 'pending'}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all
          ${isOn
            ? 'bg-[#f4b400] text-white hover:bg-[#e2a800]'
            : 'bg-white/80 text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
          } disabled:opacity-50`}
      >
        <Power className="w-4 h-4" />
        {isOn ? 'Allumé' : 'Éteint'}
      </button>
      <StatusBadge status={state.status} />
    </div>
  );
}

function ACControl({ equip, state, onCommand }: {
  equip: EquipmentDef; state: EquipmentState; onCommand: (cmd: string) => void;
}) {
  const [temp, setTemp] = useState(22);
  const [mode, setMode] = useState<'COOL' | 'HEAT' | 'AUTO'>('COOL');
  const isOn = state.lastCommand !== 'OFF' && state.lastCommand !== undefined;

  const modes: { key: 'COOL' | 'HEAT' | 'AUTO'; label: string; color: string }[] = [
    { key: 'COOL', label: 'Froid',  color: 'text-blue-500' },
    { key: 'HEAT', label: 'Chaud',  color: 'text-orange-400' },
    { key: 'AUTO', label: 'Auto',   color: 'text-zinc-500' },
  ];

  return (
    <div className="flex flex-col gap-2">
      {/* Mode selector */}
      <div className="flex gap-1">
        {modes.map(m => (
          <button
            key={m.key}
            onClick={() => setMode(m.key)}
            className={`px-2 py-1 rounded-lg text-xs font-medium transition-all
              ${mode === m.key ? 'bg-zinc-200 text-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Température + ON/OFF */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setTemp(t => Math.max(16, t - 1))}
          className="size-8 rounded-lg bg-white/80 border border-zinc-200 text-zinc-600 hover:bg-zinc-100 flex items-center justify-center"
        ><Minus className="w-3 h-3" /></button>

        <span className="text-lg font-semibold text-zinc-700 w-12 text-center">{temp}°C</span>

        <button
          onClick={() => setTemp(t => Math.min(30, t + 1))}
          className="size-8 rounded-lg bg-white/80 border border-zinc-200 text-zinc-600 hover:bg-zinc-100 flex items-center justify-center"
        ><Plus className="w-3 h-3" /></button>

        <button
          onClick={() => onCommand(isOn ? 'OFF' : `${mode}_${temp}`)}
          disabled={state.status === 'pending'}
          className={`ml-auto px-3 py-1.5 rounded-xl text-xs font-medium transition-all
            ${isOn
              ? 'bg-red-100 text-red-700 hover:bg-red-200'
              : 'bg-[#f4b400] text-white hover:bg-[#e2a800]'
            } disabled:opacity-50`}
        >
          {isOn ? 'Éteindre' : 'Allumer'}
        </button>
      </div>
      <StatusBadge status={state.status} />
    </div>
  );
}

function BlindControl({ equip, state, onCommand }: {
  equip: EquipmentDef; state: EquipmentState; onCommand: (cmd: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <button
          onClick={() => onCommand('OPEN')}
          disabled={state.status === 'pending'}
          className="size-9 rounded-xl bg-white/80 border border-white text-zinc-600 hover:text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 flex items-center justify-center"
          title="Ouvrir"
        ><ArrowUp className="w-4 h-4" /></button>
        <button
          onClick={() => onCommand('STOP')}
          disabled={state.status === 'pending'}
          className="size-9 rounded-xl bg-white/80 border border-white text-zinc-600 hover:text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 flex items-center justify-center"
          title="Stop"
        ><Square className="w-4 h-4" /></button>
        <button
          onClick={() => onCommand('CLOSE')}
          disabled={state.status === 'pending'}
          className="size-9 rounded-xl bg-white/80 border border-white text-zinc-600 hover:text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 flex items-center justify-center"
          title="Fermer"
        ><ArrowDown className="w-4 h-4" /></button>
      </div>
      <StatusBadge status={state.status} />
    </div>
  );
}

function DoorControl({ equip, state, onCommand }: {
  equip: EquipmentDef; state: EquipmentState; onCommand: (cmd: string) => void;
}) {
  const isOpen = state.lastCommand === 'ON';
  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={() => onCommand(isOpen ? 'OFF' : 'ON')}
        disabled={state.status === 'pending'}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all
          ${isOpen
            ? 'bg-green-100 text-green-700 hover:bg-green-200'
            : 'bg-white/80 text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
          } disabled:opacity-50`}
      >
        <Lock className="w-4 h-4" />
        {isOpen ? 'Ouverte' : 'Verrouillée'}
      </button>
      <StatusBadge status={state.status} />
    </div>
  );
}

// ─── Panneau équipement générique ─────────────────────────────────────────────

function EquipmentCard({ equip, state, onCommand }: {
  equip: EquipmentDef; state: EquipmentState; onCommand: (cmd: string) => void;
}) {
  const icons: Record<EquipmentDef['type'], JSX.Element> = {
    light: <Lightbulb className={`w-8 h-8 ${state.lastCommand === 'ON' ? 'text-[#f4b400]' : 'text-zinc-300'}`} />,
    ac:    <Snowflake className={`w-8 h-8 ${state.lastCommand !== 'OFF' && state.lastCommand ? 'text-blue-400' : 'text-zinc-300'}`} />,
    blind: <Blinds className="w-8 h-8 text-zinc-400" />,
    door:  <Lock className={`w-8 h-8 ${state.lastCommand === 'ON' ? 'text-green-500' : 'text-zinc-400'}`} />,
    relay: <Zap className="w-8 h-8 text-zinc-400" />,
  };

  const isFault = state.status === 'fault';

  return (
    <article className={`rounded-3xl p-4 transition-all
      ${isFault ? 'bg-red-50 border border-red-200' : 'bg-[#efe7d4]'}`}
    >
      <div className="flex items-start justify-between mb-3">
        <h4 className="font-semibold text-zinc-700 text-sm">{equip.name}</h4>
        {isFault && (
          <span className="inline-flex items-center gap-1 text-[10px] bg-red-500 text-white px-2 py-0.5 rounded-full font-medium">
            <AlertTriangle className="w-3 h-3" /> Panne
          </span>
        )}
      </div>

      <div className="mb-3">{icons[equip.type]}</div>

      {equip.type === 'light' && <LightControl equip={equip} state={state} onCommand={onCommand} />}
      {equip.type === 'ac'    && <ACControl    equip={equip} state={state} onCommand={onCommand} />}
      {equip.type === 'blind' && <BlindControl equip={equip} state={state} onCommand={onCommand} />}
      {equip.type === 'door'  && <DoorControl  equip={equip} state={state} onCommand={onCommand} />}
      {equip.type === 'relay' && <LightControl equip={equip} state={state} onCommand={onCommand} />}
    </article>
  );
}

// ─── QR auto-login ───────────────────────────────────────────────────────────

async function autoLogin(email: string, password: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/auth/LoginClientService`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.token) localStorage.setItem('auth_token', data.token);
    return true;
  } catch {
    return false;
  }
}

function useQRRoomAndAutoLogin() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const roomParam    = params.get('room')     ?? DEFAULT_ROOM;
  const autoParam    = params.get('auto');
  const emailParam   = params.get('email')    ?? '';
  const passwordParam = params.get('password') ?? '';
  const [loginStatus, setLoginStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');

  useEffect(() => {
    if (autoParam !== '1' || !emailParam || !passwordParam) return;
    if (localStorage.getItem('auth_token')) { setLoginStatus('ok'); return; }
    setLoginStatus('loading');
    autoLogin(emailParam, passwordParam).then(ok => {
      setLoginStatus(ok ? 'ok' : 'error');
      if (ok) {
        const clean = new URL(window.location.href);
        ['auto', 'email', 'password'].forEach(p => clean.searchParams.delete(p));
        window.history.replaceState({}, '', clean.toString());
      }
    });
  }, [autoParam, emailParam, passwordParam]);

  return { roomName: roomParam, loginStatus };
}

// ─── Composant principal ──────────────────────────────────────────────────────

export default function DashboardViewOccupant({ onOpenRoom }: DashboardViewProps) {
  const { roomName: OCCUPANT_ROOM_NAME, loginStatus } = useQRRoomAndAutoLogin();

  const [weather, setWeather]             = useState<WeatherData | null>(null);
  const [weatherError, setWeatherError]   = useState<string | null>(null);
  const [isWeatherLoading, setIsWeatherLoading] = useState(true);

  const [measurements, setMeasurements]   = useState<SensorMeasurement[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);
  const [dataError, setDataError]         = useState<string | null>(null);

  // Pannes signalées manuellement
  const [reportSent, setReportSent]       = useState(false);
  const [selectedReport, setSelectedReport] = useState<string | null>(null);

  // ── Commandes MQTT ─────────────────────────────────────────────────────────
  const { states: equipStates, sendCommand } = useMqttCommand();

  const roomEquipment: EquipmentDef[] = ROOM_EQUIPMENT[OCCUPANT_ROOM_NAME] ?? [];

  const faultCount = Object.values(equipStates).filter(s => s.status === 'fault').length;

  // ── Météo ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    let isMounted = true;
    let controller: AbortController | null = null;
    const fetchWeather = async () => {
      try {
        setIsWeatherLoading(true); setWeatherError(null);
        controller?.abort(); controller = new AbortController();
        const response = await fetch(`${API_URL}/api/weather`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Weather API returned ${response.status}`);
        const payload: WeatherData = await response.json();
        if (isMounted) setWeather(payload);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (isMounted) setWeatherError('Meteo indisponible');
      } finally {
        if (isMounted) setIsWeatherLoading(false);
      }
    };
    fetchWeather();
    const id = window.setInterval(fetchWeather, 5 * 60 * 1000);
    return () => { isMounted = false; window.clearInterval(id); controller?.abort(); };
  }, []);

  // ── Capteurs ───────────────────────────────────────────────────────────────
  const fetchSensorData = async () => {
    setIsDataLoading(true); setDataError(null);
    try {
      const measureData = await getAllRealtimeData();
      setMeasurements(measureData);
    } catch {
      setDataError('Impossible de charger les mesures temps réel.');
    } finally {
      setIsDataLoading(false);
    }
  };

  useEffect(() => {
    fetchSensorData();
    const id = window.setInterval(fetchSensorData, 5000);
    return () => window.clearInterval(id);
  }, []);

  const roomMeasurements = useMemo(
    () => measurements.filter(m => m.roomName === OCCUPANT_ROOM_NAME),
    [measurements, OCCUPANT_ROOM_NAME]
  );

  const latestByType = useMemo(() =>
    roomMeasurements.reduce<Record<string, SensorMeasurement>>((acc, m) => {
      const cur = acc[m.sensorType];
      if (!cur || new Date(m.timestamp) > new Date(cur.timestamp)) acc[m.sensorType] = m;
      return acc;
    }, {}), [roomMeasurements]);

  const latestTemp   = latestByType['temperature']?.value ?? null;
  const latestHum    = latestByType['humidity']?.value    ?? null;
  const latestEnergy = latestByType['energy']?.value      ?? null;

  const alertMeasurements = roomMeasurements.filter(m => m.status !== 'OK');
  const totalAlerts = alertMeasurements.length + faultCount;

  // ── Météo helpers ──────────────────────────────────────────────────────────
  const weatherIcon = useMemo(() => {
    if (!weather) return <CloudRain className="w-20 h-20 text-[#6799ce]" />;
    const c = weather.weatherCode;
    if (c === 0) return <Sun className="w-20 h-20 text-[#f4b400]" />;
    if (c <= 3)  return <Cloud className="w-20 h-20 text-[#8da2b8]" />;
    if (c === 45 || c === 48) return <CloudFog className="w-20 h-20 text-[#9aa7b7]" />;
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return <CloudRain className="w-20 h-20 text-[#6799ce]" />;
    if (c >= 71 && c <= 77) return <CloudSnow className="w-20 h-20 text-[#7fa3c7]" />;
    if (c >= 95) return <CloudLightning className="w-20 h-20 text-[#f4b400]" />;
    return <CloudRain className="w-20 h-20 text-[#6799ce]" />;
  }, [weather]);

  const weatherLabel = useMemo(() => {
    if (!weather) return 'Météo';
    const c = weather.weatherCode;
    if (c === 0) return 'Ensoleillé';
    if (c <= 2)  return 'Partiellement nuageux';
    if (c === 3) return 'Nuageux';
    if (c === 45 || c === 48) return 'Brouillard';
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return 'Pluie';
    if (c >= 71 && c <= 77) return 'Neige';
    if (c >= 95) return 'Orage';
    return 'Météo variable';
  }, [weather]);

  const displayedDate = useMemo(() => {
    const d = weather?.observedAt ? new Date(weather.observedAt) : new Date();
    return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }).format(d);
  }, [weather?.observedAt]);

  const displayedTime = useMemo(() => {
    const d = weather?.observedAt ? new Date(weather.observedAt) : new Date();
    return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  }, [weather?.observedAt]);

  // ── Signalement manuel ─────────────────────────────────────────────────────
  const handleReport = async () => {
    if (!selectedReport) return;
    try {
      await fetch(`${API_URL}/api/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('auth_token') ?? ''}`,
        },
        body: JSON.stringify({
          room: OCCUPANT_ROOM_NAME,
          issue: selectedReport,
          timestamp: new Date().toISOString(),
        }),
      });
      setReportSent(true);
      setTimeout(() => setReportSent(false), 4000);
    } catch {
      // Silencieux — le bouton reste cliquable
    }
  };

  // ── Rendu ──────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-full p-5 bg-[radial-gradient(circle_at_0%_0%,#f6f7f8_0,#e9ecef_45%,#e2e8ec_100%)]">

      {/* Header */}
      <header className="flex items-center justify-between rounded-3xl bg-[#d6d1cb]/65 px-6 py-4 mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-700">
            Dashboard Occupant — Salle {OCCUPANT_ROOM_NAME}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Données capteurs temps réel · {OCCUPANT_ROOM_NAME}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-72 rounded-full bg-white/70 px-4 py-2 text-sm text-zinc-500">
            Search any devices here
          </div>
          <button onClick={fetchSensorData}
            className="rounded-full bg-white/80 p-2 text-zinc-500 hover:text-zinc-700" title="Rafraîchir">
            <RefreshCw className={`w-4 h-4 ${isDataLoading ? 'animate-spin' : ''}`} />
          </button>
          <button className="rounded-full bg-white/80 p-2 text-[#f4b400]">
            <Sun className="w-4 h-4" />
          </button>
          <div className="relative">
            <button className="rounded-full bg-white/80 p-2 text-zinc-500">
              <Bell className="w-4 h-4" />
            </button>
            {totalAlerts > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full text-white text-xs flex items-center justify-center">
                {totalAlerts}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Banners */}
      {loginStatus === 'loading' && (
        <div className="mb-4 p-3 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 text-sm flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin flex-shrink-0" />
          Connexion automatique en cours…
        </div>
      )}
      {loginStatus === 'error' && (
        <div className="mb-4 p-3 rounded-2xl bg-red-50 border border-red-200 text-red-600 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          Échec de la connexion automatique.
        </div>
      )}
      {dataError && (
        <div className="mb-4 p-3 rounded-2xl bg-red-50 border border-red-200 text-red-600 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />{dataError}
        </div>
      )}
      {faultCount > 0 && (
        <div className="mb-4 p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <XCircle className="w-4 h-4 flex-shrink-0" />
          <strong>{faultCount} équipement{faultCount > 1 ? 's' : ''} en panne</strong> — aucune réponse à la dernière commande.
        </div>
      )}

      <section className="grid grid-cols-12 gap-4">

        {/* Météo */}
        <article className="col-span-4 rounded-3xl bg-[#efe1bc] p-5">
          <p className="text-sm text-zinc-600">{displayedDate}</p>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <p className="text-5xl font-semibold text-zinc-800">{displayedTime}</p>
              <p className="text-zinc-700 mt-2">
                {isWeatherLoading ? '-- °C' : weather ? `${Math.round(weather.temperature)} °C` : '-- °C'}
              </p>
              <p className="text-sm text-zinc-600 mt-1">{weather?.locationLabel ?? 'Localisation bâtiment'}</p>
              {weatherError && <p className="text-xs text-red-600 mt-1">{weatherError}</p>}
            </div>
            {weatherIcon}
          </div>
          <div className="mt-4 rounded-2xl bg-white/55 px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-zinc-700">{weatherLabel}</p>
              <p className="text-xs text-zinc-600">Temps réel</p>
            </div>
            <div className="mt-2 flex items-center gap-3 text-xs text-zinc-700">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2 py-1">
                <Droplets className="h-3.5 w-3.5 text-[#5f84ff]" />
                {isWeatherLoading ? '--%' : weather ? `${Math.round(weather.humidity)}%` : '--%'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2 py-1">
                <Wind className="h-3.5 w-3.5 text-zinc-600" />
                {weather ? `${Math.round(weather.windSpeed)} km/h` : '-- km/h'}
              </span>
            </div>
          </div>
        </article>

        {/* Humidité capteur */}
        <article className="col-span-3 rounded-3xl bg-white/75 p-5">
          <div className="flex items-center gap-2 text-zinc-700">
            <Droplets className="w-4 h-4 text-[#5f84ff]" />
            <h3 className="font-semibold">Humidité {OCCUPANT_ROOM_NAME}</h3>
          </div>
          <div className="mt-8 flex items-center gap-4">
            <div className="size-16 rounded-full border-[7px] border-[#7f97f9] border-r-[#e8ecff]" />
            <p className="text-4xl text-zinc-700 font-semibold">
              {isDataLoading ? '...' : latestHum !== null ? `${Math.round(latestHum)}%` : '--'}
            </p>
          </div>
        </article>

        {/* Température capteur */}
        <article className="col-span-4 rounded-3xl bg-white/75 p-5">
          <div className="flex items-center gap-2 text-zinc-700 mb-3">
            <Thermometer className="w-4 h-4 text-orange-400" />
            <h3 className="font-semibold">Température</h3>
          </div>
          <p className="text-4xl font-bold text-zinc-800">
            {isDataLoading ? '...' : latestTemp !== null ? `${latestTemp.toFixed(1)}°C` : '--'}
          </p>
        </article>

        {/* Bannière mode auto */}
        <article className="col-span-12 rounded-2xl bg-white/80 border border-white/90 px-5 py-3 shadow-sm flex items-center justify-between">
          <p className="text-[13px] font-medium text-zinc-600">
            Contrôlez vos équipements ci-dessous — une alerte est envoyée automatiquement si un équipement ne répond pas.
          </p>
          {faultCount > 0 && (
            <span className="text-xs text-red-600 font-medium flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> {faultCount} panne{faultCount > 1 ? 's' : ''} détectée{faultCount > 1 ? 's' : ''}
            </span>
          )}
        </article>

        {/* ── Équipements avec commandes ─────────────────────────────────── */}
        {roomEquipment.length > 0 ? (
          roomEquipment.map(equip => (
            <div key={equip.id} className="col-span-3">
              <EquipmentCard
                equip={equip}
                state={equipStates[equip.id] ?? { status: 'idle' }}
                onCommand={cmd => sendCommand(equip, cmd)}
              />
            </div>
          ))
        ) : (
          // Fallback si la salle n'est pas dans ROOM_EQUIPMENT
          <>
            <article className="col-span-2 rounded-3xl bg-[#efe7d4] p-4">
              <h4 className="font-semibold text-zinc-700">Smart Light</h4>
              <Lightbulb className="w-12 h-12 text-zinc-300 mt-4" />
              <p className="text-xs text-zinc-400 mt-2">Non configuré</p>
            </article>
            <article className="col-span-2 rounded-3xl bg-[#efe7d4] p-4">
              <h4 className="font-semibold text-zinc-700">Air Conditioner</h4>
              <Snowflake className="w-12 h-12 text-zinc-300 mt-4" />
              <p className="text-xs text-zinc-400 mt-2">Non configuré</p>
            </article>
            <article className="col-span-2 rounded-3xl bg-[#efe7d4] p-4">
              <h4 className="font-semibold text-zinc-700">Volet Roulant</h4>
              <div className="mt-4 flex items-center gap-2">
                <button className="size-9 rounded-xl bg-white/80 border border-white text-zinc-300"><ArrowUp className="w-4 h-4 mx-auto" /></button>
                <button className="size-9 rounded-xl bg-white/80 border border-white text-zinc-300"><Square className="w-4 h-4 mx-auto" /></button>
                <button className="size-9 rounded-xl bg-white/80 border border-white text-zinc-300"><ArrowDown className="w-4 h-4 mx-auto" /></button>
              </div>
              <p className="text-xs text-zinc-400 mt-2">Non configuré</p>
            </article>
          </>
        )}

        {/* Smart Lighting */}
        <article className="col-span-4 row-span-2 rounded-3xl bg-white/75 p-5">
          <h3 className="font-semibold text-zinc-700 mb-3">Smart Lighting</h3>
          <div className="flex gap-2 text-xs mb-6">
            <span className="px-3 py-1 rounded-full bg-zinc-100 text-zinc-600">13 watt</span>
            <span className="px-3 py-1 rounded-full bg-zinc-100 text-zinc-600">17 watt</span>
            <span className="px-3 py-1 rounded-full bg-[#f4b400] text-white">21 watt</span>
          </div>
          <div className="mx-auto size-40 rounded-full border-[12px] border-[#f4b400] border-l-[#e6eaee] border-b-[#e6eaee] grid place-items-center">
            <div className="text-center">
              <p className="text-4xl font-semibold text-zinc-700">80%</p>
              <p className="text-xs text-zinc-500">Intensity</p>
            </div>
          </div>
        </article>

        {/* Thermostat */}
        <article className="col-span-4 row-span-2 rounded-3xl bg-white/75 p-5">
          <div className="flex items-center justify-between mb-5">
            <h3 className="font-semibold text-zinc-700">Thermostat</h3>
            <span className="text-3xl font-semibold text-zinc-700">
              {isDataLoading ? '--' : latestTemp !== null ? `${latestTemp.toFixed(1)}°` : '--'}
            </span>
          </div>
          <div className="mx-auto size-40 rounded-full border-[12px] border-[#f4b400] border-l-[#e6eaee] border-b-[#e6eaee] grid place-items-center">
            <Thermometer className="w-9 h-9 text-zinc-500" />
          </div>
        </article>

        {/* Signaler un problème */}
        <article className="col-span-4 row-span-2 rounded-3xl bg-white/75 p-5">
          <div className="flex items-center gap-2 mb-5">
            <AlertTriangle className="w-5 h-5 text-[#f4b400]" />
            <h3 className="font-semibold text-zinc-700">Signaler un problème</h3>
          </div>
          <div className="space-y-3">
            {['Climatisation en panne', 'Éclairage défectueux', 'Thermostat instable', 'Ventilation bruyante'].map(issue => (
              <button
                key={issue}
                onClick={() => setSelectedReport(issue === selectedReport ? null : issue)}
                className={`w-full text-left px-4 py-3 rounded-2xl transition-colors text-zinc-700
                  ${selectedReport === issue
                    ? 'bg-[#f4b400] text-white'
                    : 'bg-[#efe7d4] hover:bg-[#e8ddc4]'
                  }`}
              >
                {issue}
              </button>
            ))}
          </div>
          <button
            onClick={handleReport}
            disabled={!selectedReport || reportSent}
            className={`mt-6 w-full py-3 rounded-2xl transition-colors font-medium
              ${reportSent
                ? 'bg-green-500 text-white'
                : selectedReport
                  ? 'bg-[#f4b400] text-white hover:bg-[#e2a800]'
                  : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
              }`}
          >
            {reportSent ? '✓ Signalement envoyé' : 'Envoyer un signalement'}
          </button>
        </article>

      </section>
    </div>
  );
}