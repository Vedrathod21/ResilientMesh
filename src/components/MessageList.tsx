import { useEffect, useRef } from 'react';
import { ExternalLink, Lock, MapPin } from 'lucide-react';
import { LocationHelper } from '../data/LocationHelper';
import {
  formatLocationSummary,
  getRemainingTtlMs,
  hasMessageLocation,
  maxHopsForType,
  type Message,
  MessageType,
} from '../models/Message';

interface MessageListProps {
  messages: Message[];
  localName: string;
  debugOverlay?: boolean;
  onAcknowledgeSos?: (senderName: string) => void;
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatTtl(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return mins > 0 ? `${mins}m${secs.toString().padStart(2, '0')}s` : `${secs}s`;
}

export function MessageList({
  messages,
  localName,
  debugOverlay = false,
  onAcknowledgeSos,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="flex-1 min-h-[320px] max-h-[520px] overflow-y-auto pr-1 space-y-2.5">
      {messages.length === 0 ? (
        <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center px-6 py-10 bg-[#101827]/60 border border-[#252F3D] rounded-xl">
          <p className="text-sm font-medium text-[#D9E0E8]">No mesh messages yet</p>
          <p className="text-xs text-[#929CAB] mt-1.5 max-w-md leading-relaxed">
            Send a message below, broadcast an emergency SOS, or share your GPS coordinates with
            nearby peers. Messages starting with SOS or EMERGENCY automatically get priority hop
            budget.
          </p>
        </div>
      ) : (
        messages.map((msg) => {
          const isSos = msg.isEmergency || msg.type === MessageType.SOS;
          const isLocation = msg.type === MessageType.LOCATION;
          const isSystem = msg.type === MessageType.SYSTEM;
          const hasLoc = hasMessageLocation(msg);
          const isSelf = msg.senderName === localName;

          let containerClasses = 'bg-[#101827] border-[#252F3D]';
          let contentColor = 'text-[#F4F3EF]';

          if (isSos) {
            containerClasses = 'bg-[#B71C1C]/15 border-[#F44336]/55 border-l-4 border-l-[#F44336]';
            contentColor = 'text-[#F4F3EF] font-medium';
          } else if (isLocation) {
            containerClasses = 'bg-[#315D91]/20 border-[#315D91]/50';
            contentColor = 'text-[#D9E0E8]';
          } else if (isSystem) {
            containerClasses = 'bg-[#080F1D] border-[#252F3D]';
            contentColor = 'text-[#AAB7C8]';
          }

          return (
            <article
              key={msg.id}
              className={`border rounded-xl px-4 py-3 transition-colors ${containerClasses}`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#C8A96B]">
                  <span>
                    {msg.senderName}
                    {isSelf ? ' (You)' : ''}
                  </span>
                  {msg.targetName.trim() !== '' && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        →
                      </span>
                      <span className="text-[#D9E0E8] font-medium">{msg.targetName}</span>
                    </>
                  )}
                  {msg.hopCount > 0 && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#AAB7C8] font-normal font-mono-tabular">
                        {msg.hopCount} hop
                      </span>
                    </>
                  )}
                  {isSos && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#F44336] font-bold">SOS</span>
                    </>
                  )}
                  {isLocation && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#D9E0E8] font-medium">LOC</span>
                    </>
                  )}
                  {msg.encryptionStatus === 'e2e' && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        ·
                      </span>
                      <span
                        title="End-to-end encrypted (X25519 + XChaCha20-Poly1305)"
                        className="inline-flex items-center gap-0.5 text-[#4CAF50] font-medium"
                      >
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        E2E
                      </span>
                    </>
                  )}
                  {msg.encryptionStatus === 'decrypt-failed' && (
                    <>
                      <span className="text-[#929CAB]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#F44336] font-semibold">AUTH FAIL</span>
                    </>
                  )}
                </div>

                <time
                  dateTime={new Date(msg.timestamp).toISOString()}
                  className="text-[11px] text-[#929CAB] font-mono-tabular shrink-0"
                >
                  {formatTime(msg.timestamp)}
                </time>
              </div>

              <p className={`mt-1.5 text-[15px] leading-relaxed break-words ${contentColor}`}>
                {msg.content}
              </p>

              {(hasLoc || (isSos && !isSelf && onAcknowledgeSos)) && (
                <div className="mt-2 pt-2 border-t border-[#252F3D]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  {hasLoc ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5 text-[#D9E0E8] font-mono-tabular">
                        <MapPin className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
                        {formatLocationSummary(msg)}
                      </span>
                      <a
                        href={LocationHelper.osmLink(msg.latitude as number, msg.longitude as number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#C8A96B] hover:underline whitespace-nowrap shrink-0"
                      >
                        OpenStreetMap
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  ) : (
                    <span />
                  )}

                  {isSos && !isSelf && onAcknowledgeSos && (
                    <button
                      type="button"
                      onClick={() => onAcknowledgeSos(msg.senderName)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-[#030509] bg-[#C8A96B] rounded-lg hover:bg-[#d5b97f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Acknowledge SOS
                    </button>
                  )}
                </div>
              )}

              {debugOverlay && (
                <div className="mt-2 pt-1.5 border-t border-[#252F3D]/50 text-[11px] font-mono-tabular text-[#929CAB] flex flex-wrap gap-x-2.5 gap-y-0.5">
                  <span>id:{msg.id.slice(0, 8)}</span>
                  <span>type:{msg.type}</span>
                  <span>
                    hop:{msg.hopCount}/{maxHopsForType(msg)}
                  </span>
                  <span>emg:{msg.isEmergency ? 1 : 0}</span>
                  <span>enc:{msg.encryptionStatus ?? 'transport'}</span>
                  <span>ttl:{formatTtl(getRemainingTtlMs(msg))}</span>
                </div>
              )}
            </article>
          );
        })
      )}
      <div ref={bottomRef} />
    </div>
  );
}
