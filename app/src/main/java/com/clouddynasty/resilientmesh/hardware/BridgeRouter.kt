package com.clouddynasty.resilientmesh.hardware

import android.util.Log
import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.network.MeshConnectionManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Phase 5 — bridges phone Nearby mesh ↔ external Meshtastic/LoRa radio.
 *
 * Policy (MVP):
 * - SOS / emergency messages originating on the phone are also pushed to the radio bridge.
 * - Messages arriving from the radio are injected into the phone mesh (broadcast to connected peers).
 * - Normal chat stays on phone mesh unless explicitly bridged later.
 */
class BridgeRouter(
    private val phoneMesh: MeshConnectionManager,
    private val radio: MeshtasticBridge,
    private val scope: CoroutineScope
) {
    companion object {
        private const val TAG = "BridgeRouter"
    }

    private var started = false

    fun start() {
        if (started) return
        started = true
        scope.launch {
            radio.inboundFromRadio.collectLatest { msg ->
                if (msg == null) return@collectLatest
                Log.i(TAG, "Radio → Phone mesh: ${msg.senderName}: ${msg.content.take(40)}")
                // Inject into local UI + forward to connected phone peers
                phoneMesh.sendMessage(
                    content = "[LoRa] ${msg.content}",
                    isEmergency = msg.isEmergency
                )
            }
        }
        Log.i(TAG, "BridgeRouter started")
    }

    /**
     * Call after a phone-originated SOS so it also goes out over LoRa.
     */
    suspend fun bridgeSosToRadio(message: Message) {
        if (!radio.isConnected.value) {
            Log.w(TAG, "No radio — SOS stays on phone mesh only")
            return
        }
        val ok = radio.send(message)
        Log.i(TAG, "SOS bridged to radio: $ok")
    }

    fun stop() {
        started = false
    }
}
