package com.clouddynasty.resilientmesh.hardware

import android.content.Context
import android.util.Log
import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Phase 5 — Meshtastic / LoRa hardware bridge (interface + documented integration path).
 *
 * Real production integration requires:
 * 1. Meshtastic protobuf definitions (org.meshtastic:protobufs or generated from upstream)
 * 2. BLE GATT client to MeshBluetoothService (ToRadio / FromRadio / FromNum characteristics)
 * 3. Optional USB serial via usb-serial-for-android
 *
 * Official protocol summary (Meshtastic Client API):
 * - Connect BLE → set MTU 512
 * - Write ToRadio.startConfig (want_config) → radio dumps NodeDB via FromRadio
 * - Read FromRadio until empty / endConfig
 * - Thereafter: write MeshPacket-wrapped text to ToRadio; read FromRadio for inbound
 *
 * This class is a **stub + simulator** so the rest of ResilientMesh can compile and
 * demonstrate bridge routing without physical radios. Replace [connectSimulated]
 * and [send] bodies with real BLE/protobuf code when hardware is available.
 *
 * Reference:
 * - https://meshtastic.org/docs/development/device/client-api/
 * - https://github.com/meshtastic/Meshtastic-Android
 * - https://github.com/meshtastic/meshtastic-sdk (KMP SDK, emerging)
 */
class MeshtasticBridge(
    private val context: Context
) : MeshTransport {

    companion object {
        private const val TAG = "MeshtasticBridge"
        // Well-known Meshtastic BLE service UUID (documented by project)
        const val MESH_SERVICE_UUID = "6ba1b218-15a8-461f-9fa8-5dcae273eafd"
        const val TORADIO_UUID = "f75c76d2-129e-4dad-a1dd-786612987c9d"
        const val FROMRADIO_UUID = "2c55e69e-4993-11ed-b878-0242ac120002"
        const val FROMNUM_UUID = "ed9da18c-a800-4f66-a670-aa7547e34453"
    }

    override val name: String = "Meshtastic-LoRa"

    private val _isConnected = MutableStateFlow(false)
    override val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    private val _statusText = MutableStateFlow("Radio disconnected")
    override val statusText: StateFlow<String> = _statusText.asStateFlow()

    private val _nodes = MutableStateFlow<List<HardwareNode>>(emptyList())
    val nodes: StateFlow<List<HardwareNode>> = _nodes.asStateFlow()

    private val _inbound = MutableStateFlow<Message?>(null)
    /** Last message received from the radio side (for bridge routing into phone mesh) */
    val inboundFromRadio: StateFlow<Message?> = _inbound.asStateFlow()

    private var simulated = false

    override suspend fun start() {
        // In production: start BLE scan for MESH_SERVICE_UUID, connect, want_config handshake
        _statusText.value = "Scanning for Meshtastic radios…"
        Log.i(TAG, "start() — stub. Use connectSimulated() for demo or implement BLE.")
    }

    override suspend fun stop() {
        _isConnected.value = false
        _statusText.value = "Radio disconnected"
        _nodes.value = emptyList()
        simulated = false
    }

    /**
     * Demo / lab mode: pretend a Heltec/RAK-style node is connected.
     * Lets UI and bridge routing be exercised without hardware.
     */
    fun connectSimulated(nodeName: String = "RM-LoRa-Node1") {
        simulated = true
        _isConnected.value = true
        _statusText.value = "Simulated radio: $nodeName"
        _nodes.value = listOf(
            HardwareNode(
                id = "sim-001",
                displayName = nodeName,
                transportType = TransportType.MESHTASTIC_BLE,
                macAddress = "AA:BB:CC:DD:EE:01",
                firmwareVersion = "2.5.x-sim",
                batteryPercent = 87,
                isConnected = true
            )
        )
        Log.i(TAG, "Simulated Meshtastic node connected: $nodeName")
    }

    /**
     * Send a ResilientMesh Message toward the LoRa mesh.
     * Production: wrap content in Meshtastic MeshPacket protobuf → write ToRadio characteristic.
     */
    override suspend fun send(message: Message): Boolean {
        if (!_isConnected.value) {
            Log.w(TAG, "send() ignored — radio not connected")
            return false
        }
        if (simulated) {
            Log.i(TAG, "[SIM] → LoRa: ${message.type} “${message.content.take(48)}” hop=${message.hopCount}")
            // Echo back as if a remote LoRa node replied (demo only)
            if (message.type == MessageType.SOS) {
                val ack = Message(
                    senderId = "lora-remote",
                    senderName = "LoRa-Relay",
                    content = "ACK SOS via LoRa mesh",
                    type = MessageType.SYSTEM,
                    isEmergency = true,
                    hopCount = message.hopCount + 1
                )
                _inbound.value = ack
            }
            return true
        }
        // TODO: real protobuf encode + BLE write to ToRadio
        Log.w(TAG, "Real Meshtastic send not implemented — add protobuf + GATT write")
        return false
    }

    /**
     * Called when a FromRadio MeshPacket carrying text arrives (production path).
     * Converts into ResilientMesh Message for phone-mesh rebroadcast if desired.
     */
    fun onRadioTextReceived(
        fromNodeName: String,
        text: String,
        isEmergency: Boolean = false
    ) {
        val msg = Message(
            senderId = "lora:$fromNodeName",
            senderName = fromNodeName,
            content = text,
            type = if (isEmergency) MessageType.SOS else MessageType.TEXT,
            isEmergency = isEmergency,
            hopCount = 1  // already crossed radio hop
        )
        _inbound.value = msg
        Log.i(TAG, "From radio: $fromNodeName → $text")
    }

    fun getIntegrationChecklist(): List<String> = listOf(
        "Add dependency: Meshtastic protobufs (Maven org.meshtastic:protobufs or generate from upstream .proto)",
        "Implement BLE scanner filtered by MESH_SERVICE_UUID",
        "Connect → request MTU 512 → write want_config to ToRadio",
        "Read FromRadio stream until NodeDB + endConfig received",
        "Subscribe to FromNum notifications for new packets",
        "Map MeshPacket.decoded.text → ResilientMesh Message and vice versa",
        "Optional: USB-OTG path with usb-serial-for-android for the same ToRadio/FromRadio framing",
        "Test with Heltec / RAK / T-Beam boards on Meshtastic firmware 2.x",
        "Respect regional LoRa frequency & duty-cycle regulations"
    )
}
