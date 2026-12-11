package com.clouddynasty.resilientmesh.model

import java.util.UUID

/**
 * Phase 4 Message model
 * - Emergency / SOS priority
 * - Optional location payload (lat, lon, accuracy)
 * - Multi-hop + TTL (Phase 3)
 * - Trust-aware routing retained
 */
data class Message(
    val id: String = UUID.randomUUID().toString(),
    val senderId: String,
    val senderName: String,
    val content: String,
    val timestamp: Long = System.currentTimeMillis(),
    val type: MessageType = MessageType.TEXT,
    val hopCount: Int = 0,
    val isEmergency: Boolean = false,
    val ttlMs: Long = DEFAULT_TTL_MS,
    val targetName: String = "",
    /** Optional location — set for LOCATION / SOS messages */
    val latitude: Double? = null,
    val longitude: Double? = null,
    val accuracyMeters: Float? = null
) {
    val expiresAt: Long get() = timestamp + ttlMs

    fun isExpired(now: Long = System.currentTimeMillis()): Boolean = now > expiresAt

    fun canForward(maxHops: Int = maxHopsForType()): Boolean =
        hopCount < maxHops && !isExpired()

    /** Emergency messages get a higher hop budget */
    fun maxHopsForType(): Int = if (isEmergency || type == MessageType.SOS) MAX_HOPS_EMERGENCY else MAX_HOPS

    fun nextHop(): Message = copy(hopCount = hopCount + 1)

    fun hasLocation(): Boolean = latitude != null && longitude != null

    fun locationSummary(): String {
        if (!hasLocation()) return ""
        val acc = accuracyMeters?.let { " ±${it.toInt()}m" } ?: ""
        return String.format("%.5f, %.5f%s", latitude, longitude, acc)
    }

    fun toPayloadBytes(): ByteArray {
        val emergencyFlag = if (isEmergency) "1" else "0"
        val lat = latitude?.toString() ?: ""
        val lon = longitude?.toString() ?: ""
        val acc = accuracyMeters?.toString() ?: ""
        // id|senderId|senderName|timestamp|type|hopCount|emergency|ttlMs|targetName|lat|lon|acc|content
        return listOf(
            id, senderId, senderName, timestamp.toString(), type.name,
            hopCount.toString(), emergencyFlag, ttlMs.toString(), targetName,
            lat, lon, acc, content
        ).joinToString("|").toByteArray(Charsets.UTF_8)
    }

    companion object {
        const val MAX_HOPS = 5
        const val MAX_HOPS_EMERGENCY = 8
        const val DEFAULT_TTL_MS = 5 * 60 * 1000L
        const val EMERGENCY_TTL_MS = 30 * 60 * 1000L  // SOS lives longer

        fun fromPayloadBytes(bytes: ByteArray): Message? {
            return try {
                val str = String(bytes, Charsets.UTF_8)
                val parts = str.split("|", limit = 13)
                when {
                    parts.size >= 13 -> Message(
                        id = parts[0],
                        senderId = parts[1],
                        senderName = parts[2],
                        timestamp = parts[3].toLongOrNull() ?: System.currentTimeMillis(),
                        type = runCatching { MessageType.valueOf(parts[4]) }.getOrDefault(MessageType.TEXT),
                        hopCount = parts[5].toIntOrNull() ?: 0,
                        isEmergency = parts[6] == "1",
                        ttlMs = parts[7].toLongOrNull() ?: DEFAULT_TTL_MS,
                        targetName = parts[8],
                        latitude = parts[9].toDoubleOrNull(),
                        longitude = parts[10].toDoubleOrNull(),
                        accuracyMeters = parts[11].toFloatOrNull(),
                        content = parts[12]
                    )
                    parts.size >= 10 -> Message(  // Phase 3 format
                        id = parts[0],
                        senderId = parts[1],
                        senderName = parts[2],
                        timestamp = parts[3].toLongOrNull() ?: System.currentTimeMillis(),
                        type = runCatching { MessageType.valueOf(parts[4]) }.getOrDefault(MessageType.TEXT),
                        hopCount = parts[5].toIntOrNull() ?: 0,
                        isEmergency = parts[6] == "1",
                        ttlMs = parts[7].toLongOrNull() ?: DEFAULT_TTL_MS,
                        targetName = parts[8],
                        content = parts[9]
                    )
                    parts.size >= 8 -> Message(  // Phase 1/2 format
                        id = parts[0],
                        senderId = parts[1],
                        senderName = parts[2],
                        timestamp = parts[3].toLongOrNull() ?: System.currentTimeMillis(),
                        type = runCatching { MessageType.valueOf(parts[4]) }.getOrDefault(MessageType.TEXT),
                        hopCount = parts[5].toIntOrNull() ?: 0,
                        isEmergency = parts[6] == "1",
                        content = parts[7]
                    )
                    else -> null
                }
            } catch (e: Exception) {
                null
            }
        }
    }
}

enum class MessageType {
    TEXT, SOS, LOCATION, SYSTEM
}
