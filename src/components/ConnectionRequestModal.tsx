import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, KeyRound } from 'lucide-react';
import type { PendingConnectionRequest } from '../network/MeshConnectionManager';

interface ConnectionRequestModalProps {
  request: PendingConnectionRequest | null;
  onTrustAndAccept: (endpointId: string, name: string) => void;
  onAcceptOnce: (endpointId: string) => void;
  onReject: (endpointId: string) => void;
}

export function ConnectionRequestModal({
  request,
  onTrustAndAccept,
  onAcceptOnce,
  onReject,
}: ConnectionRequestModalProps) {
  const [showRawKey, setShowRawKey] = useState(false);

  if (!request) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
    >
      <div className="w-full max-w-md bg-[#101827] border border-[#252F3D] rounded-xl p-6 space-y-4">
        <h3 id="conn-dialog-title" className="text-lg font-semibold text-[#F4F3EF]">
          Connection Request
        </h3>

        {request.keyChangedWarning && (
          <div className="bg-[#B71C1C]/20 border border-[#F44336]/60 rounded-lg px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#F4F3EF]">
            <AlertTriangle className="w-4 h-4 text-[#F44336] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Public key changed since last pairing. Verify the safety code in person before
              trusting this device.
            </span>
          </div>
        )}

        <div className="text-sm text-[#D9E0E8] space-y-2.5 leading-relaxed">
          <p>Device “{request.name}” wants to connect.</p>

          <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#929CAB]">Auth token</span>
              <span className="text-base font-semibold font-mono-tabular tracking-widest text-[#C8A96B]">
                {request.authToken}
              </span>
            </div>

            {request.pairwiseSafetyCode && (
              <div className="border-t border-[#252F3D] pt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[#929CAB] flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-[#C8A96B]" aria-hidden="true" />
                  Safety Code (Match)
                </span>
                <span className="text-xs font-semibold font-mono-tabular text-[#4CAF50]">
                  {request.pairwiseSafetyCode}
                </span>
              </div>
            )}

            {request.keyFingerprint && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#929CAB]">Peer Key ID</span>
                <span className="text-xs font-mono-tabular text-[#D9E0E8]">
                  {request.keyFingerprint}
                </span>
              </div>
            )}
          </div>

          {request.publicKey && (
            <div>
              <button
                type="button"
                onClick={() => setShowRawKey((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-[#929CAB] hover:text-[#D9E0E8] cursor-pointer"
              >
                <span>X25519 Public Key</span>
                {showRawKey ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              {showRawKey && (
                <div className="mt-1 bg-[#080F1D] border border-[#252F3D] rounded-lg px-2.5 py-1.5 text-[11px] font-mono-tabular text-[#AAB7C8] break-all select-all">
                  {request.publicKey}
                </div>
              )}
            </div>
          )}

          <p className="text-[#AAB7C8]">
            Trust &amp; pin this device&apos;s public key for future auto-connect and E2E
            messaging?
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => onReject(request.endpointId)}
            className="px-4 py-2 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#929CAB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={() => onAcceptOnce(request.endpointId)}
            className="px-4 py-2 text-xs font-medium text-[#F4F3EF] bg-[#315D91] rounded-lg hover:bg-[#3b6da8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Accept Once
          </button>
          <button
            type="button"
            onClick={() => onTrustAndAccept(request.endpointId, request.name)}
            className="px-4 py-2 text-xs font-semibold text-[#030509] bg-[#C8A96B] rounded-lg hover:bg-[#d5b97f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Trust &amp; Accept
          </button>
        </div>
      </div>
    </div>
  );
}
