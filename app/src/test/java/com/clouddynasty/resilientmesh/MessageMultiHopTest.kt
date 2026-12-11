package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import org.junit.Assert.*
import org.junit.Test

/**
 * Phase 3 unit tests — multi-hop, TTL, serialization compatibility.
 */
class MessageMultiHopTest {

    @Test
    fun `nextHop increments hopCount`() {
        val m = Message(senderId = "A", senderName = "A", content = "hello", hopCount = 0)
        val n = m.nextHop()
        assertEquals(1, n.hopCount)
        assertEquals(m.id, n.id)
        assertEquals(m.content, n.content)
    }

    @Test
    fun `canForward respects max hops`() {
        val m = Message(senderId = "A", senderName = "A", content = "x", hopCount = Message.MAX_HOPS)
        assertFalse(m.canForward())
        val n = Message(senderId = "A", senderName = "A", content = "x", hopCount = Message.MAX_HOPS - 1)
        assertTrue(n.canForward())
    }

    @Test
    fun `expired message cannot forward`() {
        val m = Message(
            senderId = "A", senderName = "A", content = "old",
            timestamp = System.currentTimeMillis() - 10 * 60 * 1000L,
            ttlMs = 5 * 60 * 1000L
        )
        assertTrue(m.isExpired())
        assertFalse(m.canForward())
    }

    @Test
    fun `fresh message is not expired`() {
        val m = Message(senderId = "A", senderName = "A", content = "fresh")
        assertFalse(m.isExpired())
        assertTrue(m.canForward())
    }

    @Test
    fun `phase3 serialization round trip`() {
        val original = Message(
            senderId = "device-A",
            senderName = "Alice",
            content = "Multi-hop test",
            type = MessageType.TEXT,
            hopCount = 2,
            isEmergency = true,
            ttlMs = 120_000L,
            targetName = "Bob"
        )
        val bytes = original.toPayloadBytes()
        val restored = Message.fromPayloadBytes(bytes)
        assertNotNull(restored)
        assertEquals(original.id, restored!!.id)
        assertEquals(original.hopCount, restored.hopCount)
        assertEquals(original.ttlMs, restored.ttlMs)
        assertEquals(original.targetName, restored.targetName)
        assertTrue(restored.isEmergency)
        assertEquals("Multi-hop test", restored.content)
    }

    @Test
    fun `backward compatible with phase1 8-field payload`() {
        val legacy = "id1|sid|Alice|1700000000000|TEXT|0|0|Hello legacy"
        val restored = Message.fromPayloadBytes(legacy.toByteArray())
        assertNotNull(restored)
        assertEquals("Alice", restored!!.senderName)
        assertEquals("Hello legacy", restored.content)
        assertEquals(0, restored.hopCount)
    }

    @Test
    fun `content containing pipes is preserved`() {
        val m = Message(senderId = "x", senderName = "X", content = "a|b|c still content", targetName = "Y")
        val r = Message.fromPayloadBytes(m.toPayloadBytes())
        assertNotNull(r)
        assertTrue(r!!.content.contains("still content"))
    }
}
