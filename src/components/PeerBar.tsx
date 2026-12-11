import { Link2, Link2Off, Plus, ShieldOff, Star } from 'lucide-react';
import type { Peer } from '../models/Peer';

interface PeerBarProps {
  peers: Peer[];
  onConnect: (peer: Peer) => void;
  onDisconnect: (peer: Peer) => void;
  onUntrust: (peer: Peer) => void;
  onSimulatePeer: () => void;
}

export function PeerBar({
  peers,
  onConnect,
  onDisconnect,
  onUntrust,
  onSimulatePeer,
}: PeerBarProps) {
  return (
    <section aria-label="Connected Peers" className="border-b border-[#252F3D] pb-4">
      <div className="flex items-center justify-between gap-4 mb-3">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#AAB7C8]">
            Connected Peers
          </h2>
          <span className="text-xs text-[#929CAB] font-mono-tabular">
            {peers.filter((p) => p.isConnected).length} active · {peers.length} known
          </span>
        </div>
        <button
          type="button"
          onClick={onSimulatePeer}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D9E0E8] bg-[#101827] border border-[#252F3D] rounded-lg hover:border-[#C8A96B]/60 hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
        >
          <Plus className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
          Simulate Nearby Peer
        </button>
      </div>

      {peers.length === 0 ? (
        <div className="bg-[#101827] border border-[#252F3D] rounded-xl px-4 py-3 text-sm text-[#929CAB] flex flex-wrap items-center justify-between gap-2">
          <span>No nearby peers discovered</span>
          <span className="text-xs text-[#929CAB]">
            Open another browser tab to test live cross-tab mesh, or click Simulate Nearby Peer.
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          {peers.map((peer) => {
            const isPlaceholder = peer.endpointId.startsWith('trusted-');
            const statusColor = peer.isConnected
              ? 'bg-[#4CAF50]'
              : peer.isTrusted
                ? 'bg-[#C8A96B]'
                : 'bg-[#929CAB]';
            const statusLabel = peer.isConnected
              ? 'Connected'
              : peer.isTrusted
                ? 'Trusted'
                : 'Discovered';

            return (
              <div
                key={`${peer.endpointId}-${peer.name}`}
                className="flex items-center gap-3 bg-[#101827] border border-[#252F3D] rounded-xl px-3.5 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-xs shrink-0 ${statusColor}`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-sm font-medium text-[#F4F3EF] truncate">
                      <span className="truncate max-w-[14ch]">{peer.name}</span>
                      {peer.isTrusted && (
                        <Star
                          className="w-3.5 h-3.5 text-[#C8A96B] fill-[#C8A96B] shrink-0"
                          aria-label="Trusted peer"
                        />
                      )}
                    </div>
                    <div className="text-[11px] text-[#929CAB] flex items-center gap-1.5">
                      <span>{statusLabel}</span>
                      {peer.isSimulated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Sim</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!peer.isConnected && !isPlaceholder && (
                    <button
                      type="button"
                      onClick={() => onConnect(peer)}
                      title={`Connect to ${peer.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#030509] bg-[#C8A96B] rounded-lg hover:bg-[#d5b97f] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Connect
                    </button>
                  )}
                  {peer.isConnected && (
                    <button
                      type="button"
                      onClick={() => onDisconnect(peer)}
                      title={`Disconnect ${peer.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#929CAB] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
                    >
                      <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
                      Disconnect
                    </button>
                  )}
                  {peer.isTrusted && (
                    <button
                      type="button"
                      onClick={() => onUntrust(peer)}
                      title={`Remove ${peer.name} from trusted peers`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#929CAB] hover:text-[#F44336] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#F44336]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8A96B]"
                    >
                      <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                      Untrust
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
