import type { LocationFix } from '../data/LocationHelper';

interface SosConfirmModalProps {
  open: boolean;
  lastFix: LocationFix | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function SosConfirmModal({ open, lastFix, onConfirm, onCancel }: SosConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
    >
      <div className="w-full max-w-md bg-[#101827] border border-[#C8A96B]/50 rounded-xl p-6 space-y-4">
        <h3 id="sos-dialog-title" className="text-lg font-semibold text-[#F4F3EF]">
          Send SOS Broadcast
        </h3>

        <p className="text-sm text-[#D9E0E8] leading-relaxed">
          This will broadcast an emergency SOS with your last-known location (if available) to all
          connected peers, with higher hop budget and longer TTL.
        </p>

        <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg px-3.5 py-2.5 text-xs">
          {lastFix ? (
            <div className="flex items-center justify-between gap-2 text-[#D9E0E8]">
              <span className="text-[#929CAB]">GPS Fix</span>
              <span className="font-mono-tabular">
                {lastFix.latitude.toFixed(5)}, {lastFix.longitude.toFixed(5)} ±
                {Math.round(lastFix.accuracyMeters)}m
              </span>
            </div>
          ) : (
            <div className="text-[#929CAB]">
              No cached GPS fix yet — requesting current location when sending.
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#929CAB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 text-xs font-semibold text-[#F4F3EF] bg-[#B71C1C] rounded-lg hover:bg-[#cf2525] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Send SOS
          </button>
        </div>
      </div>
    </div>
  );
}
