package com.clouddynasty.resilientmesh.hardware

import com.clouddynasty.resilientmesh.model.Message
import kotlinx.coroutines.flow.StateFlow

/**
 * Phase 5 — unified transport abstraction.
 * Nearby (phone-to-phone) and Meshtastic/LoRa radio both implement this.
 */
interface MeshTransport {
    val name: String
    val isConnected: StateFlow<Boolean>
    val statusText: StateFlow<String>

    suspend fun start()
    suspend fun stop()
    suspend fun send(message: Message): Boolean
}

/**
 * Describes an external mesh radio node (ESP32 / nRF52 / LoRa board running Meshtastic firmware).
 */
data class HardwareNode(
    val id: String,
    val displayName: String,
    val transportType: TransportType,
    val macAddress: String? = null,
    val firmwareVersion: String? = null,
    val batteryPercent: Int? = null,
    val isConnected: Boolean = false,
    val lastSeen: Long = System.currentTimeMillis()
)

enum class TransportType {
    NEARBY_PHONE,   // Google Nearby Connections (Phases 1–4)
    MESHTASTIC_BLE, // Meshtastic radio over Bluetooth LE
    MESHTASTIC_USB, // Meshtastic radio over USB-OTG serial
    LORA_RAW        // Future direct LoRa module (not Meshtastic)
}
