import { useEffect, useRef } from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import { LocationHelper } from '../data/LocationHelper';
import {
  formatLocationSummary,
  hasMessageLocation,
  type Message,
  MessageType,
} from '../models/Message';

interface MessageListProps {
  messages: Message[];
  localName: string;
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

export function MessageList({ messages, localName }: MessageListProps) {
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
            containerClasses = 'bg-[#C8A96B]/15 border-[#C8A96B]/45';
            contentColor = 'text-[#C8A96B]';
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
                      <span className="text-[#F44336] font-semibold">SOS</span>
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

              {hasLoc && (
                <div className="mt-2 pt-2 border-t border-[#252F3D]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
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
              )}
            </article>
          );
        })
      )}
      <div ref={bottomRef} />
    </div>
  );
}
