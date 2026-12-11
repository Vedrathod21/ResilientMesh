package com.clouddynasty.resilientmesh.data

import android.content.Context
import android.content.SharedPreferences
import com.clouddynasty.resilientmesh.model.Peer
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lightweight persistent store for trusted peers (Phase 2).
 * Uses SharedPreferences + JSON for zero extra dependencies in MVP.
 * Later phases can migrate to Room if needed.
 */
class PeerStore(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences("resilientmesh_peers", Context.MODE_PRIVATE)

    fun getTrustedPeers(): List<Peer> {
        val raw = prefs.getString(KEY_TRUSTED, "[]") ?: "[]"
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val obj = arr.getJSONObject(i)
                Peer(
                    endpointId = obj.optString("endpointId", ""),
                    name = obj.optString("name", "Unknown"),
                    isConnected = false,
                    lastSeen = obj.optLong("lastSeen", 0L),
                    isTrusted = true
                )
            }.filter { it.endpointId.isNotBlank() || it.name.isNotBlank() }
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun saveTrustedPeer(peer: Peer) {
        val current = getTrustedPeers().toMutableList()
        // Prefer matching by name for persistence across endpointId changes
        val idx = current.indexOfFirst { it.name == peer.name }
        val toSave = peer.copy(isTrusted = true, lastSeen = System.currentTimeMillis())
        if (idx >= 0) {
            current[idx] = toSave
        } else {
            current.add(toSave)
        }
        write(current)
    }

    fun removeTrustedPeer(name: String) {
        val current = getTrustedPeers().filter { it.name != name }
        write(current)
    }

    fun isTrusted(name: String): Boolean {
        return getTrustedPeers().any { it.name == name }
    }

    fun clearAll() {
        prefs.edit().remove(KEY_TRUSTED).apply()
    }

    private fun write(peers: List<Peer>) {
        val arr = JSONArray()
        peers.forEach { p ->
            arr.put(JSONObject().apply {
                put("endpointId", p.endpointId)
                put("name", p.name)
                put("lastSeen", p.lastSeen)
                put("isTrusted", true)
            })
        }
        prefs.edit().putString(KEY_TRUSTED, arr.toString()).apply()
    }

    companion object {
        private const val KEY_TRUSTED = "trusted_peers"
    }
}
