package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import org.junit.Assert.*
import org.junit.Test

/**
 * Unit tests for Message serialization / deserialization.
 * These tests are fully executable without Android device or emulator.
 */
class MessageTest {

    @Test
    fun `serialize and deserialize preserves content`() {
        val original = Message(
            senderId = "device-A",
            senderName = "Alice",
            content = "Hello offline world",
            type = MessageType.TEXT,
            hopCount = 0,
            isEmergency = false
        )
        val bytes = original.toPayloadBytes()
        val restored = Message.fromPayloadBytes(bytes)
        assertNotNull(restored)
        assertEquals(original.id, restored!!.id)
        assertEquals(original.senderId, restored.senderId)
        assertEquals(original.senderName, restored.senderName)
        assertEquals(original.content, restored.content)
        assertEquals(original.type, restored.type)
        assertEquals(original.hopCount, restored.hopCount)
        assertEquals(original.isEmergency, restored.isEmergency)
    }

    @Test
    fun `emergency flag is preserved`() {
        val sos = Message(
            senderId = "device-B",
            senderName = "Bob",
            content = "SOS need help",
            isEmergency = true
        )
        val restored = Message.fromPayloadBytes(sos.toPayloadBytes())
        assertNotNull(restored)
        assertTrue(restored!!.isEmergency)
    }

    @Test
    fun `content with pipe character is handled by limit`() {
        val msg = Message(
            senderId = "d1",
            senderName = "Test",
            content = "Part1|Part2|Part3 still content"
        )
        val restored = Message.fromPayloadBytes(msg.toPayloadBytes())
        assertNotNull(restored)
        assertTrue(restored!!.content.contains("Part1"))
        assertTrue(restored.content.contains("Part3"))
    }

    @Test
    fun `invalid payload returns null`() {
        val bad = "not|enough|parts".toByteArray()
        assertNull(Message.fromPayloadBytes(bad))
    }

    @Test
    fun `hop count increments conceptually`() {
        val msg = Message(senderId = "x", senderName = "X", content = "relay", hopCount = 2)
        assertEquals(2, msg.hopCount)
        val next = msg.copy(hopCount = msg.hopCount + 1)
        assertEquals(3, next.hopCount)
    }
}
