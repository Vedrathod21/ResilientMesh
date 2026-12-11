package com.clouddynasty.resilientmesh.network

import android.content.Context
import android.util.Log
import com.clouddynasty.resilientmesh.data.LocationHelper
import com.clouddynasty.resilientmesh.data.PeerStore
import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import com.clouddynasty.resilientmesh.model.Peer
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.ConcurrentHashMap

/**
 * Phase 4 MeshConnectionManager
 * - SOS / emergency priority broadcast (higher hop budget + longer TTL)
 * - Location sharing payload
 * - Multi-hop + store-and-forward + trust (Phases 2–3 retained)
 */
class MeshConnectionManager(
    private val context: Context,
    private val localName: String,
    private val onConnectionRequest: ((endpointId: String, name: String, authToken: String) -> Unit)? = null
) {
    companion object {
        private const val TAG = "ResilientMesh"
        private const val SERVICE_ID = "com.clouddynasty.resilientmesh.mvp"
        private val STRATEGY = Strategy.P2P_CLUSTER
        private const val MAX_STORE = 100
    }

    private val connectionsClient = Nearby.getConnectionsClient(context)
    private val peerStore = PeerStore(context)

    private val _peers = MutableStateFlow<Map<String, Peer>>(emptyMap())
    val peers: StateFlow<Map<String, Peer>> = _peers.asStateFlow()

    private val _messages = MutableStateFlow<List<Message>>(emptyList())
    val messages: StateFlow<List<Message>> = _messages.asStateFlow()

    private val _status = MutableStateFlow("Idle")
    val status: StateFlow<String> = _status.asStateFlow()

    private val _pendingRequest = MutableStateFlow<Pair<String, String>?>(null)
    val pendingRequest: StateFlow<Pair<String, String>?> = _pendingRequest.asStateFlow()

    private val connectedEndpoints = ConcurrentHashMap<String, String>()
    private val pendingEndpoints = ConcurrentHashMap<String, String>()
    private var autoAcceptTrusted = true

    private val seenMessageIds = ConcurrentHashMap.newKeySet<String>()
    private val pendingStore = ConcurrentHashMap<String, MutableList<Message>>()

    private val payloadCallback = object : PayloadCallback() {
        override fun onPayloadReceived(endpointId: String, payload: Payload) {
            if (payload.type != Payload.Type.BYTES) return
            val bytes = payload.asBytes() ?: return
            val message = Message.fromPayloadBytes(bytes) ?: return

            if (!seenMessageIds.add(message.id)) {
                Log.d(TAG, "Duplicate dropped: ${message.id}")
                return
            }
            if (message.isExpired()) {
                Log.d(TAG, "Expired dropped: ${message.id}")
                return
            }

            Log.d(TAG, "Recv hop=${message.hopCount} type=${message.type} emergency=${message.isEmergency}: ${message.content.take(40)}")

            val forUs = message.targetName.isBlank() ||
                    message.targetName.equals(localName, ignoreCase = true) ||
                    message.senderName.equals(localName, ignoreCase = true)
            if (forUs) {
                addMessage(message)
            }

            if (message.canForward()) {
                // Emergency messages are forwarded first (same path, higher hop budget already in model)
                forwardMessage(message, excludeEndpointId = endpointId)
            }
        }

        override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {}
    }

    private val connectionLifecycleCallback = object : ConnectionLifecycleCallback() {
        override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
            val name = info.endpointName
            val trusted = peerStore.isTrusted(name)
            if (autoAcceptTrusted && trusted) {
                connectionsClient.acceptConnection(endpointId, payloadCallback)
            } else {
                pendingEndpoints[endpointId] = name
                _pendingRequest.value = endpointId to name
                onConnectionRequest?.invoke(endpointId, name, info.authenticationToken)
            }
        }

        override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
            pendingEndpoints.remove(endpointId)
            if (_pendingRequest.value?.first == endpointId) _pendingRequest.value = null
            if (result.status.statusCode == ConnectionsStatusCodes.STATUS_OK) {
                val name = connectedEndpoints[endpointId] ?: pendingEndpoints[endpointId] ?: "Peer"
                connectedEndpoints[endpointId] = name
                updatePeer(endpointId, name, true, peerStore.isTrusted(name))
                updateStatus()
                flushStoreFor(name, endpointId)
            } else {
                updateStatus()
            }
        }

        override fun onDisconnected(endpointId: String) {
            val name = connectedEndpoints.remove(endpointId)
            if (name != null) updatePeer(endpointId, name, false, peerStore.isTrusted(name))
            updateStatus()
        }
    }

    private val endpointDiscoveryCallback = object : EndpointDiscoveryCallback() {
        override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
            val name = info.endpointName
            connectedEndpoints[endpointId] = name
            val trusted = peerStore.isTrusted(name)
            updatePeer(endpointId, name, false, trusted)
            if (trusted) {
                connectionsClient.requestConnection(localName, endpointId, connectionLifecycleCallback)
            }
        }

        override fun onEndpointLost(endpointId: String) {
            val existing = _peers.value[endpointId]
            if (existing != null && !existing.isConnected) {
                updatePeer(endpointId, existing.name, false, existing.isTrusted)
            }
        }
    }

    fun start() {
        val trusted = peerStore.getTrustedPeers()
        if (trusted.isNotEmpty()) {
            val map = _peers.value.toMutableMap()
            trusted.forEach { p -> map[p.endpointId.ifBlank { "trusted-${p.name}" }] = p }
            _peers.value = map
        }
        startAdvertising()
        startDiscovery()
        _status.value = "Advertising & Discovering…"
    }

    fun stop() {
        connectionsClient.stopAdvertising()
        connectionsClient.stopDiscovery()
        connectionsClient.stopAllEndpoints()
        connectedEndpoints.clear()
        pendingEndpoints.clear()
        _pendingRequest.value = null
        _peers.value = peerStore.getTrustedPeers().associateBy { it.endpointId.ifBlank { "trusted-${it.name}" } }
        _status.value = "Stopped"
    }

    fun acceptConnection(endpointId: String) {
        connectionsClient.acceptConnection(endpointId, payloadCallback)
            .addOnSuccessListener { _pendingRequest.value = null }
    }

    fun rejectConnection(endpointId: String) {
        connectionsClient.rejectConnection(endpointId)
            .addOnSuccessListener {
                pendingEndpoints.remove(endpointId)
                _pendingRequest.value = null
            }
    }

    fun trustAndAccept(endpointId: String, name: String) {
        peerStore.saveTrustedPeer(Peer(endpointId, name, isTrusted = true))
        acceptConnection(endpointId)
        updatePeer(endpointId, name, false, true)
    }

    fun untrust(name: String) {
        peerStore.removeTrustedPeer(name)
        val map = _peers.value.toMutableMap()
        map.entries.forEach { (id, p) -> if (p.name == name) map[id] = p.copy(isTrusted = false) }
        _peers.value = map
    }

    fun requestConnectionTo(endpointId: String) {
        connectionsClient.requestConnection(localName, endpointId, connectionLifecycleCallback)
    }

    // ─── Phase 4 public API ───────────────────────────────────────────

    /** Normal or emergency text message */
    fun sendMessage(content: String, isEmergency: Boolean = false, targetName: String = "") {
        val type = if (isEmergency) MessageType.SOS else MessageType.TEXT
        val ttl = if (isEmergency) Message.EMERGENCY_TTL_MS else Message.DEFAULT_TTL_MS
        val msg = Message(
            senderId = localName,
            senderName = localName,
            content = content,
            type = type,
            isEmergency = isEmergency,
            ttlMs = ttl,
            targetName = targetName
        )
        originSend(msg)
    }

    /**
     * SOS broadcast with optional last-known location attached.
     * Higher hop budget + longer TTL. Always broadcast (no target).
     */
    fun sendSos(note: String = "SOS — need help"): Message {
        val fix = LocationHelper.lastKnown(context)
        val content = if (fix != null) {
            "$note | loc=${fix.latitude},${fix.longitude} ±${fix.accuracyMeters.toInt()}m"
        } else {
            "$note | location unavailable"
        }
        val msg = Message(
            senderId = localName,
            senderName = localName,
            content = content,
            type = MessageType.SOS,
            isEmergency = true,
            ttlMs = Message.EMERGENCY_TTL_MS,
            latitude = fix?.latitude,
            longitude = fix?.longitude,
            accuracyMeters = fix?.accuracyMeters
        )
        originSend(msg)
        return msg
    }

    /**
     * Share current last-known location as a LOCATION message.
     */
    fun sendLocation(note: String = "My location"): Message? {
        val fix = LocationHelper.lastKnown(context) ?: return null
        val msg = Message(
            senderId = localName,
            senderName = localName,
            content = note,
            type = MessageType.LOCATION,
            isEmergency = false,
            ttlMs = Message.DEFAULT_TTL_MS,
            latitude = fix.latitude,
            longitude = fix.longitude,
            accuracyMeters = fix.accuracyMeters
        )
        originSend(msg)
        return msg
    }

    fun getLastKnownLocation(): LocationHelper.Fix? = LocationHelper.lastKnown(context)

    // ─── internal send / forward ──────────────────────────────────────

    private fun originSend(message: Message) {
        seenMessageIds.add(message.id)
        addMessage(message)
        val endpoints = connectedEndpoints.keys.toList()
        if (endpoints.isNotEmpty()) {
            sendRaw(message, endpoints)
        } else {
            Log.w(TAG, "No connected peers — message local only")
        }
        if (message.targetName.isNotBlank() && !connectedEndpoints.containsValue(message.targetName)) {
            storeFor(message.targetName, message)
        }
    }

    private fun forwardMessage(message: Message, excludeEndpointId: String) {
        val next = message.nextHop()
        val targets = connectedEndpoints.keys.filter { it != excludeEndpointId }
        if (targets.isEmpty()) return
        Log.d(TAG, "Forward hop=${next.hopCount} emergency=${next.isEmergency} → ${targets.size} peer(s)")
        sendRaw(next, targets)
    }

    private fun sendRaw(message: Message, endpointIds: List<String>) {
        val payload = Payload.fromBytes(message.toPayloadBytes())
        connectionsClient.sendPayload(endpointIds, payload)
            .addOnFailureListener { e -> Log.e(TAG, "Send failed", e) }
    }

    private fun storeFor(targetName: String, message: Message) {
        val list = pendingStore.getOrPut(targetName) { mutableListOf() }
        if (list.size >= MAX_STORE) list.removeAt(0)
        list.add(message)
    }

    private fun flushStoreFor(name: String, endpointId: String) {
        val list = pendingStore.remove(name) ?: return
        val valid = list.filter { !it.isExpired() && it.canForward() }
        if (valid.isEmpty()) return
        Log.d(TAG, "Flushing ${valid.size} stored msg(s) to $name")
        valid.forEach { sendRaw(it.nextHop(), listOf(endpointId)) }
    }

    fun getTrustedPeers(): List<Peer> = peerStore.getTrustedPeers()
    fun setAutoAcceptTrusted(enabled: Boolean) { autoAcceptTrusted = enabled }
    fun getLocalName(): String = localName
    fun getSeenCount(): Int = seenMessageIds.size
    fun getPendingStoreSize(): Int = pendingStore.values.sumOf { it.size }

    private fun startAdvertising() {
        val options = AdvertisingOptions.Builder().setStrategy(STRATEGY).build()
        connectionsClient.startAdvertising(localName, SERVICE_ID, connectionLifecycleCallback, options)
            .addOnSuccessListener { Log.d(TAG, "Advertising started") }
            .addOnFailureListener { e ->
                _status.value = "Advertising failed: ${e.message}"
            }
    }

    private fun startDiscovery() {
        val options = DiscoveryOptions.Builder().setStrategy(STRATEGY).build()
        connectionsClient.startDiscovery(SERVICE_ID, endpointDiscoveryCallback, options)
            .addOnSuccessListener { Log.d(TAG, "Discovery started") }
            .addOnFailureListener { e ->
                _status.value = "Discovery failed: ${e.message}"
            }
    }

    private fun addMessage(message: Message) {
        val current = _messages.value.toMutableList()
        if (current.none { it.id == message.id }) {
            current.add(message)
            // Emergency messages float toward the end (most recent) but we keep chronological order
            val trimmed = if (current.size > 200) current.takeLast(200) else current
            _messages.value = trimmed.sortedBy { it.timestamp }
        }
    }

    private fun updatePeer(endpointId: String, name: String, connected: Boolean, trusted: Boolean) {
        val map = _peers.value.toMutableMap()
        map[endpointId] = Peer(endpointId, name, connected, System.currentTimeMillis(), trusted)
        _peers.value = map
    }

    private fun updateStatus() {
        val count = connectedEndpoints.size
        val trustedCount = peerStore.getTrustedPeers().size
        val storeSize = getPendingStoreSize()
        _status.value = buildString {
            if (count > 0) append("Connected $count") else append("Discovering")
            append(" · $trustedCount trusted")
            if (storeSize > 0) append(" · $storeSize queued")
        }
    }
}
