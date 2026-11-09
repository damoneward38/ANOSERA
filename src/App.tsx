/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Activity, Bluetooth, Cpu, Share2, ChevronRight } from 'lucide-react';

// --- Types ---
interface LogEntry {
  id: string;
  timestamp: string;
  message: string;
  type: 'info' | 'warning' | 'success';
}

interface Stat {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
}

// --- Components ---

const SignalVisualizer = ({ values, isAnomalyDetected, connected }: { values: number[]; isAnomalyDetected: boolean; connected: boolean }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const visible = values.slice(-200);
    if (visible.length === 0) return;

    const min = Math.min(...visible);
    const max = Math.max(...visible);
    const range = max - min || 1;
    const padding = 24;
    const toY = (value: number) => padding + (1 - (value - min) / range) * (canvas.height - padding * 2);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (canvas.height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    visible.forEach((value, index) => {
      const x = visible.length === 1 ? canvas.width : (index / (visible.length - 1)) * canvas.width;
      const y = toY(value);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
    gradient.addColorStop(0, 'rgba(124, 58, 237, 0)');
    gradient.addColorStop(0.5, isAnomalyDetected ? '#f59e0b' : '#7c3aed');
    gradient.addColorStop(1, isAnomalyDetected ? '#f59e0b' : '#7c3aed');
    ctx.strokeStyle = gradient;
    ctx.stroke();

    const last = visible[visible.length - 1];
    ctx.shadowBlur = isAnomalyDetected ? 18 : 8;
    ctx.shadowColor = isAnomalyDetected ? '#f59e0b' : '#7c3aed';
    ctx.fillStyle = isAnomalyDetected ? '#f59e0b' : '#7c3aed';
    ctx.beginPath();
    ctx.arc(canvas.width - 2, toY(last), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }, [values, isAnomalyDetected]);

  return (
    <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
      <canvas ref={canvasRef} width={800} height={300} className="w-full h-auto opacity-80" />

      {!connected && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/20 pointer-events-none">
          <Bluetooth size={28} className="text-white/30 mb-3" />
          <p className="font-mono text-[11px] uppercase tracking-widest text-white/40">No BLE sensor connected</p>
          <p className="font-mono text-[9px] text-white/25 mt-1">Connect a device to stream real GATT notifications.</p>
        </div>
      )}

      <AnimatePresence>
        {isAnomalyDetected && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            className="absolute top-1/2 left-2/3 -translate-y-1/2 flex flex-col items-center pointer-events-none"
          >
            <div className="w-20 h-64 border-l-2 border-r-2 border-accent-a bg-linear-to-t from-accent-a/20 to-transparent shadow-[0_0_30px_rgba(245,158,11,0.4)] flex items-start justify-center pt-4">
              <span className="font-mono text-[10px] text-accent-a bg-black/80 px-2 py-0.5 border border-accent-a">ANOMALY</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default function App() {
  const [logs, setLogs] = useState<LogEntry[]>([
    { id: crypto.randomUUID(), timestamp: new Date().toLocaleTimeString('en-GB', { hour12: false }), message: 'Web Bluetooth idle. No BLE sensor connected.', type: 'info' },
  ]);
  const [isAnomalyDetected, setIsAnomalyDetected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [serviceCount, setServiceCount] = useState(0);
  const [signalValues, setSignalValues] = useState<number[]>([]);
  const [stats, setStats] = useState({ signals: 0, anomalies: 0 });
  const deviceRef = useRef<any>(null);
  const anomalyWindowRef = useRef<number[]>([]);

  const addLog = (message: string, type: 'info' | 'warning' | 'success' = 'info') => {
    const timestamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
    setLogs(prev => [{ id: crypto.randomUUID(), timestamp, message, type }, ...prev].slice(0, 15));
  };

  const handleNotification = (event: Event) => {
    const characteristic = event.target as any;
    const value = characteristic?.value as DataView | undefined;
    if (!value || value.byteLength === 0) return;

    const sample = value.byteLength >= 2 ? value.getUint16(0, true) : value.getUint8(0);
    const samples = anomalyWindowRef.current;
    samples.push(sample);
    if (samples.length > 60) samples.shift();

    let anomaly = false;
    if (samples.length >= 20) {
      const mean = samples.reduce((total, item) => total + item, 0) / samples.length;
      const variance = samples.reduce((total, item) => total + (item - mean) ** 2, 0) / samples.length;
      const std = Math.sqrt(variance);
      anomaly = std > 0 && Math.abs(sample - mean) > 3 * std;
    }

    setSignalValues(prev => [...prev, sample].slice(-500));
    setStats(prev => ({ signals: prev.signals + 1, anomalies: prev.anomalies + (anomaly ? 1 : 0) }));

    if (anomaly) {
      setIsAnomalyDetected(true);
      addLog(`ANOMALY: ${sample} exceeds 3σ rolling threshold`, 'warning');
      globalThis.setTimeout(() => setIsAnomalyDetected(false), 2000);
    }
  };

  const connectSensor = async () => {
    const bluetooth = (navigator as any).bluetooth;
    if (!bluetooth) {
      addLog('Web Bluetooth is unavailable. Use a Chromium browser with Bluetooth access.', 'warning');
      return;
    }
    setConnectionStatus('connecting');
    addLog('Requesting a BLE device from the browser chooser...', 'info');
    try {
      const device = await bluetooth.requestDevice({ acceptAllDevices: true });
      deviceRef.current = device;
      device.addEventListener('gattserverdisconnected', () => {
        setConnectionStatus('disconnected');
        addLog('BLE device disconnected. Monitoring stopped.', 'warning');
      });
      const server = await device.gatt?.connect();
      if (!server) throw new Error('GATT server connection failed.');
      const services = await server.getPrimaryServices();
      let streams = 0;
      for (const service of services) {
        const characteristics = await service.getCharacteristics();
        for (const characteristic of characteristics) {
          if (characteristic.properties.notify || characteristic.properties.indicate) {
            await characteristic.startNotifications();
            characteristic.addEventListener('characteristicvaluechanged', handleNotification);
            streams++;
          }
        }
      }
      if (streams === 0) throw new Error('No notifiable GATT characteristic was found on this device.');
      setDeviceName(device.name || 'Unnamed BLE device');
      setServiceCount(services.length);
      setConnectionStatus('connected');
      addLog(`BLE connected: ${device.name || 'unnamed device'} (${services.length} services, ${streams} streams).`, 'success');
    } catch (error) {
      setConnectionStatus('error');
      addLog(`BLE connection failed: ${error instanceof Error ? error.message : String(error)}`, 'warning');
    }
  };

  const disconnectSensor = () => {
    deviceRef.current?.gatt?.disconnect();
    deviceRef.current = null;
    setConnectionStatus('disconnected');
    setDeviceName(null);
    setServiceCount(0);
    addLog('BLE sensor disconnected by operator.', 'info');
  };

  const exportSignalCsv = () => {
    if (signalValues.length === 0) {
      addLog('No signal samples are available to export.', 'warning');
      return;
    }
    const csv = ['sample,value', ...signalValues.map((value, index) => `${index},${value}`)].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `anosera-signals-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    addLog(`Exported ${signalValues.length} BLE sample(s) to CSV.`, 'success');
  };

  useEffect(() => () => {
    deviceRef.current?.gatt?.disconnect();
  }, []);

  const mean = useMemo(() => signalValues.length ? signalValues.reduce((total, value) => total + value, 0) / signalValues.length : null, [signalValues]);
  const stdDev = useMemo(() => {
    if (signalValues.length === 0 || mean === null) return null;
    return Math.sqrt(signalValues.reduce((total, value) => total + (value - mean) ** 2, 0) / signalValues.length);
  }, [signalValues, mean]);
  const statusColor = connectionStatus === 'connected' ? '#00ff88' : connectionStatus === 'connecting' ? '#f59e0b' : '#ff4488';

  return (
    <div className="relative w-full h-screen bg-bg text-[#e8e0ff] select-none">
      <div className="atmosphere" />
      <div className="grid-overlay" />

      {/* Main Container */}
      <div className="relative z-10 grid grid-cols-[280px_1fr_280px] grid-rows-[80px_1fr_100px] h-full p-6 gap-5">
        
        {/* Header */}
        <header className="col-span-3 flex justify-between items-center border-b border-glass-border pb-4">
          <div className="flex flex-col">
            <div className="text-2xl font-black tracking-[0.2em] text-white flex items-center gap-2">
              <span className="text-accent-p">ANO</span>SERA
            </div>
          </div>
          
          <div className="flex items-center gap-12">
            <div className="text-xl font-serif text-accent-a tracking-wider" dir="rtl">
              אָנוֹסֵרָה
            </div>
            <div className="font-mono text-xs text-accent-c flex items-center gap-2">
              <span className="flex h-2 w-2 relative">
                {connectionStatus === 'connected' && <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ backgroundColor: statusColor }}></span>}
                <span className="relative inline-flex rounded-full h-2 w-2" style={{ backgroundColor: statusColor }}></span>
              </span>
              SYSTEM STATUS: <span className="font-bold" style={{ color: statusColor }}>{connectionStatus.toUpperCase()}</span>
            </div>
          </div>
        </header>

        {/* Left Sidebar: Specs */}
        <aside className="flex flex-col gap-4 overflow-y-auto pr-2">
          <section className="panel space-y-4">
            <h3 className="panel-title flex items-center gap-2">
              <Cpu size={14} /> AI Engine Specs
            </h3>
            <div className="space-y-3">
              <div className="group">
                <span className="spec-label">Detector</span>
                <span className="spec-value group-hover:text-accent-p transition-colors">Rolling z-score (3σ)</span>
              </div>
              <div className="group">
                <span className="spec-label">Runtime</span>
                <span className="spec-value group-hover:text-accent-c transition-colors">On-device JavaScript</span>
              </div>
              <div className="group">
                <span className="spec-label">Data Source</span>
                <span className="spec-value group-hover:text-accent-a transition-colors">Web Bluetooth GATT</span>
              </div>
            </div>
          </section>

          <section className="panel space-y-4">
            <h3 className="panel-title flex items-center gap-2">
              <Bluetooth size={14} /> BLE Interface
            </h3>
            <div className="space-y-3">
              <div className="group">
                <span className="spec-label">Device</span>
                <span className="spec-value group-hover:text-accent-p transition-colors truncate max-w-[150px]">{deviceName || 'Not connected'}</span>
              </div>
              <div className="group">
                <span className="spec-label">GATT Services</span>
                <span className="spec-value group-hover:text-accent-c transition-colors">{serviceCount || '—'}</span>
              </div>
              <div className="group">
                <span className="spec-label">Notifications</span>
                <span className="spec-value group-hover:text-accent-a transition-colors">{stats.signals.toLocaleString()}</span>
              </div>
            </div>
          </section>

          <button type="button" onClick={exportSignalCsv} className="panel flex-1 flex flex-col justify-center items-center text-center p-6 border-dashed border-accent-p/30 group cursor-pointer hover:bg-accent-p/5">
             <Share2 className="text-accent-p mb-2 group-hover:scale-110 transition-transform" size={24} />
             <span className="font-mono text-[10px] text-accent-p uppercase tracking-widest">Export Signal CSV</span>
             <span className="font-mono text-[9px] text-white/30 mt-1">{signalValues.length} sample(s)</span>
          </button>
        </aside>

        {/* Center: Hero Viz */}
        <main className="relative flex flex-col justify-center items-center">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <motion.div 
              animate={{ 
                scale: [1, 1.2, 1],
                opacity: [0.1, 0.2, 0.1]
              }}
              transition={{ duration: 4, repeat: Infinity }}
              className="w-96 h-96 rounded-full bg-linear-to-br from-accent-p/20 to-accent-c/20 blur-[60px]"
            />
          </div>
          
          <SignalVisualizer values={signalValues} isAnomalyDetected={isAnomalyDetected} connected={connectionStatus === 'connected'} />

          <div className="mt-8 text-center max-w-lg">
            <motion.h1 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-5xl font-light tracking-tight text-white mb-4"
            >
              Reveal the <span className="font-bold text-accent-p">Hidden</span>
            </motion.h1>
            <motion.p 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="text-white/60 text-sm leading-relaxed"
            >
              The first browser-based AI engine that detects sub-perceptual anomalies 
              in hardware sensor signals before they manifest as failure.
              Running entirely on the edge via WebBluetooth.
            </motion.p>
          </div>
        </main>

        {/* Right Sidebar: Activity Feed */}
        <aside className="flex flex-col gap-4">
          <section className="panel flex-1 flex flex-col overflow-hidden">
            <h3 className="panel-title flex items-center gap-2 shrink-0">
              <Activity size={14} /> Live Signal Log
            </h3>
            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
              <AnimatePresence initial={false}>
                {logs.map((log) => (
                  <motion.div
                    key={log.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="feed-item"
                  >
                    <span className="feed-ts">[{log.timestamp}]</span>
                    <span className={`feed-msg ${log.type === 'warning' ? 'feed-msg-warning' : ''}`}>
                      {log.message}
                    </span>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>

          <section className="panel min-h-[120px] flex flex-col justify-between">
            <div className="flex justify-between items-start">
               <div className="font-mono text-[9px] text-accent-c tracking-tighter uppercase">Signal Statistics</div>
               <div className="h-4 w-12 bg-white/5 rounded-full overflow-hidden">
                  <div className="h-full bg-accent-c transition-all" style={{ width: `${Math.min(100, (signalValues.length / 500) * 100)}%` }} />
               </div>
            </div>
            <div className="text-2xl font-mono text-white flex items-baseline gap-1">
              {mean === null ? '—' : mean.toFixed(1)}<span className="text-[10px] text-white/40">μ</span>
            </div>
            <div className="flex justify-between text-[9px] font-mono text-white/40 mt-2">
              <span>σ {stdDev === null ? '—' : stdDev.toFixed(2)}</span>
              <span>{signalValues.length} / 500 samples</span>
            </div>
            <div className="h-1 w-full bg-white/5 rounded-full mt-2">
               <div className="h-full bg-white/20 rounded-full transition-all" style={{ width: `${Math.min(100, (signalValues.length / 500) * 100)}%` }} />
            </div>
          </section>
        </aside>

        {/* Footer: Stats */}
        <footer className="col-span-3 flex justify-around items-center bg-accent-p/5 rounded-[50px] border border-glass-border px-8">
          <div className="text-center group cursor-default">
            <span className="block text-2xl font-bold text-white group-hover:text-accent-p transition-colors">
              {stats.signals.toLocaleString()}
            </span>
            <span className="text-[10px] uppercase tracking-widest text-accent-c group-hover:opacity-80 transition-opacity">Signals Scanned</span>
          </div>

          <div className="text-center group cursor-default">
            <motion.span 
              animate={isAnomalyDetected ? { color: '#f59e0b', scale: 1.1 } : { color: '#ffffff', scale: 1 }}
              className="block text-2xl font-bold text-white"
            >
              {stats.anomalies}
            </motion.span>
            <span className="text-[10px] uppercase tracking-widest text-accent-c group-hover:opacity-80 transition-opacity">Anomalies Caught</span>
          </div>

          <button onClick={connectionStatus === 'connected' ? disconnectSensor : connectSensor} disabled={connectionStatus === 'connecting'} className="bg-accent-p text-white px-10 py-3.5 rounded-lg font-mono font-bold text-sm tracking-widest cursor-pointer shadow-[0_0_20px_rgba(124,58,237,0.4)] hover:shadow-[0_0_40px_rgba(124,58,237,0.6)] hover:-translate-y-0.5 transition-all active:scale-95 flex items-center gap-3 disabled:opacity-50">
            {connectionStatus === 'connecting' ? 'CONNECTING…' : connectionStatus === 'connected' ? 'DISCONNECT SENSOR' : 'CONNECT SENSOR'} <ChevronRight size={16} />
          </button>

          <div className="text-center group cursor-default">
            <span className="block text-2xl font-bold text-white group-hover:text-accent-p transition-colors">—</span>
            <span className="text-[10px] uppercase tracking-widest text-accent-c group-hover:opacity-80 transition-opacity">Precision (needs labels)</span>
          </div>

          <div className="text-center group cursor-default">
            <span className="block text-2xl font-bold text-white group-hover:text-accent-p transition-colors">{signalValues.length.toLocaleString()}</span>
            <span className="text-[10px] uppercase tracking-widest text-accent-c group-hover:opacity-80 transition-opacity">Buffer Samples</span>
          </div>
        </footer>

      </div>
    </div>
  );
}
