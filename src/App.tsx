import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Battery, BatteryCharging, MapPin, Radio, RefreshCw, Send } from 'lucide-react';
import { ConnectionRequestModal } from './components/ConnectionRequestModal';
import {
  FieldDiagnosticsPanel,
  type FieldTrialChecklistState,
} from './components/FieldDiagnosticsPanel';
import { HardwareBridgePanel } from './components/HardwareBridgePanel';
import { MessageList } from './components/MessageList';
import { PeerBar } from './components/PeerBar';
import { SosConfirmModal } from './components/SosConfirmModal';
import { getOrCreateSessionDeviceName, setSessionDeviceName } from './data/DeviceIdentity';
import {
  LocationHelper,
  type LocationErrorReason,
  type LocationFix,
  type LocationPermissionState,
} from './data/LocationHelper';
import { BridgeRouter, type BridgeStats } from './hardware/BridgeRouter';
import { MeshtasticBridge, type MeshtasticSnapshot } from './hardware/MeshtasticBridge';
import { formatLocationSummary, hasMessageLocation } from './models/Message';
import type { Peer } from './models/Peer';
import {
  DISCOVERY_PROFILE_ORDER,
  DISCOVERY_PROFILES,
  type DiscoveryProfileId,
} from './network/DiscoveryProfile';
import { MeshConnectionManager, type MeshSnapshot } from './network/MeshConnectionManager';

export function App() {
  const [localName, setLocalName] = useState<string>(() => getOrCreateSessionDeviceName());
  const meshManager = useMemo(() => new MeshConnectionManager(localName), [localName]);
  const radioBridge = useMemo(() => new MeshtasticBridge(), []);
  const bridgeRouter = useMemo(
    () => new BridgeRouter(meshManager, radioBridge),
    [meshManager, radioBridge]
  );

  const [mesh, setMesh] = useState<MeshSnapshot>(() => meshManager.getSnapshot());
  const [radio, setRadio] = useState<MeshtasticSnapshot>(() => radioBridge.getSnapshot());
  const [bridgeStats, setBridgeStats] = useState<BridgeStats>(() => bridgeRouter.getStats());
  const [messageText, setMessageText] = useState('');
  const [targetPeer, setTargetPeer] = useState('');
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [lastFix, setLastFix] = useState<LocationFix | null>(() => LocationHelper.lastKnown());
  const [locPermission, setLocPermission] = useState<LocationPermissionState>(() =>
    LocationHelper.getPermissionState()
  );
  const [locErrorReason, setLocErrorReason] = useState<LocationErrorReason>(() =>
    LocationHelper.getLastErrorReason()
  );
  const [debugOverlay, setDebugOverlay] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = (text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  };

  useEffect(() => {
    const unsubMesh = meshManager.subscribe(setMesh);
    const unsubRadio = radioBridge.subscribeState(setRadio);
    const unsubBridge = bridgeRouter.subscribeStats(setBridgeStats);

    bridgeRouter.start();
    meshManager.start();

    return () => {
      unsubMesh();
      unsubRadio();
      unsubBridge();
      bridgeRouter.stop();
      meshManager.stop();
      void radioBridge.stop();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [meshManager, radioBridge, bridgeRouter]);

  const handleToggleDiscovery = () => {
    if (mesh.isDiscovering) {
      meshManager.stop();
      showToast('Discovery stopped');
    } else {
      meshManager.start();
      showToast('Advertising & discovering nearby peers');
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = messageText.trim();
    if (!trimmed) return;
    const upper = trimmed.toUpperCase();
    const isEmergency = upper.startsWith('SOS') || upper.startsWith('EMERGENCY');
    meshManager.sendMessage(trimmed, isEmergency, targetPeer);
    if (targetPeer && !mesh.peers.some((p) => p.name === targetPeer && p.isConnected)) {
      showToast(`Queued for ${targetPeer} (store-and-forward)`);
    }
    setMessageText('');
  };

  const handleOpenSos = () => {
    void LocationHelper.checkPermissionStatus().then((perm) => setLocPermission(perm));
    void LocationHelper.refreshLocation(3000).then((fix) => {
      if (fix) setLastFix(fix);
      setLocPermission(LocationHelper.getPermissionState());
      setLocErrorReason(LocationHelper.getLastErrorReason());
    });
    setSosModalOpen(true);
  };

  const handleConfirmSos = async (note: string) => {
    setSosModalOpen(false);
    const fix = (await LocationHelper.refreshLocation(3000)) ?? LocationHelper.lastKnown();
    if (fix) setLastFix(fix);
    setLocPermission(LocationHelper.getPermissionState());
    setLocErrorReason(LocationHelper.getLastErrorReason());
    const msg = meshManager.sendSos(note, fix);
    const bridged = await bridgeRouter.bridgeSosToRadio(msg);
    if (bridged) {
      showToast(
        hasMessageLocation(msg)
          ? 'SOS sent with location & bridged to LoRa'
          : 'SOS sent & bridged to LoRa'
      );
    } else {
      showToast(
        hasMessageLocation(msg) ? 'SOS sent with location' : 'SOS sent (no location fix)'
      );
    }
  };

  const handleQuickStatus = (text: string) => {
    meshManager.sendMessage(text, false, targetPeer);
    if (targetPeer && !mesh.peers.some((p) => p.name === targetPeer && p.isConnected)) {
      showToast(`Queued for ${targetPeer} (store-and-forward)`);
    } else {
      showToast(`Sent: ${text}`);
    }
  };

  const handleAcknowledgeSos = (senderName: string) => {
    meshManager.sendMessage(`Copy ${senderName} — SOS received, help en route`, false, senderName);
    showToast(`SOS acknowledgment sent to ${senderName}`);
  };

  const handleSelectProfile = (profile: DiscoveryProfileId) => {
    meshManager.setDiscoveryProfile(profile);
    showToast(`Discovery mode: ${DISCOVERY_PROFILES[profile].label}`);
  };

  const handleShareLocation = async () => {
    const fix = await LocationHelper.refreshLocation(6000);
    if (fix) setLastFix(fix);
    const perm = LocationHelper.getPermissionState();
    const errReason = LocationHelper.getLastErrorReason();
    setLocPermission(perm);
    setLocErrorReason(errReason);
    const msg = meshManager.sendLocation('My location', fix);
    if (!msg) {
      if (perm === 'denied' || errReason === 'denied') {
        showToast('Location permission denied — grant location access or send text/SOS');
      } else if (errReason === 'timeout') {
        showToast('GPS fix timed out — retry outdoors or send text/SOS');
      } else {
        showToast('Location unavailable — check device/browser location services');
      }
    } else {
      showToast(`Location shared: ${formatLocationSummary(msg)}`);
    }
  };

  const handleConnectPeer = (peer: Peer) => {
    if (!peer.isConnected && peer.endpointId && !peer.endpointId.startsWith('trusted-')) {
      meshManager.requestConnectionTo(peer.endpointId);
      showToast(`Connecting to ${peer.name}…`);
    }
  };

  const handleDisconnectPeer = (peer: Peer) => {
    meshManager.disconnectPeer(peer.endpointId);
    showToast(`${peer.name} disconnected`);
  };

  const handleUntrustPeer = (peer: Peer) => {
    meshManager.untrust(peer.name);
    showToast(`${peer.name} removed from trusted`);
  };

  const handleSimulateRelayHop = (hopCount: number) => {
    const connectedPeer = mesh.peers.find((p) => p.isConnected);
    const relayName = connectedPeer?.name ?? 'RM-Relay-Alpha';
    meshManager.simulateInboundHopMessage(
      relayName,
      'Relay check: eastern trailhead clear, generator running at checkpoint B',
      hopCount,
      false
    );
    showToast(`Received ${hopCount}-hop message via ${relayName}`);
  };

  const handleRenameNode = (nextName: string) => {
    const saved = setSessionDeviceName(nextName);
    setLocalName(saved);
    showToast(`Node alias set to ${saved}`);
  };

  const handleCopyReport = async (trialEvidence: FieldTrialChecklistState) => {
    const report = JSON.stringify(
      {
        ...meshManager.getDiagnosticReport(),
        radioBridge: {
          mode: radio.mode,
          isConnected: radio.isConnected,
          packetsTx: radio.packetsTx,
          packetsRx: radio.packetsRx,
          lastTxFrameBytes: radio.lastTxFrameBytes,
          bridgeStats,
        },
        trialEvidence,
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(report);
      showToast('Diagnostic & Field-Trial JSON report copied');
    } catch {
      showToast('Clipboard unavailable — view counters in Field-Test Diagnostics');
    }
  };

  return (
    <div className="min-h-screen bg-[#030509] text-[#F4F3EF]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Header — Cloud Dynasty · ResilientMesh */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#252F3D] pb-5">
          <div>
            <p className="text-xs font-medium tracking-[0.12em] uppercase text-[#C8A96B]">
              Cloud Dynasty · ResilientMesh
            </p>
            <h1 className="font-display-serif text-3xl sm:text-4xl font-bold text-[#F4F3EF] mt-1">
              ResilientMesh
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
              <span className="text-[#929CAB]">Communication Without Internet</span>
              <span className="text-[#252F3D]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#D9E0E8] font-mono-tabular text-xs">{mesh.status}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleDiscovery}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#030509] bg-[#C8A96B] rounded-xl hover:bg-[#d5b97f] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
            >
              <Radio className="w-4 h-4" aria-hidden="true" />
              {mesh.isDiscovering ? 'Stop Discovery' : 'Start Discovery'}
            </button>

            <button
              type="button"
              onClick={handleOpenSos}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#F4F3EF] bg-[#B71C1C] border border-[#F44336]/75 rounded-xl hover:bg-[#cf2525] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F44336]"
            >
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              SOS Emergency
            </button>

            <button
              type="button"
              onClick={() => void handleShareLocation()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#F4F3EF] bg-[#315D91] rounded-xl hover:bg-[#3b6da8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315D91]"
            >
              <MapPin className="w-4 h-4" aria-hidden="true" />
              LOC
            </button>
          </div>
        </header>

        {/* Battery-Aware Discovery Mode & SOS Boost Readiness Bar */}
        <section
          aria-label="Discovery Power Profile"
          className="bg-[#080F1D] border border-[#252F3D] rounded-xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {mesh.discoveryPhase === 'sos-boost' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#F44336]">
                <BatteryCharging className="w-4 h-4" aria-hidden="true" />
                SOS Boost Active — Elevated to Aggressive (3s)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#D9E0E8]">
                <Battery className="w-4 h-4 text-[#C8A96B]" aria-hidden="true" />
                Power Mode:
              </span>
            )}
            <span className="text-[#929CAB]">
              {mesh.discoveryPhase === 'duty-sleep'
                ? `Duty-sleep (${mesh.discoverySpec.dutyCyclePercent}% duty · next beacon in ${mesh.discoverySpec.advertiseIntervalMs / 1000}s)`
                : mesh.discoveryPhase === 'stopped'
                  ? 'Discovery paused'
                  : mesh.discoverySpec.summary}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Discovery profile selector"
              className="inline-flex bg-[#101827] border border-[#252F3D] rounded-lg p-0.5"
            >
              {DISCOVERY_PROFILE_ORDER.map((id) => {
                const selected = mesh.discoveryProfile === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectProfile(id)}
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? 'bg-[#C8A96B] text-[#030509] font-semibold'
                        : 'text-[#AAB7C8] hover:text-[#F4F3EF]'
                    }`}
                  >
                    {DISCOVERY_PROFILES[id].shortLabel}
                  </button>
                );
              })}
            </div>

            {mesh.discoveryProfile !== 'aggressive' && mesh.discoveryPhase !== 'sos-boost' && (
              <button
                type="button"
                onClick={() => {
                  meshManager.triggerDiscoveryBurst();
                  showToast('Triggered immediate discovery scan burst');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#D9E0E8] bg-[#101827] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 text-[#C8A96B]" aria-hidden="true" />
                Scan Now
              </button>
            )}

            {mesh.discoveryPhase === 'sos-boost' && (
              <button
                type="button"
                onClick={() => {
                  meshManager.clearSosBoost();
                  showToast(`Returned to ${DISCOVERY_PROFILES[mesh.discoveryProfile].label}`);
                }}
                className="px-2.5 py-1.5 text-[11px] font-medium text-[#F4F3EF] bg-[#101827] border border-[#F44336]/50 rounded-lg hover:border-[#F44336] transition-colors whitespace-nowrap cursor-pointer"
              >
                End Boost
              </button>
            )}
          </div>
        </section>

        {/* Main 2-column workspace */}
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Mesh Messaging Column */}
          <div className="lg:col-span-8 space-y-5">
            <PeerBar
              peers={mesh.peers}
              onConnect={handleConnectPeer}
              onDisconnect={handleDisconnectPeer}
              onUntrust={handleUntrustPeer}
              onSimulatePeer={() => meshManager.simulateNearbyPeerRequest()}
            />

            <section aria-label="Messages" className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#AAB7C8]">
                  Messages
                </h2>
                <span className="text-xs text-[#929CAB] font-mono-tabular">
                  {mesh.messages.length} total
                </span>
              </div>

              <MessageList
                messages={mesh.messages}
                localName={mesh.localName}
                debugOverlay={debugOverlay}
                onAcknowledgeSos={handleAcknowledgeSos}
              />

              {/* One-tap Disaster Quick Check-Ins */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-medium text-[#929CAB]">Quick check-in:</span>
                {[
                  "I'm safe — status OK",
                  'Need drinking water / supplies',
                  'Power outage — on battery',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleQuickStatus(preset)}
                    className="px-2.5 py-1 text-[11px] font-medium text-[#D9E0E8] bg-[#101827] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 hover:text-[#F4F3EF] transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendMessage} className="pt-1 flex flex-col sm:flex-row gap-2.5">
                <select
                  aria-label="Target recipient"
                  value={targetPeer}
                  onChange={(e) => setTargetPeer(e.target.value)}
                  className="bg-[#101827] border border-[#252F3D] rounded-xl px-3 py-3 text-xs text-[#D9E0E8] focus:outline-none focus:border-[#C8A96B] sm:w-44 shrink-0"
                >
                  <option value="">Broadcast (All)</option>
                  {mesh.peers.map((p) => (
                    <option key={`${p.endpointId}-${p.name}`} value={p.name}>
                      To: {p.name} ({p.isConnected ? 'Online' : 'Offline'})
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Type emergency message…"
                  className="flex-1 min-w-0 bg-[#101827] border border-[#252F3D] rounded-xl px-4 py-3 text-sm text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
                />

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#F4F3EF] bg-[#315D91] rounded-xl hover:bg-[#3b6da8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315D91]"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  Send
                </button>
              </form>
            </section>
          </div>

          {/* Secondary Hardware Bridge, Protocol State & Field Diagnostics Column */}
          <div className="lg:col-span-4 space-y-4">
            <HardwareBridgePanel
              radioSnapshot={radio}
              bridgeStats={bridgeStats}
              checklist={radioBridge.getIntegrationChecklist()}
              localName={mesh.localName}
              autoAcceptTrusted={mesh.autoAcceptTrusted}
              pendingStoreSize={mesh.pendingStoreSize}
              seenCount={mesh.seenCount}
              cryptoEnabled={mesh.cryptoEnabled}
              localKeyFingerprint={mesh.localKeyFingerprint}
              discoverySpec={mesh.discoverySpec}
              discoveryPhase={mesh.discoveryPhase}
              heartbeatsEmitted={mesh.metrics.heartbeatsEmitted}
              onConnectSimulatedRadio={() => {
                radioBridge.connectSimulated('RM-LoRa-Node1');
                showToast('Simulated LoRa radio connected');
              }}
              onConnectBleRadio={() => {
                void radioBridge.connectBle().then((ok) => {
                  showToast(
                    ok
                      ? 'Meshtastic BLE radio connected'
                      : radioBridge.getSnapshot().lastError ?? 'BLE pairing failed'
                  );
                });
              }}
              onConnectSerialRadio={() => {
                void radioBridge.connectSerial().then((ok) => {
                  showToast(
                    ok
                      ? 'Meshtastic USB Serial radio connected'
                      : radioBridge.getSnapshot().lastError ?? 'USB Serial connection failed'
                  );
                });
              }}
              onDisconnectRadio={() => {
                void radioBridge.stop();
                showToast('LoRa radio disconnected');
              }}
              onSimulateInboundRadio={(fromNode, text, isEmergency) => {
                radioBridge.onRadioTextReceived(fromNode, text, isEmergency);
                showToast('Injected inbound LoRa packet into phone mesh');
              }}
              onSimulateRelayHop={handleSimulateRelayHop}
              onToggleAutoAccept={(enabled) => meshManager.setAutoAcceptTrusted(enabled)}
            />

            <FieldDiagnosticsPanel
              key={mesh.localName}
              localName={mesh.localName}
              peers={mesh.peers}
              blockedPeers={mesh.blockedPeers}
              metrics={mesh.metrics}
              durableStatus={mesh.durableStatus}
              logs={mesh.diagnosticLogs}
              debugOverlay={debugOverlay}
              onToggleDebugOverlay={setDebugOverlay}
              onRenameNode={handleRenameNode}
              onToggleBlockPeer={(peerName, blocked) => {
                meshManager.setPeerBlocked(peerName, blocked);
                showToast(
                  blocked ? `Blocked direct link to ${peerName}` : `Unblocked ${peerName}`
                );
              }}
              onSimulateDuplicateStorm={() => {
                meshManager.simulateDuplicateStorm(5);
                showToast('Injected 5x duplicate storm (check DEDUP counter)');
              }}
              onCopyReport={(evidence) => void handleCopyReport(evidence)}
              onClearLogs={() => meshManager.clearDiagnosticLogs()}
              onClearDurableState={() => {
                meshManager.clearDurableState();
                showToast('Durable messages, queue & dedup cache cleared');
              }}
            />
          </div>
        </main>
      </div>

      {/* Dialogs */}
      <ConnectionRequestModal
        request={mesh.pendingRequest}
        onTrustAndAccept={(endpointId, name) => {
          meshManager.trustAndAccept(endpointId, name);
          showToast(`Trusted & connected to ${name}`);
        }}
        onAcceptOnce={(endpointId) => {
          meshManager.acceptConnection(endpointId);
          showToast('Connection accepted once');
        }}
        onReject={(endpointId) => {
          meshManager.rejectConnection(endpointId);
          showToast('Connection rejected');
        }}
      />

      <SosConfirmModal
        open={sosModalOpen}
        lastFix={lastFix}
        permissionState={locPermission}
        lastErrorReason={locErrorReason}
        discoveryProfile={mesh.discoveryProfile}
        onConfirm={(note) => void handleConfirmSos(note)}
        onCancel={() => setSosModalOpen(false)}
      />

      {/* Non-blocking Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 bg-[#101827] border border-[#C8A96B]/60 text-[#F4F3EF] px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
