import { useState } from 'react';
import { Bluetooth, ChevronDown, ChevronUp, Lock, Radio, Send, Usb } from 'lucide-react';
import type { BridgeStats } from '../hardware/BridgeRouter';
import { type MeshtasticSnapshot, MESHTASTIC_UUIDS } from '../hardware/MeshtasticBridge';
import type { DiscoveryPhase, DiscoveryProfileSpec } from '../network/DiscoveryProfile';

interface HardwareBridgePanelProps {
  radioSnapshot: MeshtasticSnapshot;
  bridgeStats: BridgeStats;
  checklist: string[];
  localName: string;
  autoAcceptTrusted: boolean;
  pendingStoreSize: number;
  seenCount: number;
  cryptoEnabled: boolean;
  localKeyFingerprint: string;
  discoverySpec: DiscoveryProfileSpec;
  discoveryPhase: DiscoveryPhase;
  heartbeatsEmitted: number;
  onConnectSimulatedRadio: () => void;
  onConnectBleRadio: () => void;
  onConnectSerialRadio: () => void;
  onDisconnectRadio: () => void;
  onSimulateInboundRadio: (fromNode: string, text: string, isEmergency: boolean) => void;
  onSimulateRelayHop: (hopCount: number) => void;
  onToggleAutoAccept: (enabled: boolean) => void;
}

export function HardwareBridgePanel({
  radioSnapshot,
  bridgeStats,
  checklist,
  localName,
  autoAcceptTrusted,
  pendingStoreSize,
  seenCount,
  cryptoEnabled,
  localKeyFingerprint,
  discoverySpec,
  discoveryPhase,
  heartbeatsEmitted,
  onConnectSimulatedRadio,
  onConnectBleRadio,
  onConnectSerialRadio,
  onDisconnectRadio,
  onSimulateInboundRadio,
  onSimulateRelayHop,
  onToggleAutoAccept,
}: HardwareBridgePanelProps) {
  const [radioInput, setRadioInput] = useState('');
  const [radioEmergency, setRadioEmergency] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);

  const handleRadioSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = radioInput.trim();
    if (!trimmed) return;
    onSimulateInboundRadio('RM-LoRa-Remote', trimmed, radioEmergency);
    setRadioInput('');
  };

  return (
    <aside className="space-y-4">
      {/* Phase 5 + Priority 5: Meshtastic / LoRa Bridge */}
      <section className="bg-[#101827] border border-[#252F3D] rounded-xl p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#C8A96B]" aria-hidden="true" />
              Meshtastic / LoRa Bridge
            </h2>
            <p className="text-xs text-[#929CAB] mt-0.5">{radioSnapshot.statusText}</p>
          </div>

          {radioSnapshot.isConnected && (
            <button
              type="button"
              onClick={onDisconnectRadio}
              className="px-3 py-1.5 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#F44336]/60 hover:text-[#F44336] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
            >
              Disconnect
            </button>
          )}
        </div>

        {!radioSnapshot.isConnected && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={onConnectSimulatedRadio}
                className="px-3 py-1.5 text-xs font-semibold text-[#030509] bg-[#C8A96B] rounded-lg hover:bg-[#d5b97f] transition-colors whitespace-nowrap cursor-pointer"
              >
                Connect Sim Radio
              </button>
              <button
                type="button"
                disabled={!radioSnapshot.capabilities.webBluetoothSupported}
                onClick={onConnectBleRadio}
                title={
                  radioSnapshot.capabilities.webBluetoothSupported
                    ? 'Pair physical Meshtastic BLE radio'
                    : 'Web Bluetooth unavailable in this browser'
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  radioSnapshot.capabilities.webBluetoothSupported
                    ? 'bg-[#080F1D] border-[#252F3D] text-[#D9E0E8] hover:border-[#C8A96B]/60 cursor-pointer'
                    : 'bg-[#080F1D]/50 border-[#252F3D]/60 text-[#929CAB]/60 cursor-not-allowed'
                }`}
              >
                <Bluetooth className="w-3.5 h-3.5" aria-hidden="true" />
                BLE Radio
              </button>
              <button
                type="button"
                disabled={!radioSnapshot.capabilities.webSerialSupported}
                onClick={onConnectSerialRadio}
                title={
                  radioSnapshot.capabilities.webSerialSupported
                    ? 'Connect USB-OTG Serial Meshtastic node (115200 baud)'
                    : 'Web Serial unavailable in this browser'
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  radioSnapshot.capabilities.webSerialSupported
                    ? 'bg-[#080F1D] border-[#252F3D] text-[#D9E0E8] hover:border-[#C8A96B]/60 cursor-pointer'
                    : 'bg-[#080F1D]/50 border-[#252F3D]/60 text-[#929CAB]/60 cursor-not-allowed'
                }`}
              >
                <Usb className="w-3.5 h-3.5" aria-hidden="true" />
                USB Serial
              </button>
            </div>
            <p className="text-[11px] text-[#929CAB] leading-relaxed">
              {radioSnapshot.capabilities.note}
            </p>
          </div>
        )}

        {radioSnapshot.lastError && (
          <div className="bg-[#B71C1C]/15 border border-[#F44336]/45 rounded-lg px-2.5 py-1.5 text-[11px] text-[#F44336]">
            {radioSnapshot.lastError}
          </div>
        )}

        {radioSnapshot.nodes.length > 0 && (
          <div className="border-t border-[#252F3D] pt-3 space-y-2">
            {radioSnapshot.nodes.map((node) => (
              <div key={node.id} className="text-xs space-y-1">
                <div className="flex items-center justify-between text-[#D9E0E8]">
                  <span className="font-medium">{node.displayName}</span>
                  <span className="font-mono-tabular text-[#4CAF50]">
                    {node.batteryPercent !== null && node.batteryPercent !== undefined
                      ? `${node.batteryPercent}% battery`
                      : radioSnapshot.mode.toUpperCase()}
                  </span>
                </div>
                <div className="text-[#929CAB] font-mono-tabular flex flex-wrap gap-x-2 gap-y-0.5">
                  <span>{node.transportType}</span>
                  {node.macAddress && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{node.macAddress}</span>
                    </>
                  )}
                  {node.firmwareVersion && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{node.firmwareVersion}</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* BridgeRouter & Wire Frame Metrics */}
        <div className="border-t border-[#252F3D] pt-2.5 grid grid-cols-3 gap-1.5 text-center font-mono-tabular">
          <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
            <div className="text-[10px] text-[#929CAB]">PHONE→LORA</div>
            <div className="text-xs font-semibold text-[#C8A96B]">{bridgeStats.phoneToLora}</div>
          </div>
          <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
            <div className="text-[10px] text-[#929CAB]">LORA→PHONE</div>
            <div className="text-xs font-semibold text-[#4CAF50]">{bridgeStats.loraToPhone}</div>
          </div>
          <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-1.5">
            <div className="text-[10px] text-[#929CAB]">LOOPS BLK</div>
            <div className="text-xs font-semibold text-[#D9E0E8]">
              {bridgeStats.loopsPrevented}
            </div>
          </div>
        </div>
        {radioSnapshot.lastTxFrameBytes > 0 && (
          <div className="text-[11px] font-mono-tabular text-[#929CAB] flex justify-between">
            <span>Last ToRadio Frame</span>
            <span>{radioSnapshot.lastTxFrameBytes}B (protobuf)</span>
          </div>
        )}

        {radioSnapshot.isConnected && (
          <form onSubmit={handleRadioSend} className="border-t border-[#252F3D] pt-3 space-y-2.5">
            <label
              htmlFor="lora-inbound-input"
              className="block text-xs font-medium text-[#AAB7C8]"
            >
              Simulate inbound LoRa packet (BridgeRouter → Phone mesh)
            </label>
            <div className="flex gap-2">
              <input
                id="lora-inbound-input"
                type="text"
                value={radioInput}
                onChange={(e) => setRadioInput(e.target.value)}
                placeholder="Water supply at ridge camp…"
                className="flex-1 min-w-0 bg-[#080F1D] border border-[#252F3D] rounded-lg px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#F4F3EF] bg-[#315D91] rounded-lg hover:bg-[#3b6da8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Inject
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#929CAB] cursor-pointer">
              <input
                type="checkbox"
                checked={radioEmergency}
                onChange={(e) => setRadioEmergency(e.target.checked)}
                className="accent-[#C8A96B]"
              />
              Mark LoRa packet as Emergency SOS
            </label>
          </form>
        )}

        <div className="border-t border-[#252F3D] pt-2.5">
          <button
            type="button"
            onClick={() => setShowChecklist((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-medium text-[#AAB7C8] hover:text-[#F4F3EF] py-1 cursor-pointer"
          >
            <span>BLE & Serial Hardware Spec</span>
            {showChecklist ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {showChecklist && (
            <div className="mt-2 space-y-2 text-xs text-[#929CAB]">
              <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg p-2.5 font-mono-tabular text-[11px] space-y-1 overflow-x-auto">
                <div>Service: {MESHTASTIC_UUIDS.MESH_SERVICE_UUID}</div>
                <div>ToRadio: {MESHTASTIC_UUIDS.TORADIO_UUID}</div>
                <div>FromRadio: {MESHTASTIC_UUIDS.FROMRADIO_UUID}</div>
              </div>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                {checklist.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </section>

      {/* Node Routing & Phase 6 Crypto Status */}
      <section className="bg-[#101827] border border-[#252F3D] rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#C8A96B]" aria-hidden="true" />
          Node & Protocol State
        </h2>

        <dl className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Local Node ID</dt>
            <dd className="text-[#F4F3EF] font-mono-tabular truncate max-w-[18ch]">{localName}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Discovery Duty</dt>
            <dd className="text-[#D9E0E8] font-mono-tabular">
              {discoveryPhase === 'sos-boost' ? (
                <span className="text-[#F44336] font-semibold">SOS Boost (3s · 100%)</span>
              ) : (
                <span>
                  {discoverySpec.shortLabel} · {discoverySpec.dutyCyclePercent}%
                </span>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Heartbeats Sent</dt>
            <dd className="text-[#D9E0E8] font-mono-tabular">{heartbeatsEmitted}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Store-and-Forward Queue</dt>
            <dd className="text-[#D9E0E8] font-mono-tabular">{pendingStoreSize} queued</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Deduplicated Seen IDs</dt>
            <dd className="text-[#D9E0E8] font-mono-tabular">{seenCount}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#929CAB]">Application E2E Crypto</dt>
            <dd className={cryptoEnabled ? 'text-[#4CAF50] font-medium' : 'text-[#AAB7C8]'}>
              {cryptoEnabled
                ? 'X25519 + XChaCha20 (Directed)'
                : 'NoopCryptoEngine (Transport only)'}
            </dd>
          </div>
          {cryptoEnabled && localKeyFingerprint && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#929CAB]">Local Key ID</dt>
              <dd className="text-[#D9E0E8] font-mono-tabular">{localKeyFingerprint}</dd>
            </div>
          )}
        </dl>

        <div className="border-t border-[#252F3D] pt-3 flex items-center justify-between gap-3">
          <label
            htmlFor="auto-accept-toggle"
            className="text-xs text-[#D9E0E8] cursor-pointer select-none"
          >
            Auto-accept trusted peers
          </label>
          <input
            id="auto-accept-toggle"
            type="checkbox"
            checked={autoAcceptTrusted}
            onChange={(e) => onToggleAutoAccept(e.target.checked)}
            className="w-4 h-4 accent-[#C8A96B] cursor-pointer"
          />
        </div>

        <div className="border-t border-[#252F3D] pt-3">
          <button
            type="button"
            onClick={() => onSimulateRelayHop(2)}
            className="w-full px-3 py-2 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 hover:text-[#F4F3EF] transition-colors whitespace-nowrap cursor-pointer"
          >
            Simulate Multi-Hop Relay Message
          </button>
        </div>
      </section>
    </aside>
  );
}
