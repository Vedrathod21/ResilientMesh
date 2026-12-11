import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, MapPin, Radio, Send } from 'lucide-react';
import { ConnectionRequestModal } from './components/ConnectionRequestModal';
import { HardwareBridgePanel } from './components/HardwareBridgePanel';
import { MessageList } from './components/MessageList';
import { PeerBar } from './components/PeerBar';
import { SosConfirmModal } from './components/SosConfirmModal';
import { NoopCryptoEngine } from './crypto/CryptoEngine';
import { LocationHelper, type LocationFix } from './data/LocationHelper';
import { BridgeRouter } from './hardware/BridgeRouter';
import { MeshtasticBridge, type MeshtasticSnapshot } from './hardware/MeshtasticBridge';
import { formatLocationSummary, hasMessageLocation } from './models/Message';
import type { Peer } from './models/Peer';
import { MeshConnectionManager, type MeshSnapshot } from './network/MeshConnectionManager';

function createLocalDeviceName(): string {
  const shortId = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `RM-Web-${shortId}`;
}

export function App() {
  const localName = useMemo(() => createLocalDeviceName(), []);
  const meshManager = useMemo(() => new MeshConnectionManager(localName), [localName]);
  const radioBridge = useMemo(() => new MeshtasticBridge(), []);
  const bridgeRouter = useMemo(
    () => new BridgeRouter(meshManager, radioBridge),
    [meshManager, radioBridge]
  );
  const cryptoEngine = useMemo(() => new NoopCryptoEngine(), []);

  const [mesh, setMesh] = useState<MeshSnapshot>(() => meshManager.getSnapshot());
  const [radio, setRadio] = useState<MeshtasticSnapshot>(() => radioBridge.getSnapshot());
  const [messageText, setMessageText] = useState('');
  const [targetPeer, setTargetPeer] = useState('');
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [lastFix, setLastFix] = useState<LocationFix | null>(() => LocationHelper.lastKnown());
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

    bridgeRouter.start();
    meshManager.start();

    return () => {
      unsubMesh();
      unsubRadio();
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
    void LocationHelper.refreshLocation(3000).then((fix) => {
      if (fix) setLastFix(fix);
    });
    setSosModalOpen(true);
  };

  const handleConfirmSos = async () => {
    setSosModalOpen(false);
    const fix = (await LocationHelper.refreshLocation(3000)) ?? LocationHelper.lastKnown();
    if (fix) setLastFix(fix);
    const msg = meshManager.sendSos('SOS — need help', fix);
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

  const handleShareLocation = async () => {
    const fix = await LocationHelper.refreshLocation(6000);
    if (fix) setLastFix(fix);
    const msg = meshManager.sendLocation('My location', fix);
    if (!msg) {
      showToast('No location available — check browser location permissions');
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
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#F4F3EF] bg-[#B71C1C] rounded-xl hover:bg-[#cf2525] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F44336]"
            >
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              SOS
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

              <MessageList messages={mesh.messages} localName={mesh.localName} />

              <form onSubmit={handleSendMessage} className="pt-2 flex flex-col sm:flex-row gap-2.5">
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

          {/* Secondary Hardware Bridge & Protocol State Column */}
          <div className="lg:col-span-4">
            <HardwareBridgePanel
              radioSnapshot={radio}
              checklist={radioBridge.getIntegrationChecklist()}
              localName={mesh.localName}
              autoAcceptTrusted={mesh.autoAcceptTrusted}
              pendingStoreSize={mesh.pendingStoreSize}
              seenCount={mesh.seenCount}
              cryptoEnabled={cryptoEngine.isEnabled()}
              onConnectSimulatedRadio={() => {
                radioBridge.connectSimulated('RM-LoRa-Node1');
                showToast('Simulated LoRa radio connected');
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
        onConfirm={() => void handleConfirmSos()}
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
