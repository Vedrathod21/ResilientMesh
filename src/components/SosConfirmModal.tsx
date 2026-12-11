import { useState } from 'react';
import { AlertTriangle, BatteryCharging } from 'lucide-react';
import type { LocationErrorReason, LocationFix, LocationPermissionState } from '../data/LocationHelper';
import type { DiscoveryProfileId } from '../network/DiscoveryProfile';

const SOS_PRESETS = [
  'SOS — need help',
  'SOS — medical emergency',
  'SOS — trapped / rescue needed',
  'SOS — water / shelter critical',
] as const;

interface SosConfirmModalProps {
  open: boolean;
  lastFix: LocationFix | null;
  permissionState: LocationPermissionState;
  lastErrorReason: LocationErrorReason;
  discoveryProfile: DiscoveryProfileId;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}

export function SosConfirmModal({
  open,
  lastFix,
  permissionState,
  lastErrorReason,
  discoveryProfile,
  onConfirm,
  onCancel,
}: SosConfirmModalProps) {
  const [selectedNote, setSelectedNote] = useState<string>(SOS_PRESETS[0]);

  if (!open) return null;

  const isDenied = permissionState === 'denied' || lastErrorReason === 'denied';
  const isUnavailable =
    permissionState === 'unavailable' ||
    lastErrorReason === 'unavailable' ||
    lastErrorReason === 'unsupported';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="w-full max-w-md bg-[#101827] border-2 border-[#F44336]/75 rounded-xl p-6 space-y-4 shadow-2xl">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#B71C1C]/30 border border-[#F44336]/60 text-[#F44336] shrink-0">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 id="sos-dialog-title" className="text-lg font-bold text-[#F4F3EF]">
              Send SOS Emergency Broadcast
            </h3>
            <p className="text-xs text-[#929CAB]">
              High-priority multi-hop flood (8 hops max · 30 min TTL)
            </p>
          </div>
        </div>

        {/* One-tap emergency situation presets for low cognitive load */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#AAB7C8]">Select situation (optional)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {SOS_PRESETS.map((preset) => {
              const active = selectedNote === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedNote(preset)}
                  className={`text-left px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#B71C1C]/25 border-[#F44336] text-[#F4F3EF] font-semibold'
                      : 'bg-[#080F1D] border-[#252F3D] text-[#D9E0E8] hover:border-[#C8A96B]/60'
                  }`}
                >
                  {preset.replace('SOS — ', '')}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            aria-label="Custom SOS note"
            value={selectedNote}
            onChange={(e) => setSelectedNote(e.target.value)}
            maxLength={140}
            className="w-full bg-[#080F1D] border border-[#252F3D] rounded-lg px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
          />
        </div>

        <div className="bg-[#080F1D] border border-[#252F3D] rounded-lg px-3.5 py-2.5 text-xs space-y-1.5">
          {lastFix ? (
            <div className="flex items-center justify-between gap-2 text-[#D9E0E8]">
              <span className="text-[#929CAB]">GPS Fix</span>
              <span className="font-mono-tabular text-[#4CAF50]">
                {lastFix.latitude.toFixed(5)}, {lastFix.longitude.toFixed(5)} ±
                {Math.round(lastFix.accuracyMeters)}m
              </span>
            </div>
          ) : isDenied ? (
            <div className="text-[#FFC107]">
              Location permission denied — SOS will still broadcast immediately without coordinates.
            </div>
          ) : isUnavailable ? (
            <div className="text-[#FFC107]">
              GPS unavailable — SOS will still broadcast immediately without coordinates.
            </div>
          ) : (
            <div className="text-[#929CAB]">
              No cached GPS fix yet — requesting current location when sending.
            </div>
          )}

          {discoveryProfile !== 'aggressive' && (
            <div className="flex items-center gap-1.5 text-[#C8A96B] pt-1 border-t border-[#252F3D]">
              <BatteryCharging className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Auto-boosts discovery to Aggressive (3s) for 3 min to speed up responder pickup.
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 text-xs font-medium text-[#D9E0E8] bg-[#080F1D] border border-[#252F3D] rounded-lg hover:border-[#929CAB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedNote.trim() || SOS_PRESETS[0])}
            className="px-5 py-2.5 text-sm font-bold text-[#F4F3EF] bg-[#B71C1C] border border-[#F44336]/70 rounded-lg hover:bg-[#cf2525] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Send SOS Now
          </button>
        </div>
      </div>
    </div>
  );
}
