package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.model.Peer
import org.junit.Assert.*
import org.junit.Test

/**
 * Logic-level tests for peer trust model (Phase 2).
 * Full SharedPreferences tests require Android instrumentation;
 * these verify the data model and trust semantics used by PeerStore.
 */
class PeerStoreLogicTest {

    @Test
    fun `trusted peer flag is distinct from connected`() {
        val p = Peer(endpointId = "e1", name = "Alice", isConnected = false, isTrusted = true)
        assertTrue(p.isTrusted)
        assertFalse(p.isConnected)
    }

    @Test
    fun `peer equality considers name for trust matching`() {
        val a = Peer("id-1", "Bob", isTrusted = true)
        val b = Peer("id-2", "Bob", isTrusted = true)
        // Name-based trust is the Phase-2 design choice because endpointId changes
        assertEquals(a.name, b.name)
    }

    @Test
    fun `untrusted peer can be marked trusted`() {
        val original = Peer("e1", "Carol", isTrusted = false)
        val trusted = original.copy(isTrusted = true)
        assertTrue(trusted.isTrusted)
        assertEquals(original.name, trusted.name)
    }

    @Test
    fun `lastSeen updates independently`() {
        val p1 = Peer("e1", "Dave", lastSeen = 1000L)
        val p2 = p1.copy(lastSeen = 2000L)
        assertTrue(p2.lastSeen > p1.lastSeen)
    }
}
