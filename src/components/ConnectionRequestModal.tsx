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

        <div className="text-sm text-[#D9E0E8] space-y-3 leading-relaxed">
          <p>Device “{request.name}” wants to connect.</p>
          <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs text-[#929CAB]">Auth token</span>
            <span className="text-base font-semibold font-mono-tabular tracking-widest text-[#C8A96B]">
              {request.authToken}
            </span>
          </div>
          <p className="text-[#AAB7C8]">Trust this device for future auto-connect?</p>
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
