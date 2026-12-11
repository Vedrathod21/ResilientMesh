package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import org.junit.Assert.*
import org.junit.Test

class MessagePhase4Test {

    @Test
    fun `SOS has higher hop budget`() {
        val sos = Message(senderId = "A", senderName = "A", content = "help", type = MessageType.SOS, isEmergency = true)
        assertEquals(Message.MAX_HOPS_EMERGENCY, sos.maxHopsForType())
        val normal = Message(senderId = "A", senderName = "A", content = "hi")
        assertEquals(Message.MAX_HOPS, normal.maxHopsForType())
    }

    @Test
    fun `location fields round trip`() {
        val m = Message(
            senderId = "A", senderName = "Alice", content = "My pos",
            type = MessageType.LOCATION,
            latitude = 28.6139,
            longitude = 77.2090,
            accuracyMeters = 12.5f
        )
        val r = Message.fromPayloadBytes(m.toPayloadBytes())
        assertNotNull(r)
        assertTrue(r!!.hasLocation())
        assertEquals(28.6139, r.latitude!!, 0.0001)
        assertEquals(77.2090, r.longitude!!, 0.0001)
        assertEquals(12.5f, r.accuracyMeters!!, 0.01f)
        assertEquals(MessageType.LOCATION, r.type)
    }

    @Test
    fun `SOS longer TTL`() {
        val sos = Message(
            senderId = "A", senderName = "A", content = "SOS",
            type = MessageType.SOS, isEmergency = true,
            ttlMs = Message.EMERGENCY_TTL_MS
        )
        assertEquals(Message.EMERGENCY_TTL_MS, sos.ttlMs)
        assertTrue(sos.ttlMs > Message.DEFAULT_TTL_MS)
    }

    @Test
    fun `locationSummary formats correctly`() {
        val m = Message(
            senderId = "A", senderName = "A", content = "x",
            latitude = 19.0760, longitude = 72.8777, accuracyMeters = 8f
        )
        val s = m.locationSummary()
        assertTrue(s.contains("19.076"))
        assertTrue(s.contains("72.877"))
        assertTrue(s.contains("8m"))
    }

    @Test
    fun `backward compatible phase3 payload still parses`() {
        val legacy = "id1|sid|Bob|1700000000000|TEXT|1|0|300000||Hello"
        val r = Message.fromPayloadBytes(legacy.toByteArray())
        assertNotNull(r)
        assertEquals("Bob", r!!.senderName)
        assertEquals("Hello", r.content)
        assertEquals(1, r.hopCount)
    }
}
