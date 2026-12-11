export interface Peer {
  endpointId: string;
  name: string;
  isConnected: boolean;
  lastSeen: number;
  isTrusted: boolean;
  isSimulated?: boolean;
  publicKey?: string;
  keyFingerprint?: string;
  keyMismatch?: boolean;
}

export function createPeer(
  partial: Omit<Partial<Peer>, 'endpointId' | 'name'> & {
    endpointId: string;
    name: string;
  }
): Peer {
  return {
    endpointId: partial.endpointId,
    name: partial.name,
    isConnected: partial.isConnected ?? false,
    lastSeen: partial.lastSeen ?? Date.now(),
    isTrusted: partial.isTrusted ?? false,
    isSimulated: partial.isSimulated ?? false,
    publicKey: partial.publicKey,
    keyFingerprint: partial.keyFingerprint,
    keyMismatch: partial.keyMismatch ?? false,
  };
}
