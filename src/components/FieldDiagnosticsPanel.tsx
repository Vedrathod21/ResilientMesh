import { useState } from 'react';
import {
  Activity,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import type { DurableStoreStatus } from '../data/MeshStore';
import type { Peer } from '../models/Peer';
import type { DiagnosticEvent, MeshMetrics } from '../network/MeshConnectionManager';

export interface FieldTrialChecklistState {
  environment: 'browser-lab' | 'android-2phone' | 'android-3phone' | 'lora-hybrid';
  steps: Record<string, 'untested' | 'pass' | 'fail'>;
  notes: string;
}

const TRIAL_STEPS = [
  { id: '2.1-2.4', label: '2.1–2.4 Discovery, Trust Key-Pinning & Reload Persistence' },
  { id: '2.5-2.7', label: '2.5–2.7 Direct Delivery, Mid-Send Drop & Store-Flush' },
  { id: '2.8-2.11', label: '2.8–2.11 GPS Denied SOS, Process Death & Power-Saver Boost' },
  { id: '3.1-3.3', label: '3.1–3.3 3-Node Chain A—B—C Relay & E2E Policy A Privacy' },
  { id: '3.4-3.6', label: '3.4–3.6 Duplicate Storm Dedup & SOS Queue Overflow Priority' },
  { id: '5.1', label: '5.1 Meshtastic BLE / USB Serial / Sim LoRa Bridge & Anti-Loop' },
] as const;

interface FieldDiagnosticsPanelProps {
  localName: string;
  peers: Peer[];
  blockedPeers: string[];
  metrics: MeshMetrics;
  durableStatus: DurableStoreStatus;
  logs: DiagnosticEvent[];
  debugOverlay: boolean;
  onToggleDebugOverlay: (enabled: boolean) => void;
  onRenameNode: (nextName: string) => void;
  onToggleBlockPeer: (peerName: string, blocked: boolean) => void;
  onSimulateDuplicateStorm: () => void;
  onCopyReport: (trialEvidence: FieldTrialChecklistState) => void;
  onClearLogs: () => void;
  onClearDurableState: () => void;
}

function formatLogTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function FieldDiagnosticsPanel({
  localName,
  peers,
  blockedPeers,
  metrics,
  durableStatus,
  logs,
  debugOverlay,
  onToggleDebugOverlay,
  onRenameNode,
  onToggleBlockPeer,
  onSimulateDuplicateStorm,
  onCopyReport,
  onClearLogs,
  onClearDurableState,
}: FieldDiagnosticsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [showSignOff, setShowSignOff] = useState(false);
  const [aliasInput, setAliasInput] = useState(localName);
  const [trialState, setTrialState] = useState<FieldTrialChecklistState>({
    environment: 'browser-lab',
    steps: {},
    notes: '',
  });

  const uniquePeerNames = Array.from(
    new Set([...peers.map((p) => p.name), ...blockedPeers])
  ).sort();

  const passCount = TRIAL_STEPS.filter((s) => trialState.steps[s.id] === 'pass').length;

  const handleApplyAlias = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = aliasInput.trim();
    if (!trimmed || trimmed === localName) return;
    onRenameNode(trimmed);
  };

  const cycleStepStatus = (id: string) => {
    setTrialState((prev) => {
      const cur = prev.steps[id] ?? 'untested';
      const next: 'untested' | 'pass' | 'fail' =
        cur === 'untested' ? 'pass' : cur === 'pass' ? 'fail' : 'untested';
      return {
        ...prev,
        steps: { ...prev.steps, [id]: next },
      };
    });
  };

  return (
    <section className="bg-[#101827] border border-[#252F3D] rounded-xl p-4 space-y-3">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between text-sm font-semibold text-[#F4F3EF] cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#C8A96B]" aria-hidden="true" />
          Field-Test Diagnostics
        </span>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-[#929CAB]" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#929CAB]" aria-hidden="true" />
        )}
      </button>

      {!expanded ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#929CAB]">
          <span>
            TX {metrics.messagesSent} · RX {metrics.messagesReceived} · FWD {metrics.messagesRelayed}
          </span>
          <span>DEDUP {metrics.duplicatesSuppressed}</span>
        </div>
      ) : (
        <div className="space-y-4 pt-1 border-t border-[#252F3D]">
          {/* Node Alias for 2-node / 3-node test clarity */}
          <form onSubmit={handleApplyAlias} className="space-y-1.5">
            <label htmlFor="node-alias-input" className="block text-xs text-[#AAB7C8]">
              Tab Node Alias (persists per tab on reload)
            </label>
            <div className="flex gap-2">
              <input
                id="node-alias-input"
                type="text"
                value={aliasInput}
                onChange={(e) => setAliasInput(e.target.value)}
                placeholder="Phone-A"
                maxLength={24}
                className="flex-1 min-w-0 bg-[#080F1D] border border-[#252F3D] rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-[#030509] bg-[#C8A96B] rounded-lg hover:bg-[#d5b97f] transition-colors shrink-0 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </form>

          {/* Message Debug Overlay Toggle */}
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="debug-overlay-toggle"
              className="text-xs text-[#D9E0E8] cursor-pointer select-none"
            >
              Show hop / type / TTL overlay on messages
            </label>
            <input
              id="debug-overlay-toggle"
              type="checkbox"
              checked={debugOverlay}
              onChange={(e) => onToggleDebugOverlay(e.target.checked)}
              className="w-4 h-4 accent-[#C8A96B] cursor-pointer"
            />
          </div>

          {/* Metrics Grid */}
          <div className="grid grid-cols-4 gap-1.5 text-center font-mono-tabular">
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">TX</div>
              <div className="text-xs font-semibold text-[#F4F3EF]">{metrics.messagesSent}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">RX</div>
              <div className="text-xs font-semibold text-[#4CAF50]">{metrics.messagesReceived}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">FWD</div>
              <div className="text-xs font-semibold text-[#C8A96B]">{metrics.messagesRelayed}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">DEDUP</div>
              <div className="text-xs font-semibold text-[#D9E0E8]">
                {metrics.duplicatesSuppressed}
              </div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">EXPIRE</div>
              <div className="text-xs font-semibold text-[#AAB7C8]">{metrics.expiredDropped}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">OVFLW</div>
              <div className="text-xs font-semibold text-[#FFC107]">{metrics.queueOverflows}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">BAD</div>
              <div className="text-xs font-semibold text-[#F44336]">{metrics.malformedDropped}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">TX-ERR</div>
              <div className="text-xs font-semibold text-[#F44336]">{metrics.midSendFailures}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5 col-span-2">
              <div className="text-[10px] text-[#929CAB]">E2E ENC / DEC</div>
              <div className="text-xs font-semibold text-[#4CAF50]">
                {metrics.cryptoEncrypted} / {metrics.cryptoDecrypted}
              </div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">AUTH ERR</div>
              <div className="text-xs font-semibold text-[#F44336]">{metrics.cryptoFailures}</div>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
              <div className="text-[10px] text-[#929CAB]">HB / BOOST</div>
              <div className="text-xs font-semibold text-[#D9E0E8]">
                {metrics.heartbeatsEmitted}/{metrics.sosBoostsTriggered}
              </div>
            </div>
          </div>

          {/* 3-Node Lab Link Filter */}
          <div className="space-y-1.5 border-t border-[#252F3D] pt-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#AAB7C8]">
              <ShieldAlert className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
              3-Node Chain Link Filter (Lab Topology)
            </div>
            <p className="text-[11px] text-[#929CAB] leading-relaxed">
              Block direct RF link between A and C to force multi-hop relay through B.
            </p>
            {uniquePeerNames.length === 0 ? (
              <p className="text-[11px] text-[#929CAB] italic">No peers discovered yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {uniquePeerNames.map((name) => {
                  const isBlocked = blockedPeers.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => onToggleBlockPeer(name, !isBlocked)}
                      className={`px-2.5 py-1 text-[11px] font-mono-tabular rounded-lg border transition-colors cursor-pointer ${
                        isBlocked
                          ? 'bg-[#B71C1C]/20 border-[#F44336]/60 text-[#F44336]'
                          : 'bg-[#080F1D] border-[#252F3D] text-[#D9E0E8] hover:border-[#C8A96B]/60'
                      }`}
                    >
                      {isBlocked ? `Blocked: ${name}` : `Block: ${name}`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Field-Trial Sign-Off Checklist (exported in JSON Report) */}
          <div className="space-y-2 border-t border-[#252F3D] pt-3">
            <button
              type="button"
              onClick={() => setShowSignOff((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-medium text-[#AAB7C8] hover:text-[#F4F3EF] cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
                Field-Trial Sign-Off ({passCount}/{TRIAL_STEPS.length} passed)
              </span>
              {showSignOff ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            {showSignOff && (
              <div className="space-y-2 bg-[#080F1D] border border-[#252F3D] rounded-lg p-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#929CAB]">Environment</span>
                  <select
                    aria-label="Field trial environment"
                    value={trialState.environment}
                    onChange={(e) =>
                      setTrialState((prev) => ({
                        ...prev,
                        environment: e.target.value as FieldTrialChecklistState['environment'],
                      }))
                    }
                    className="bg-[#101827] border border-[#252F3D] rounded px-2 py-1 text-[11px] text-[#D9E0E8]"
                  >
                    <option value="browser-lab">Browser Lab (BroadcastChannel)</option>
                    <option value="android-2phone">Physical 2-Phone Trial</option>
                    <option value="android-3phone">Physical 3-Phone Chain</option>
                    <option value="lora-hybrid">Phone + Meshtastic LoRa Hybrid</option>
                  </select>
                </div>

                <div className="space-y-1">
                  {TRIAL_STEPS.map((step) => {
                    const status = trialState.steps[step.id] ?? 'untested';
                    const badgeClass =
                      status === 'pass'
                        ? 'text-[#4CAF50] border-[#4CAF50]/50 bg-[#4CAF50]/10'
                        : status === 'fail'
                          ? 'text-[#F44336] border-[#F44336]/50 bg-[#B71C1C]/20'
                          : 'text-[#929CAB] border-[#252F3D] bg-[#101827]';
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => cycleStepStatus(step.id)}
                        className="w-full flex items-center justify-between gap-2 text-left text-[11px] py-1 px-1.5 rounded hover:bg-[#101827] cursor-pointer"
                      >
                        <span className="text-[#D9E0E8] truncate">{step.label}</span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular uppercase border rounded shrink-0 ${badgeClass}`}
                        >
                          {status}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  aria-label="Field trial distance and battery notes"
                  value={trialState.notes}
                  onChange={(e) =>
                    setTrialState((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Notes: distance (m), walls, battery %/hr, radio board…"
                  className="w-full bg-[#101827] border border-[#252F3D] rounded px-2.5 py-1.5 text-[11px] text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
                />
              </div>
            )}
          </div>

          {/* Durable Storage (Process-Death Survival) */}
          <div className="space-y-1.5 border-t border-[#252F3D] pt-3">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#AAB7C8]">
              <span className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
                Durable Store (Reload / Crash Safe)
              </span>
              <button
                type="button"
                onClick={onClearDurableState}
                className="text-[11px] text-[#929CAB] hover:text-[#F44336] transition-colors cursor-pointer"
              >
                Reset Store
              </button>
            </div>
            <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg px-2.5 py-2 text-[11px] font-mono-tabular text-[#D9E0E8] space-y-0.5">
              <div>
                Restored on boot: {durableStatus.restoredMessages} msgs ·{' '}
                {durableStatus.restoredQueued} queued · {durableStatus.restoredSeenIds} seen
              </div>
              {durableStatus.prunedOnWake > 0 && (
                <div className="text-[#FFC107]">
                  Pruned {durableStatus.prunedOnWake} expired entry(s) on wake
                </div>
              )}
              {durableStatus.lastError && (
                <div className="text-[#F44336]">Write error: {durableStatus.lastError}</div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 border-t border-[#252F3D] pt-3">
            <button
              type="button"
              onClick={onSimulateDuplicateStorm}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 transition-colors cursor-pointer"
            >
              <Zap className="w-3 h-3 text-[#C8A96B]" aria-hidden="true" />
              Test 5x Duplicate Storm
            </button>
            <button
              type="button"
              onClick={() => onCopyReport(trialState)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 transition-colors cursor-pointer"
            >
              <Copy className="w-3 h-3 text-[#C8A96B]" aria-hidden="true" />
              Copy JSON Report
            </button>
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#929CAB] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:text-[#F44336] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              Clear Log
            </button>
          </div>

          {/* Diagnostic Event Trace */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#AAB7C8]">
              Recent Protocol Events ({logs.length})
            </div>
            <div className="max-h-44 overflow-y-auto bg-[#080F1D] border border-[#252F3D] rounded-lg p-2 space-y-1 font-mono-tabular text-[11px]">
              {logs.length === 0 ? (
                <div className="text-[#929CAB]">No events recorded</div>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-2 leading-snug">
                    <span className="text-[#929CAB] shrink-0">
                      {formatLogTime(entry.timestamp)}
                    </span>
                    <span className="text-[#C8A96B] font-semibold shrink-0">[{entry.kind}]</span>
                    <span className="text-[#D9E0E8] break-words">{entry.detail}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
